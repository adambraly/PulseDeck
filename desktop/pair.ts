import { check, models, type Plan, type Limits } from '../src/engine.ts'
import type { PairProgram } from '../src/pairProject.ts'
import { strokeBudget, valves, type Stroke } from '../src/glide.ts'
import {
  clockRetryMs,
  maxClockDifferenceMs,
  maxClockReplyMs,
  type PairReading,
  pairCommands,
  pairModels,
  offline,
  type PairModel,
  type PairState,
  type PairLimits,
  type PairValues,
} from '../src/paired.ts'
import { Controller } from './controller.ts'
import type { PairLogs, TimingSession } from './timingLog.ts'

// Check slightly earlier if a scheduled valve command would coincide with
// the next state request. Never postpone a check or move a valve command.
export function clockDelay(events: PairProgram['events'], cursor: number, position: number) {
  for (let delay = 1500; delay >= 1250; delay -= 50) {
    const at = position + delay
    let clear = true
    for (let i = Math.max(0, cursor - 1); i < events.length; i++) {
      const e = events[i]
      if (e.start > at + 125) break
      if (Math.abs(e.start - at) < 125 || Math.abs(e.end - at) < 125) {
        clear = false
        break
      }
    }
    if (clear) return delay
  }
  return 1500
}

// A clock sampled anywhere during its request can be half a round trip
// away from the midpoint. The two errors can point in opposite directions.
type ClockSample = Pick<Awaited<ReturnType<Controller['trackClock']>>, 'ms' | 'mid' | 'latency'>
export function clockEstimate(ultra: ClockSample, glide: ClockSample) {
  const delta = ultra.ms - ultra.mid - (glide.ms - glide.mid)
  // Round the magnitude identically whichever device is ahead.
  const difference = Math.sign(delta) * Math.round(Math.abs(delta))
  const uncertainty = ultra.latency + glide.latency
  return { difference, noisy: uncertainty >= maxClockDifferenceMs }
}

