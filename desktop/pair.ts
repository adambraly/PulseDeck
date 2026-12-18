import { check, models } from '../src/engine.ts'
import { valves, type Stroke } from '../src/glide.ts'
import {
  pairCommands,
  pairModels,
  offline,
  type PairModel,
  type PairState,
  type PairLimits,
  type PairValues,
} from '../src/paired.ts'
import { Controller } from './controller.ts'

// All motor operations stay in the main process. A newer stop invalidates
// every awaiting preflight, start and edit, even before its HTTP replies arrive.
export class PairController {
  private phase: PairState['phase'] = 'idle'
  private revision = 0
  private pendingStop?: Promise<void>
  private timer?: ReturnType<typeof setTimeout>
  private since = 0
  private message = ''
  private faults: PairModel[] = []
  private values?: PairValues
  private limits?: PairLimits
  private changing = false
  private holding = false
  private version = 0
  private closed = false
  readonly ultra: Controller
  readonly glide: Controller
  private notify: (s: PairState) => void
  constructor(
    ultra: Controller,
    glide: Controller,
    notify: (s: PairState) => void,
    invalidateStart: () => void = () => {},
  ) {
    this.ultra = ultra
    this.glide = glide
    this.notify = notify
    check(
      ultra.model === 'ultra' && glide.model === 'glide',
      'Choose one Ultra and one VacuGlide 2.',
    )
    for (const m of pairModels) {
      check(
        !this[m].active && !this[m].uncertain && !this[m].loading,
        'Stop the current device before pairing.',
      )
    }
    for (const m of pairModels)
      this[m].groupStop = (why) => {
        // A physical stop also cancels a native confirmation that is still open.
        invalidateStart()
        return this.stop(models[m] + ' · ' + why)
      }
  }
  owns(c: Controller) {
    return c === this.ultra || c === this.glide
  }
  get active() {
    return this.phase === 'starting' || this.phase === 'running'
  }
  get idle() {
    return this.phase === 'idle' && !this.closed && !this.pendingStop
  }
  snapshot(): PairState {
    return {
      phase: this.phase,
      sequence: this.version,
      ultra: { ...this.ultra.device },
      glide: { ...this.glide.device },
      since: this.since,
      values: this.values ? { ...this.values } : undefined,
      message: this.message,
      faults: [...this.faults],
    }
  }
  private send() {
    if (!this.closed) {
      ++this.version
      this.notify(this.snapshot())
    }
  }
  changed() {
    if (this.closed) return
    if (this.active && pairModels.some((m) => offline(this[m].device) || !this[m].device.events)) {
      void this.stop('Connection or button feed lost. Check both devices.').catch(() => {})
    } else this.send()
  }
  private ready() {
    for (const m of pairModels) {
      check(
        !offline(this[m].device) && this[m].device.events,
        models[m] + ' needs an online button feed. Reconnect the pair.',
      )
      check(!this[m].uncertain && !this[m].active && !this[m].loading, models[m] + ' is busy.')
    }
  }
  async start(values: PairValues, limits: PairLimits) {
    check(this.idle, 'Wait until both devices are idle.')
    this.ready()
    const commands = pairCommands(values, limits)
    const ticket = ++this.revision
    const current = () => check(ticket === this.revision && !this.closed, 'Paired start cancelled.')
    this.phase = 'starting'
    this.message = ''
    this.send()
    try {
      await Promise.all(pairModels.map((m) => this[m].pairPreflight()))
      current()
      this.ready()
      this.limits = limits
      this.since = Date.now()
      if (values.seconds)
        this.timer = setTimeout(
          () => void this.stop('Paired timer ended.').catch(() => {}),
          values.seconds * 1000,
        )
      await Promise.all(pairModels.map((m) => this[m].drive(commands[m], limits[m])))
      current()
      check(
        this.ultra.active && this.glide.gliding && valves(this.glide.device) === 'closed',
        'Paired start was not confirmed.',
      )
      this.phase = 'running'
      this.values = { ...values }
      this.send()
    } catch (error) {
      if (ticket === this.revision) await this.stop('Paired start failed. Check both devices.')
      else if (this.pendingStop) await this.pendingStop
      throw error
    }
  }
  async edit(v: PairValues) {
    if (this.phase !== 'running' || this.changing || this.holding || !this.limits || !this.values)
      throw Error('Wait for both motors and valves.')
    const previous = this.values
    const ticket = this.revision
    this.changing = true
    try {
      check(previous.seconds === v.seconds, 'Stop both before changing the run timer.')
      const commands = pairCommands(v, this.limits)
      const changed = pairModels.filter(
        (m) =>
          v[m] !== previous[m] ||
          (m === 'ultra' && (v.low !== previous.low || v.high !== previous.high)),
      )
      await Promise.all(changed.map((m) => this[m].drive(commands[m])))
      check(ticket === this.revision, 'Paired edit cancelled.')
      this.values = { ...v }
      this.send()
    } catch (error) {
      if (ticket === this.revision) await this.stop('An adjustment failed. Check both devices.')
      throw error
    } finally {
      this.changing = false
    }
  }
  async stroke(side: Stroke | null) {
    if (side === null) {
      await this.glide.stroke(null)
      return
    }
    check(
      this.phase === 'running' && !this.changing && !this.holding,
      'Wait for the current adjustment.',
    )
    this.holding = true
    const ticket = this.revision
    try {
      await this.glide.stroke(side)
    } catch (error) {
      if (ticket === this.revision) await this.stop('Valve control failed. Check both devices.')
      throw error
    } finally {
      this.holding = false
    }
  }
  stop(reason = 'Both devices stopped.'): Promise<void> {
    if (this.pendingStop) return this.pendingStop
    if (this.idle || this.closed) return Promise.resolve()
    ++this.revision
    clearTimeout(this.timer)
    this.phase = 'stopping'
    this.message = 'Verifying both stops…'
    this.send()
    // Dispatch both without waiting for the other network request. Never hide
    // a partial failure behind a single success message.
    this.pendingStop = Promise.allSettled(
      pairModels.map((m) => this[m].stop(reason, false, false, true)),
    )
      .then((results) => {
        this.faults = pairModels.filter(
          (m, i) => results[i].status === 'rejected' || this[m].uncertain || this[m].active,
        )
        this.since = 0
        this.values = undefined
        this.phase = this.faults.length ? 'fault' : 'idle'
        this.message = this.faults.length
          ? 'Stop unconfirmed on ' +
            this.faults.map((m) => models[m]).join(' and ') +
            '. Use physical power controls now.'
          : reason
        if (this.faults.length) throw Error(this.message)
      })
      .finally(() => {
        this.pendingStop = undefined
        this.send()
      })
    return this.pendingStop
  }
  close() {
    this.closed = true
    clearTimeout(this.timer)
    for (const m of pairModels) {
      this[m].groupStop = undefined
      this[m].close()
    }
  }
}
