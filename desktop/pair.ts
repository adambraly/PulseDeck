import { check, models } from '../src/engine.ts'
import type { PairProgram } from '../src/pairProject.ts'
import { strokeBudget, valves, type Stroke } from '../src/glide.ts'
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
  private run?: {
    program: PairProgram
    budget: ReturnType<typeof strokeBudget>
    at: number
    anchor: number
    synced: number
    drift?: number
    uncertainty: number
    cursor: number
    sent: number
    skipped: number
    attempted: Set<number>
    remaining: number
    started?: number
  }
  private monitoring?: ReturnType<typeof setTimeout>
  private cue?: ReturnType<typeof setTimeout>
  private preservePause = false
  get paused() {
    return this.phase === 'paused' && !!this.run
  }
  private position() {
    const r = this.run
    if (!r) return 0
    const dt = this.phase === 'running' ? performance.now() - r.anchor : 0
    return Math.max(0, Math.min(r.program.end, Math.floor(r.at + dt)))
  }
  private studioStatus() {
    const r = this.run
    if (!r) return undefined
    return {
      at: this.position(),
      duration: r.program.end,
      stamp: Date.now(),
      drift: r.drift,
      skipped: r.skipped,
      sent: r.sent,
    }
  }
  private async align(ticket: number, first: boolean) {
    const [ultra, glide] = await Promise.all([this.ultra.trackClock(), this.glide.trackClock()])
    const now = performance.now(),
      r = this.run
    if (!r || ticket !== this.revision) throw Error('Studio stopped.')
    const a = ultra.ms + now - ultra.mid,
      b = glide.ms + now - glide.mid
    const drift = Math.round(Math.abs(a - b))
    const expected = r.at + now - r.anchor
    // These are application stop thresholds, not a claim of physical alignment.
    check(Math.max(ultra.latency, glide.latency) <= 500, 'Device clock reply too slow.')
    check(drift <= 250, 'Script clocks differ by ' + drift + ' ms.')
    check(
      Math.abs(expected - a) <= 500 && Math.abs(expected - b) <= 500,
      'One or both script clocks stalled or jumped.',
    )
    check(a < r.program.end && b < r.program.end, 'A paired script ended.')
    if (!first) check(a > r.at && b > r.at - 250, 'A script clock stopped progressing.')
    r.at = Math.max(r.at, a)
    r.anchor = now
    r.synced = now
    r.drift = drift
    r.uncertainty = Math.max(ultra.latency, glide.latency) + drift
    if (first) {
      this.phase = 'running'
      this.message = 'Both scripts playing.'
    }
    this.send()
    this.queueCue(ticket)
    this.monitoring = setTimeout(() => {
      if (ticket !== this.revision) return
      void this.align(ticket, false).catch((e) => {
        if (ticket === this.revision)
          void this.stop((e as Error).message + ' Check both devices.').catch(() => {})
      })
    }, 1500)
  }
  private queueCue(ticket: number) {
    clearTimeout(this.cue)
    const r = this.run
    if (!r || ticket !== this.revision || this.phase !== 'running') return
    while (r.cursor < r.program.events.length) {
      const i = r.cursor,
        window = r.program.events[i],
        position = this.position()
      if (window.start > position) {
        this.cue = setTimeout(() => this.queueCue(ticket), window.start - position)
        return
      }
      r.cursor++
      const left = window.end - position
      // Never queue a late stroke, extend an opening or re-fire an attempted
      // cue after rewinding. Suppress ambiguous windows until clocks agree.
      if (
        r.attempted.has(i) ||
        position - window.start > 75 ||
        left <= r.uncertainty ||
        performance.now() - r.synced > 3000 ||
        !this.ultra.device.events ||
        !this.glide.device.events
      ) {
        r.skipped++
        continue
      }
      r.attempted.add(i)
      if (this.glide.pairPulse(window.side, left)) r.sent++
      else r.skipped++
    }
  }
  async playStudio(program: PairProgram, at: number, resume: boolean, allowStart: () => boolean) {
    check(resume ? this.paused : this.idle, 'End the current run first.')
    check(
      Number.isSafeInteger(at) && at >= 0 && at < program.end,
      'Choose a time inside the paired session.',
    )
    if (resume)
      check(
        this.run?.program.identity === program.identity,
        'Paused project or limits changed. Stop both and review.',
      )
    this.ready()
    const r = (this.run = resume
      ? this.run!
      : {
          program,
          budget: strokeBudget(program.caps),
          at,
          anchor: 0,
          synced: 0,
          drift: undefined,
          uncertainty: Infinity,
          cursor: 0,
          sent: 0,
          skipped: 0,
          attempted: new Set<number>(),
          remaining: program.maxRunMs,
          started: undefined,
        })
    check(r.remaining > 0, 'Paired session time reached.')
    const ticket = ++this.revision
    const current = () =>
      check(!this.closed && ticket === this.revision && allowStart(), 'Paired start cancelled.')
    r.cursor = 0
    while (r.cursor < program.events.length && program.events[r.cursor].start < at) r.cursor++
    r.at = at
    r.drift = undefined
    this.phase = 'starting'
    this.message = resume ? 'Checking both paused scripts…' : 'Preparing both scripts…'
    this.send()
    try {
      await Promise.all(pairModels.map((m) => this[m].pairPreflight()))
      current()
      await Promise.all(pairModels.map((m) => this[m].prepareTrack(program.keys[m], resume)))
      current()
      // Recheck both after the slower load finishes.
      await Promise.all(pairModels.map((m) => this[m].verifyTrack()))
      current()
      this.ready()
      this.message = 'Starting both scripts…'
      this.send()
      r.anchor = performance.now()
      r.started = r.anchor
      this.timer = setTimeout(
        () => void this.stop('Paired session ended.').catch(() => {}),
        Math.min(r.remaining, program.end - at),
      )
      await Promise.all(pairModels.map((m) => this[m].launchTrack(at, program.end, r.budget)))
      current()
      await this.align(ticket, true)
    } catch (error) {
      if (ticket === this.revision)
        await this.stop('Paired playback interrupted. ' + (error as Error).message)
      else if (this.pendingStop) await this.pendingStop
      throw error
    }
  }
  async pauseStudio() {
    check(!!this.run && this.phase === 'running', 'No paired session is playing.')
    await this.stop('Both scripts paused.', true)
  }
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
      studio: this.studioStatus(),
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
    if (
      (this.active || this.paused) &&
      pairModels.some((m) => offline(this[m].device) || !this[m].device.events)
    ) {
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
      this.phase === 'running' && !this.run && !this.changing && !this.holding,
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
  stop(reason = 'Both devices stopped.', pause = false): Promise<void> {
    if (!pause) this.preservePause = false
    if (this.pendingStop) return this.pendingStop
    if (this.idle || this.closed) return Promise.resolve()
    ++this.revision
    this.preservePause = pause && this.phase === 'running' && !!this.run
    if (this.run) {
      this.run.at = this.position()
      if (this.run.started !== undefined) this.run.remaining -= performance.now() - this.run.started
      this.run.started = undefined
    }
    clearTimeout(this.monitoring)
    clearTimeout(this.cue)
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
        const keep =
          this.preservePause &&
          !this.faults.length &&
          this.run &&
          this.run.remaining > 0 &&
          this.run.at < this.run.program.end
        if (!keep) this.run = undefined
        this.phase = this.faults.length ? 'fault' : keep ? 'paused' : 'idle'
        this.message = this.faults.length
          ? 'Stop unconfirmed on ' +
            this.faults.map((m) => models[m]).join(' and ') +
            '. Use physical power controls now.'
          : pause && !keep
            ? 'Paired playback stopped.'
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
    ++this.revision
    this.run = undefined
    clearTimeout(this.cue)
    clearTimeout(this.monitoring)
    clearTimeout(this.timer)
    for (const m of pairModels) {
      this[m].groupStop = undefined
      this[m].close()
    }
  }
}