// All motor operations stay in the main process. A newer stop invalidates
// every awaiting preflight, start and edit, even before its HTTP replies arrive.
export class PairController {
  private readings: PairReading[] = []
  private logs?: PairLogs
  private log?: TimingSession
  private beginLog(mode: 'manual' | 'studio' | 'media' | 'autopilot', at: number) {
    this.log = this.logs?.start(mode, at, {
      ultra: this.ultra.idleReplies,
      glide: this.glide.idleReplies,
    })
    for (const model of pairModels) this[model].timing = this.log
  }
  private endLog(reason: string) {
    this.log?.finish(reason, this.faults, this.run)
    this.log = undefined
    for (const model of pairModels) this[model].timing = undefined
  }
  private lastManual?: PairState['lastManual']
  private lastCounts?: PairState['lastCounts']
  private run?: {
    program: PairProgram
    budget: ReturnType<typeof strokeBudget>
    at: number
    anchor: number
    synced: number
    drift?: number
    uncertainty: number
    uncertain: number
    checkingSince?: number
    retrying: boolean
    recovered: number
    cursor: number
    sent: number
    skipped: number
    attempted: Set<number>
    remaining: number
    started?: number
  }
  private clockCheck?: AbortController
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
      retrying: r.retrying,
      skipped: r.skipped,
      sent: r.sent,
    }
  }
  // Both rounds share a deadline. A clock from one round is never matched
  // to a clock from the other, even when different devices are slow.
  private async readClocks(ticket: number, reading: PairReading) {
    const r = this.run!
    this.log?.checking(this.position())
    const started = performance.now()
    r.checkingSince = started
    const cancel = new AbortController()
    this.clockCheck = cancel
    const original: Partial<Record<PairModel, number>> = {}
    const fresh: typeof original = {}
    const round = (times: typeof original) =>
      Promise.all(
        pairModels.map(async (m) => {
          const sent = performance.now()
          try {
            const sample = await this[m].trackClock(
              cancel.signal,
              times === fresh ? 'retry' : 'first',
            )
            times[m] = Math.ceil(sample.latency * 2)
            return sample
          } catch (error) {
            throw Error(
              models[m] +
                ' check failed after ' +
                Math.ceil(performance.now() - sent) +
                ' ms. ' +
                (error as Error).message,
            )
          }
        }),
      )
    const timeout = () => {
      reading.timedOut = true
      const missing = pairModels.filter((m) => (reading.retry ? fresh : original)[m] === undefined)
      const names = missing.map((m) => models[m]).join(' and ') || 'Device pair'
      return Error(
        names + ' did not return a complete timing check within ' + maxClockReplyMs + ' ms.',
      )
    }
    let retryTimer: ReturnType<typeof setTimeout> | undefined
    let deadline: ReturnType<typeof setTimeout> | undefined
    try {
      const result = await new Promise<Awaited<ReturnType<typeof round>>>((resolve, reject) => {
        cancel.signal.addEventListener('abort', () => reject(Error('Studio stopped.')), {
          once: true,
        })
        deadline = setTimeout(() => reject(timeout()), maxClockReplyMs)
        const recheck = () => {
          if (reading.retry || ticket !== this.revision || cancel.signal.aborted) return
          if (performance.now() - started >= maxClockReplyMs) return reject(timeout())
          clearTimeout(retryTimer)
          reading.retry = { original: {}, elapsed: 0 }
          r.retrying = true
          this.log?.retry()
          this.glide.releasePairPulse()
          this.send()
          if (!cancel.signal.aborted) void round(fresh).then(resolve, reject)
        }
        retryTimer = setTimeout(recheck, clockRetryMs)
        void round(original).then((samples) => {
          // Once we recheck, the original can supply diagnostics only. Its
          // midpoint estimate cannot win the race or reset the playhead.
          if (reading.retry || cancel.signal.aborted) return
          if (
            performance.now() - started >= clockRetryMs ||
            clockEstimate(samples[0], samples[1]).noisy
          ) {
            recheck()
          } else resolve(samples)
        }, reject)
      })
      if (ticket !== this.revision) throw Error('Studio stopped.')
      if (performance.now() - started > maxClockReplyMs) throw timeout()
      return result
    } finally {
      Object.assign(reading, reading.retry ? fresh : original)
      if (reading.retry) {
        reading.retry.original = { ...original }
        reading.retry.elapsed = Math.round(performance.now() - started)
      }
      clearTimeout(retryTimer)
      clearTimeout(deadline)
      if (this.clockCheck === cancel) this.clockCheck = undefined
      cancel.abort()
    }
  }
  private async align(ticket: number, first: boolean) {
    const r = this.run
    if (!r || ticket !== this.revision) throw Error('Studio stopped.')
    const reading: PairReading = { at: 0 }
    const record = (problem?: string) => {
      if (ticket !== this.revision) return
      reading.at = Math.min(r.program.end, Math.round(r.at + performance.now() - r.anchor))
      this.readings = [...this.readings.slice(-5), { ...reading, problem }]
      this.log?.reading({ ...reading, problem })
      r.checkingSince = undefined
      r.retrying = false
    }
    let a: number, drift: number, now: number, latency: number
    try {
      const [ultra, glide] = await this.readClocks(ticket, reading)
      now = performance.now()
      if (ticket !== this.revision) throw Error('Studio stopped.')
      latency = Math.max(ultra.latency, glide.latency)
      const slow = pairModels.filter((m) => reading[m]! > maxClockReplyMs)
      if (slow.length)
        throw Error(
          slow.map((m) => models[m] + ' reply took ' + reading[m] + ' ms').join(' · ') +
            ' (limit ' +
            maxClockReplyMs +
            ' ms).',
        )
      const estimate = clockEstimate(ultra, glide)
      if (estimate.noisy) {
        reading.noisy = true
        throw Error('The fresh replies were too slow to estimate the clock gap reliably.')
      }
      a = ultra.ms + now - ultra.mid
      const b = glide.ms + now - glide.mid
      reading.difference = estimate.difference
      drift = Math.abs(reading.difference)
      const expected = r.at + now - r.anchor
      check(
        drift <= maxClockDifferenceMs,
        'Script clocks differ by ' + drift + ' ms (limit ' + maxClockDifferenceMs + ' ms).',
      )
      check(
        Math.abs(expected - a) <= 500 && Math.abs(expected - b) <= 500,
        'One or both script clocks stalled or jumped.',
      )
      check(a < r.program.end && b < r.program.end, 'A paired script ended.')
      if (!first)
        check(a > r.at && b > r.at - maxClockDifferenceMs, 'A script clock stopped progressing.')
      ultra.commit()
      glide.commit()
      if (reading.retry) {
        r.recovered++
        // Clock correction may move the playhead across cues or back into
        // an expired opening. Do not replay anything due during uncertainty.
        const through = Math.max(this.position(), a)
        while (r.cursor < r.program.events.length && r.program.events[r.cursor].start <= through) {
          this.log?.cue(r.program.events[r.cursor], Math.round(through), 'uncertain')
          r.attempted.add(r.cursor++)
          r.skipped++
          r.uncertain++
        }
      }
      record()
    } catch (error) {
      record((error as Error).message)
      throw error
    }
    r.at = Math.max(r.at, a)
    r.anchor = now
    r.synced = now
    r.drift = drift
    r.uncertainty = latency + drift
    if (first) {
      this.phase = 'running'
      this.message = 'Both scripts playing.'
    }
    this.send()
    this.queueCue(ticket)
    this.monitoring = setTimeout(
      () => {
        if (ticket !== this.revision) return
        void this.align(ticket, false).catch((e) => {
          if (ticket === this.revision)
            void this.stop((e as Error).message + ' Check both devices.').catch(() => {})
        })
      },
      clockDelay(r.program.events, r.cursor, r.at),
    )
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
      const now = performance.now()
      const uncertain =
        left <= r.uncertainty ||
        now - r.synced > 3000 ||
        r.retrying ||
        (r.checkingSince !== undefined && now - r.checkingSince >= clockRetryMs)
      if (
        r.attempted.has(i) ||
        position - window.start > 75 ||
        uncertain ||
        !this.ultra.device.events ||
        !this.glide.device.events
      ) {
        if (uncertain) {
          r.uncertain++
          if (r.retrying) r.attempted.add(i)
        }
        this.log?.cue(
          window,
          position,
          uncertain
            ? 'uncertain'
            : r.attempted.has(i)
              ? 'attempted'
              : position - window.start > 75
                ? 'late'
                : 'feed',
        )
        r.skipped++
        continue
      }
      r.attempted.add(i)
      const sent = this.glide.pairPulse(window.side, left)
      if (sent) r.sent++
      else r.skipped++
      this.log?.cue(window, position, sent ? 'sent' : 'unavailable')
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
          uncertain: 0,
          checkingSince: undefined,
          retrying: false,
          recovered: 0,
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
    r.checkingSince = undefined
    r.retrying = false
    this.readings = []
    this.lastCounts = undefined
    this.lastManual = undefined
    this.glide.manualHolds = {}
    if (resume) this.log?.resume(at)
    else this.beginLog('studio', at)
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
    logs?: PairLogs,
  ) {
    this.logs = logs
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
      networkCheck: this.logs?.enabled ? (this.logs.network?.state ?? 'off') : 'off',
      timingLog: this.logs?.failed
        ? 'error'
        : this.log
          ? 'recording'
          : this.logs?.enabled
            ? 'ready'
            : 'off',
      studio: this.studioStatus(),
      media: this.media && { ...this.media },
      idleReplies: { ultra: this.ultra.idleReplies, glide: this.glide.idleReplies },
      readings: this.readings,
      lastManual: this.lastManual,
      holds: this.glide.manualHolds,
      lastCounts: this.run
        ? {
            sent: this.run.sent,
            skipped: this.run.skipped,
            uncertain: this.run.uncertain,
            recovered: this.run.recovered,
          }
        : this.lastCounts,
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
  diagnosticsChanged() {
    this.send()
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
  // The video owns the Ultra clock. Glide stays idle until a separate manual start.
  private media?: NonNullable<PairState['media']>
  async playMedia(
    plan: Plan,
    limits: Limits,
    at: number,
    videoMs: number,
    original: boolean,
    valid: () => boolean,
  ) {
    check(this.idle && valid(), 'Stop both before starting a video.')
    this.ready()
    const ticket = ++this.revision
    this.media = { glide: 0 }
    this.lastManual = undefined
    this.glide.manualHolds = {}
    this.beginLog('media', at)
    this.phase = 'starting'
    this.message = ''
    this.send()
    try {
      await Promise.all(pairModels.map((m) => this[m].pairPreflight()))
      check(ticket === this.revision && valid(), 'Video start cancelled.')
      this.ready()
      await this.ultra.start(plan, limits, at, videoMs, original)
      check(ticket === this.revision && valid() && this.ultra.active, 'Video start cancelled.')
      this.since = Date.now()
      this.phase = 'running'
      this.send()
    } catch (error) {
      if (ticket === this.revision) await this.stop('Video start failed. Check both devices.')
      throw error
    }
  }
  get videoRunning() {
    return !!this.media && this.phase === 'running' && this.ultra.active
  }
  async seekMedia(at: number) {
    check(this.videoRunning, 'Start a paired video first.')
    const ticket = this.revision
    try {
      await this.glide.stroke(null)
      check(ticket === this.revision, 'Seek cancelled.')
      await this.ultra.seek(at)
      check(ticket === this.revision, 'Seek cancelled.')
    } catch (error) {
      if (ticket === this.revision) await this.stop('Video seek failed. Check both devices.')
      throw error
    }
  }
  async mediaGlide(action: 'start' | 'edit' | 'stop', speed: number, limits?: Limits) {
    const current = this.media
    if (!current || !this.videoRunning) throw Error('Start a paired video first.')
    const stopping = action === 'stop'
    if (!stopping) {
      check(!!limits, 'Check Glide limits.')
      check(
        !current.adjusting && !this.holding && !this.ultra.loading,
        'Wait for the current adjustment.',
      )
      check(
        action === 'start'
          ? !current.glide && !this.glide.active
          : !!current.glide && this.glide.gliding,
        'Glide state changed. Check the controls.',
      )
    }
    // Switching just the Glide off must also cancel a pending speed change.
    const request = (this.media = { ...current, adjusting: action })
    this.send()
    try {
      if (stopping) await this.glide.stop('Glide stopped.', false, false, true)
      else
        await this.glide.drive(
          { speed, low: 0, high: 100, seconds: 0 },
          action === 'start' ? limits : undefined,
        )
      if (this.media !== request || !this.videoRunning) return
      this.media = { glide: stopping ? 0 : speed }
      this.send()
    } catch (error) {
      if (this.media === request && this.videoRunning)
        await this.stop('Glide control failed. Check both devices.')
      throw error
    }
  }
  async start(values: PairValues, limits: PairLimits) {
    check(this.idle, 'Wait until both devices are idle.')
    this.ready()
    const commands = pairCommands(values, limits)
    this.beginLog(values.pilot ? 'autopilot' : 'manual', 0)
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
      this.glide.manualHolds = {}
      this.lastManual = undefined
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
      check(
        JSON.stringify(v.pilot) === JSON.stringify(previous.pilot),
        'Stop both before changing the Autopilot valve program.',
      )
      const commands = pairCommands(v, this.limits)
      const changed = pairModels.filter(
        (m) =>
          v[m] !== previous[m] ||
          (m === 'ultra' && (v.low !== previous.low || v.high !== previous.high)),
      )
      await Promise.all(changed.map((m) => this[m].drive(commands[m])))
      check(ticket === this.revision, 'Paired edit cancelled.')
      // A valve-only edit may have arrived while the speed commands were in flight.
      this.values = { ...v, pilot: this.values.pilot }
      this.send()
    } catch (error) {
      if (ticket === this.revision) await this.stop('An adjustment failed. Check both devices.')
      throw error
    } finally {
      this.changing = false
    }
  }
  updatePilotValves(program: NonNullable<PairValues['pilot']>) {
    if (!this.values?.pilot || this.phase !== 'running')
      throw Error('Start paired Autopilot first.')
    this.glide.updatePilotValves(program)
    this.values = { ...this.values, pilot: { ...program } }
    this.send()
  }
  async pilotPulse(side: Stroke, manual: boolean) {
    if (!this.values?.pilot || this.phase !== 'running' || this.holding || this.changing)
      return false
    this.holding = true
    try {
      return await this.glide.pilotPulse(side, manual)
    } finally {
      this.holding = false
    }
  }
  async stroke(side: Stroke | null) {
    if (side === null) {
      await this.glide.stroke(null)
      return
    }
    check(
      this.phase === 'running' &&
        !this.run &&
        !this.values?.pilot &&
        !this.changing &&
        !this.holding &&
        (!this.media || (this.media.glide > 0 && !this.media.adjusting && !this.ultra.loading)),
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
    this.clockCheck?.abort()
    this.preservePause = pause && this.phase === 'running' && !!this.run
    if (this.run) {
      this.run.retrying = false
      this.run.at = this.position()
      if (this.run.started !== undefined) this.run.remaining -= performance.now() - this.run.started
      this.run.started = undefined
    }
    clearTimeout(this.monitoring)
    clearTimeout(this.cue)
    clearTimeout(this.timer)
    this.log?.stopping(reason, this.run?.at)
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
        if (this.values && !this.values.pilot) {
          const { ultra, glide, low, high } = this.values
          this.lastManual = { ultra, glide, low, high }
        }
        this.values = undefined
        this.media = undefined
        const keep =
          this.preservePause &&
          !this.faults.length &&
          this.run &&
          this.run.remaining > 0 &&
          this.run.at < this.run.program.end
        if (keep) this.log?.pause(this.run!.at)
        else this.endLog(reason)
        if (!keep && this.run) {
          const { sent, skipped, uncertain, recovered } = this.run
          this.lastCounts = { sent, skipped, uncertain, recovered }
          this.run = undefined
        }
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
    this.endLog('Exiting.')
    ++this.revision
    this.clockCheck?.abort()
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
