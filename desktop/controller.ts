import {
  check,
  duration,
  models,
  type Model,
  type Device,
  type Drive,
  validateDrive,
  type Limits,
  type Plan,
} from '../src/engine.ts'
import {
  pulses,
  valves,
  valveWindows,
  strokeBudget,
  type ValveWindow,
  type Stroke,
  type Automation,
} from '../src/glide.ts'
import { checkLength, compilePlayback } from '../src/sync.ts'
import { PUMP_POLL_MS, STALE_AFTER_MS, fromInches, pumpSyncIssue } from '../src/pressure.ts'
import type { TimingSession } from './timingLog.ts'
const routes = { ultra: 'autoblow', glide: 'vacuglide', pump: 'vacupump' }
const types = { ultra: 'autoblow-ultra', glide: 'vacuglide', pump: 'vacupump' }
const servers = new Set(
  [
    'us-east-1',
    'us-east-2',
    'us-west-1',
    'us-west-2',
    'ca-central-1',
    'ap-southeast-2',
    'eu-west-2',
    'eu-central-1',
  ].map((n) => n + '.autoblowapi.com'),
)
type Notify = (type: string, device: Device, message?: string) => void
import {
  StrokeBalance,
  programKey,
  cadenceMs,
  pilotAction,
  type ValveAction,
  type ValveProgram,
} from '../src/strokeBalance.ts'
type StrokeHold = {
  side: Stroke
  pulse: boolean
  pending: boolean
  released: boolean
  release: () => void
  renew: () => void
  closed: Promise<void>
}
export class Controller {
  balance = new StrokeBalance()
  private hold?: StrokeHold
  manualHolds: import('../src/paired.ts').ManualHolds = {}
  private valveRevision = 0
  private valveTimer?: ReturnType<typeof setTimeout>
  private sequence?: {
    windows: ValveWindow[]
    offset: number
    end: number
    budget: ReturnType<typeof strokeBudget>
  }
  private lastBudget?: { planId: string; budget: ReturnType<typeof strokeBudget> }
  model: Model
  private token: string
  private cluster = 'latency.autoblowapi.com'
  private feed?: AbortController
  private monitor?: ReturnType<typeof setInterval>
  private timer?: ReturnType<typeof setTimeout>
  private ticket = 0
  private polling = false
  // Reuse the state requests already made while idle. No extra traffic or commands.
  idleReplies: number[] = []
  private recordIdleReply(sent: number) {
    this.idleReplies = [...this.idleReplies.slice(-4), Math.ceil(performance.now() - sent)]
  }
  private currentKey = ''
  private script = ''
  private pilotPaused = false
  private buttonPaused = false
  get canResumePilot() {
    return (
      this.pilotPaused &&
      this.buttonPaused &&
      this.device.mode === 'OSCILLATOR_PAUSED' &&
      this.device.events &&
      !this.active &&
      !this.loading &&
      !this.stopping &&
      !this.uncertain
    )
  }
  private lastPause = -Infinity
  private pauseRevision = 0
  get canResumeFromButton() {
    return (
      this.model === 'ultra' &&
      this.buttonPaused &&
      this.device.events &&
      !this.active &&
      !this.loading &&
      !this.stopping &&
      !this.uncertain &&
      this.device.mode === 'SYNC_SCRIPT_PAUSED'
    )
  }
  get gliding() {
    return (
      this.model === 'glide' &&
      !!this.manual &&
      this.active &&
      !this.stopping &&
      !this.uncertain &&
      this.device.mode === this.manualMode() &&
      performance.now() < this.deadline
    )
  }
  groupStop?: (reason: string) => Promise<void>
  timing?: TimingSession
  private manual?: {
    autopilot?: boolean
    glidePilot?: ValveProgram
    nextPulse?: number
    limits: Limits
    seconds: number
    targetKpa?: number
    targetSpeed?: number
    low?: number
    high?: number
  }
  private mediaEnd = 0
  private deadline = 0
  private pendingStart?: Promise<any>
  private stopping?: Promise<void>
  active = false
  loading = false
  uncertain = false
  device: Device
  private notify: Notify
  private transport: typeof fetch
  constructor(model: Model, token: string, notify: Notify, transport: typeof fetch = fetch) {
    this.notify = notify
    this.transport = transport
    check(Object.hasOwn(routes, model), 'Unknown device.')
    check(
      typeof token === 'string' && token.length >= 4 && token.length <= 512 && !/\s/.test(token),
      'Check the device token.',
    )
    this.model = model
    this.token = token
    this.device = { model, mode: 'CONNECTING', firmware: '', events: false, hotkey: false }
  }
  private async request(
    path: string,
    body?: object | null,
    timeout = 5500,
    cancel?: AbortSignal,
    attempt?: 'first' | 'retry',
  ) {
    const form = body instanceof FormData
    const headers: Record<string, string> = { 'x-device-token': this.token }
    if (body && !form) headers['Content-Type'] = 'application/json'
    const signal = cancel
      ? AbortSignal.any([cancel, AbortSignal.timeout(timeout)])
      : AbortSignal.timeout(timeout)
    const reply = this.timing?.request(
      this.model,
      path,
      (body as { valveState?: unknown } | null)?.valveState,
      attempt,
    )
    const response = await this.transport(
      'https://' + this.cluster + '/' + routes[this.model] + '/' + path,
      {
        method: body === undefined ? 'GET' : 'PUT',
        headers,
        redirect: 'error',
        signal,
        body: form ? body : body ? JSON.stringify(body) : undefined,
      },
    ).catch(() => {
      reply?.(cancel?.aborted ? 'cancelled' : signal.aborted ? 'timeout' : 'network')
      throw Error('Device service unreachable or timed out.')
    })
    const errors: Record<number, string> = {
      401: 'Token rejected.',
      429: 'Device rate limit reached. Wait before retrying.',
      502: 'Device offline or its server changed. Reconnect.',
    }
    if (!response.ok) {
      reply?.('http', response.status)
      throw Error(
        errors[response.status] || 'Device service returned HTTP ' + response.status + '.',
      )
    }
    const result = await response.json().catch(() => {
      reply?.(
        cancel?.aborted ? 'cancelled' : signal.aborted ? 'timeout' : 'invalid_json',
        response.status,
      )
      throw Error('Unexpected device response.')
    })
    reply?.(cancel?.aborted ? 'cancelled' : 'ok', response.status, result)
    return result
  }
  private read(state: any) {
    check(typeof state?.operationalMode === 'string', 'Device state unavailable.')
    this.device = {
      ...this.device,
      mode: state.operationalMode,
      temp: state.motorTemperature,
      strokePlusValve: this.model === 'glide' ? state.strokePlusValve : undefined,
      strokeMinusValve: this.model === 'glide' ? state.strokeMinusValve : undefined,
      pressure: Number.isFinite(state.currentVacuumKpa) ? state.currentVacuumKpa : undefined,
      pressureTarget: Number.isFinite(state.targetVacuumKpa) ? state.targetVacuumKpa : undefined,
      pressureAt:
        this.model === 'pump' && Number.isFinite(state.currentVacuumKpa) ? Date.now() : undefined,
      position: state.syncScriptPositionMs ?? state.syncScriptCurrentTime,
    }
    return state
  }
  private idle(mode: string) {
    return this.model === 'pump'
      ? ['IDLE', 'SYNC_PAUSED'].includes(mode)
      : [
          'ONLINE_CONNECTED',
          'SYNC_SCRIPT_PAUSED',
          'LOCAL_SCRIPT_PAUSED',
          'OSCILLATOR_PAUSED',
          'TARGET_SPEED_PAUSED',
        ].includes(mode)
  }
  async connect() {
    const status = await this.request('connected')
    check(status.connected === true, 'Offline. Enable online mode on your device first.')
    check(
      status.deviceType === types[this.model],
      'Token does not match ' + models[this.model] + '.',
    )
    check(servers.has(status.cluster), 'Unrecognized device server.')
    this.cluster = status.cluster
    const info = await this.request('info')
    check(
      info.deviceType === types[this.model] && info.firmwareStatus !== 'UPDATE_REQUIRED',
      'Verify the device and update required firmware using Autoblow.',
    )
    if (this.model === 'pump')
      this.device.pumpSync =
        info.capabilities?.some((a: any) => a.key === 'sync_script' && a.value === '1') === true
    this.device.firmware = String(info.firmwareVersion)
    this.read(await this.request('state'))
    check(
      this.idle(this.device.mode),
      'Stop other playback and clear any device errors before connecting.',
    )
    if (this.model === 'pump')
      check(
        Math.abs(this.device.pressure ?? 100) < 1,
        'Release the pump and check pressure before connecting.',
      )
    return this.device
  }
  async pairPreflight() {
    check(
      this.model !== 'pump' && !this.active && !this.loading && !this.stopping && !this.uncertain,
      'Device is busy.',
    )
    const revision = this.ticket
    const sent = performance.now()
    const state = await this.request('state', undefined, 2000)
    check(revision === this.ticket, 'Paired start cancelled.')
    this.read(state)
    check(this.idle(state.operationalMode), models[this.model] + ' must be idle before starting.')
    if (this.model === 'glide')
      check(valves(state) === 'closed', 'Verify both stroke valves are closed.')
    this.recordIdleReply(sent)
  }
  // Paired Studio owns a two-stage start. Neither member may start during
  // upload. Script identifiers stay in the main process.
  private checkTrack(state: any, mode: 'SYNC_SCRIPT_PLAYING' | 'SYNC_SCRIPT_PAUSED') {
    check(
      !!this.script &&
        state.operationalMode === mode &&
        state.syncScriptToken === this.script &&
        state.syncScriptLoop === false &&
        state.syncScriptOffsetTime === 0,
      models[this.model] + ' changed script, mode, loop or offset.',
    )
  }
  async prepareTrack(key: string, resume: boolean) {
    check(
      this.groupStop &&
        !this.active &&
        !this.uncertain &&
        !this.loading &&
        !this.stopping &&
        this.model !== 'pump',
      'Wait for both devices to stop.',
    )
    this.loading = true
    this.mediaEnd = 0
    this.buttonPaused = false
    const ticket = ++this.ticket
    const current = () =>
      check(ticket === this.ticket && !!this.groupStop, 'Paired upload cancelled.')
    try {
      const before = await this.request('state')
      current()
      check(
        this.idle(before.operationalMode) &&
          (this.model !== 'glide' || valves(before) === 'closed'),
        'Check the motor and valves before starting.',
      )
      const same =
        this.currentKey === key &&
        this.script &&
        this.script === before.syncScriptToken &&
        before.operationalMode === 'SYNC_SCRIPT_PAUSED'
      if (resume) {
        check(same, 'The paused script changed. Stop both and review the session.')
        this.checkTrack(before, 'SYNC_SCRIPT_PAUSED')
      } else {
        if (!same) {
          const form = new FormData()
          form.append('file', new Blob([key], { type: 'application/json' }), 'session.funscript')
          const uploaded = await this.request('sync-script/upload-funscript', form, 75000)
          current()
          check(
            uploaded.operationalMode === 'SYNC_SCRIPT_PAUSED' &&
              typeof uploaded.syncScriptToken === 'string' &&
              uploaded.syncScriptToken.length,
            models[this.model] + ' upload unconfirmed.',
          )
          this.script = uploaded.syncScriptToken
          this.currentKey = key
        }
        await this.request('sync-script/loop', { loop: false })
        current()
        await this.request('sync-script/offset', { offsetTimeMs: 0 })
        current()
      }
    } finally {
      this.loading = false
    }
  }
  async verifyTrack() {
    const ticket = this.ticket
    const state = await this.request('state', undefined, 2000)
    check(ticket === this.ticket, 'Track check cancelled.')
    this.checkTrack(state, 'SYNC_SCRIPT_PAUSED')
    if (this.model === 'glide')
      check(valves(state) === 'closed', 'Verify that both valves are closed.')
    this.read(state)
  }
  async launchTrack(at: number, end: number, budget: ReturnType<typeof strokeBudget>) {
    check(
      this.groupStop &&
        this.device.events &&
        !this.active &&
        !this.uncertain &&
        !this.stopping &&
        !this.loading &&
        this.device.mode === 'SYNC_SCRIPT_PAUSED',
      'Paired track unavailable.',
    )
    const ticket = ++this.ticket
    this.loading = true
    this.active = true
    this.deadline = performance.now() + end - at
    if (this.model === 'glide') this.sequence = { windows: [], offset: 0, end, budget }
    try {
      this.pendingStart = this.request('sync-script/start', { startTimeMs: at }, 3000)
      const state = await this.pendingStart
      check(ticket === this.ticket, 'Paired launch cancelled.')
      this.checkTrack(state, 'SYNC_SCRIPT_PLAYING')
      if (this.model === 'glide')
        check(valves(state) === 'closed', 'Unexpected valve opening at launch.')
      this.read(state)
    } finally {
      this.pendingStart = undefined
      this.loading = false
    }
  }
  async trackClock(signal?: AbortSignal, attempt: 'first' | 'retry' = 'first') {
    const ticket = this.ticket,
      revision = this.valveRevision
    const sent = performance.now()
    const state = await this.request('state', undefined, 1600, signal, attempt)
    const received = performance.now()
    signal?.throwIfAborted()
    check(ticket === this.ticket && this.active && !this.manual, 'Playback interrupted.')
    this.checkTrack(state, 'SYNC_SCRIPT_PLAYING')
    const ms = state.syncScriptCurrentTime
    check(Number.isSafeInteger(ms) && ms >= 0, models[this.model] + ' script time unavailable.')
    const stable = () =>
      revision === this.valveRevision && !this.hold?.pending && !this.hold?.released
    const canRead = stable()
    if (canRead && this.model === 'glide')
      check(valves(state) === (this.hold?.side ?? 'closed'), 'Unexpected valve state.')
    // A response can belong to a losing attempt. Publish only the accepted
    // pair and never overwrite valve state that changed during the check.
    return {
      ms,
      mid: (sent + received) / 2,
      latency: (received - sent) / 2,
      commit: () => {
        if (ticket === this.ticket && canRead && stable()) this.read(state)
      },
    }
  }
  releasePairPulse() {
    if (this.groupStop && this.sequence && !this.manual && this.hold?.pulse) this.hold.release()
  }
  pairPulse(side: Stroke, width: number) {
    if (
      !this.groupStop ||
      this.model !== 'glide' ||
      !this.sequence ||
      this.manual ||
      !this.active ||
      this.hold ||
      this.loading ||
      this.stopping ||
      this.uncertain ||
      !this.device.events ||
      this.device.mode !== 'SYNC_SCRIPT_PLAYING' ||
      valves(this.device) !== 'closed' ||
      performance.now() >= this.deadline ||
      !this.balance.allows(side, width, 'paired') ||
      !this.sequence.budget.reserve(side)
    )
      return false
    // openValve starts the close deadline on dispatch. A failed closure
    // invokes groupStop and keeps the existing unconfirmed-stop interlock.
    void this.openValve(side, width, 'paired').catch(() => {})
    return true
  }
  watch() {
    this.monitor = setInterval(() => void this.poll(), this.model === 'pump' ? PUMP_POLL_MS : 3500)
    if (this.model !== 'pump') void this.events()
  }
  private button(lines: string[]) {
    const events = lines.map((line) => /^event:\s*(\S+)\s*$/.exec(line)?.[1])
    const pause = events.includes('pause-button-pressed')
    const stop = events.some(
      (name) =>
        name &&
        ['mode-button-pressed', 'speed-minus-button-pressed', 'speed-down-button-pressed'].includes(
          name,
        ),
    )
    if (!pause && !stop) return
    if (this.groupStop) {
      void this.groupStop('Stopped by device button.').catch(() => {})
      return
    }
    // A delayed edit can be paused once the first target was confirmed.
    // An interrupted initial start still has to be cancelled outright.
    const pilotEdit = this.manual?.autopilot && this.manual.targetSpeed !== undefined
    if (
      stop ||
      this.model !== 'ultra' ||
      (this.manual && !this.manual.autopilot) ||
      (this.loading && !pilotEdit)
    ) {
      this.buttonPaused = false
      ++this.pauseRevision
      if (this.active || this.loading) void this.stop('Stopped by device button.').catch(() => {})
      return
    }
    // A repeated event during the stop handshake must never restart a run.
    // Always honor a pause while moving, even just after resuming.
    const now = performance.now()
    if (this.active) {
      this.lastPause = now
      this.notify('button-pausing', this.device)
      void this.stop('Paused by device button.', false, true).catch(() => {})
    } else if ((this.canResumeFromButton || this.canResumePilot) && now - this.lastPause >= 350) {
      this.lastPause = now
      this.notify('button-resume', this.device)
    }
  }
  private async events() {
    const sub = (this.feed = new AbortController())
    try {
      const res = await this.transport(
        'https://' + this.cluster + '/events/stream?deviceToken=' + encodeURIComponent(this.token),
        { redirect: 'error', signal: sub.signal, headers: { Accept: 'text/event-stream' } },
      )
      if (!res.ok || !res.body) return
      this.device.events = true
      this.notify('state', this.device)
      const stream = res.body.getReader(),
        decoder = new TextDecoder()
      let buf = ''
      while (!sub.signal.aborted) {
        const { value, done } = await stream.read()
        if (done) break
        buf += decoder.decode(value, { stream: true })
        const lines = buf.split(/\r?\n/)
        buf = lines.pop()!.slice(-2000)
        if (!sub.signal.aborted) this.button(lines)
      }
    } catch {
    } finally {
      this.buttonPaused = false
      this.device.events = false
      if (!sub.signal.aborted) {
        this.notify(
          'state',
          this.device,
          'Button events unavailable. Use the app or physical power control.',
        )
        if (this.active) void this.stop('Button event stream lost.').catch(() => {})
      }
    }
  }
  private async poll() {
    if (
      this.polling ||
      this.loading ||
      this.stopping ||
      // Studio checks both script clocks itself. Paired video uses the normal Ultra poll.
      (this.groupStop && this.active && !this.manual && !this.mediaEnd)
    )
      return
    const ticket = this.ticket
    const revision = this.valveRevision
    this.polling = true
    const sent = performance.now()
    try {
      const s = await this.request(
        'state',
        undefined,
        this.model === 'pump' ? STALE_AFTER_MS : undefined,
      )
      if (
        ticket !== this.ticket ||
        revision !== this.valveRevision ||
        this.hold?.released ||
        this.hold?.pending
      )
        return
      if (this.groupStop && !this.active && this.idle(s.operationalMode)) this.recordIdleReply(sent)
      this.read(s)
      if (
        this.buttonPaused &&
        (this.pilotPaused
          ? s.operationalMode !== 'OSCILLATOR_PAUSED'
          : s.operationalMode !== 'SYNC_SCRIPT_PAUSED' ||
            s.syncScriptToken !== this.script ||
            s.syncScriptLoop)
      )
        this.buttonPaused = false
      if (
        this.model === 'glide' &&
        this.active &&
        (this.manual || this.sequence) &&
        valves(s) !== (this.hold?.side ?? 'closed')
      ) {
        await this.stop('Stroke valve state changed unexpectedly.')
        return
      }
      if (this.model === 'pump' && this.active && this.device.pressure === undefined) {
        await this.stop('Pressure unavailable. Check the pump and release.').catch(() => {})
        return
      }
      if (
        this.active &&
        (this.manual
          ? s.operationalMode !== this.manualMode() ||
            ((this.groupStop || this.manual.autopilot) &&
              this.model === 'ultra' &&
              (s.oscillatorTargetSpeed !== this.manual.targetSpeed ||
                s.oscillatorLowPoint !== this.manual.low ||
                s.oscillatorHighPoint !== this.manual.high)) ||
            (this.model === 'glide' && s.targetSpeed !== this.manual.targetSpeed) ||
            (this.model === 'pump' && !this.matchesPumpTarget(s, this.manual.targetKpa))
          : !['SYNC_SCRIPT_PLAYING', 'SYNC_PLAYING'].includes(s.operationalMode) ||
            s.syncScriptToken !== this.script ||
            s.syncScriptLoop === true)
      ) {
        await this.stop('Device playback changed or ended.')
        return
      }
      this.notify('state', this.device)
    } catch {
      if (ticket !== this.ticket) return
      this.buttonPaused = false
      this.device = {
        ...this.device,
        mode: 'UNREACHABLE',
        pressure: undefined,
        pressureTarget: undefined,
        pressureAt: undefined,
      }
      this.notify('state', this.device, 'Connection lost. Verify the device independently.')
      if (this.active) void this.stop('Connection interrupted.').catch(() => {})
    } finally {
      this.polling = false
    }
  }
  private matchesPumpTarget(state: any, expected?: number) {
    // Allow for feedback rounded to tenths of a kPa.
    return (
      expected !== undefined &&
      Number.isFinite(state.targetVacuumKpa) &&
      Math.abs(state.targetVacuumKpa - expected) <= 0.051
    )
  }
  private manualMode() {
    if (this.model === 'pump') return 'MANUAL'
    return this.model === 'ultra' ? 'OSCILLATOR_PLAYING' : 'TARGET_SPEED_PLAYING'
  }
  // A held button renews a local lease. It never sends repeat opens to the service.
  strokeHeld() {
    const h = this.hold
    if (h && !h.pulse && !h.released) h.renew()
  }
  releaseManualHold() {
    if (this.hold && !this.hold.pulse) this.hold.release()
  }
  // A sync script carries speed only. Schedule valve windows against the same
  // clock after the API confirms the script. Never replay an earlier pulse.
  private armValves(ticket: number, at: number, state: any) {
    const seq = this.sequence
    if (!seq) return
    check(
      valves(state) === 'closed' && !state.syncScriptLoop,
      'Check both stroke valves before playing.',
    )
    const start = Math.max(
      at,
      Number.isFinite(state.syncScriptCurrentTime) ? state.syncScriptCurrentTime : at,
    )
    const ref = performance.now()
    const base = start + seq.offset
    let i = 0
    const next = () => {
      if (!this.active || ticket !== this.ticket || seq !== this.sequence) return
      const now = base + performance.now() - ref
      while (i < seq.windows.length) {
        const window = seq.windows[i++]
        if (
          window.start < at + seq.offset ||
          window.end <= now ||
          window.end > seq.end + seq.offset
        )
          continue
        if (window.start > now) {
          i--
          this.valveTimer = setTimeout(next, Math.ceil(window.start - now))
          return
        }
        // Skip a busy or late window. The close deadline never slides forward.
        if (
          !this.hold &&
          !this.loading &&
          !this.stopping &&
          performance.now() < this.deadline &&
          this.device.mode === 'SYNC_SCRIPT_PLAYING' &&
          valves(this.device) === 'closed' &&
          this.balance.allows(window.side, Math.max(1, Math.floor(window.end - now)), 'solo') &&
          seq.budget.reserve(window.side)
        ) {
          void this.openValve(window.side, Math.max(1, Math.floor(window.end - now)), 'solo').catch(
            () => {},
          )
        }
      }
    }
    this.valveTimer = setTimeout(next, 0)
  }
  updatePilotValves(program: ValveProgram) {
    const run = this.manual
    if (!run?.glidePilot || !this.gliding || !this.device.events)
      throw Error('Start Glide Autopilot first.')
    programKey(program)
    const previous = run.glidePilot
    if (previous.cadence !== program.cadence || previous.direction !== program.direction)
      run.nextPulse = performance.now() + cadenceMs[program.cadence] - 350
    // Replace the plan without touching the motor, the run timer, or an open valve's deadline.
    run.glidePilot = { ...program }
  }
  async pilotPulse(side: Stroke, manual: boolean) {
    const p = this.manual?.glidePilot
    check(
      p && this.model === 'glide' && this.device.events && (side === 'minus' || side === 'plus'),
      'Start Glide Autopilot first.',
    )
    if (
      !p ||
      !this.manual ||
      this.loading ||
      !this.gliding ||
      this.hold ||
      valves(this.device) !== 'closed'
    )
      return false
    const now = performance.now()
    if (now + p.width >= this.deadline) return false
    if (!manual) {
      if (
        !cadenceMs[p.cadence] ||
        now < (this.manual.nextPulse ?? 0) ||
        (p.direction !== 'Both' && (p.direction === 'Plus only') !== (side === 'plus'))
      )
        return false
      this.manual.nextPulse = now + cadenceMs[p.cadence] - 350
    }
    const action = pilotAction(manual, !!this.groupStop)
    if (!this.balance.allows(side, p.width, action)) return false
    await this.openValve(side, p.width, action)
    return true
  }
  async stroke(side: Stroke | null, level: Automation = 'off') {
    check(this.model === 'glide', 'Stroke controls require VacuGlide 2.')
    if (side === null) {
      if (this.manual) this.hold?.release()
      return this.hold?.closed
    }
    check(side === 'plus' || side === 'minus', 'Invalid stroke direction.')
    check(
      level === 'off' || (typeof level === 'string' && Object.hasOwn(pulses, level)),
      'Invalid pulse level.',
    )
    check(
      this.active &&
        this.manual &&
        !this.manual.glidePilot &&
        !this.uncertain &&
        !this.stopping &&
        !this.loading &&
        !this.hold &&
        performance.now() < this.deadline &&
        this.device.mode === this.manualMode() &&
        valves(this.device) === 'closed',
      'Wait for Manual Drive and both valves to be ready.',
    )
    return level === 'off'
      ? this.openValve(side, 1200, 'hold')
      : this.openValve(side, pulses[level].width, 'manual-pulse')
  }
  private async openValve(side: Stroke, delay: number, action: ValveAction) {
    const pulse = action !== 'hold'
    const expected = (s: any) =>
      this.manual
        ? s.operationalMode === this.manualMode()
        : s.operationalMode === 'SYNC_SCRIPT_PLAYING' &&
          s.syncScriptToken === this.script &&
          !s.syncScriptLoop
    const charge = this.balance.begin(side, delay, action)
    if (!charge) return
    let duration = 0
    const budget = this.sequence?.budget
    const path = 'valve/stroke-' + side
    let wake!: () => void
    const released = new Promise<void>((resolve) => {
      wake = resolve
    })
    let timer: ReturnType<typeof setTimeout>
    const manualPair = !pulse && !!this.groupStop && !!this.manual
    const sent = performance.now()
    let expired = false
    let confirmed = false
    const h: StrokeHold = {
      side,
      pulse,
      pending: true,
      released: false,
      renew: () => {
        clearTimeout(timer)
        timer = setTimeout(
          () => {
            expired = true
            h.release()
          },
          Math.max(0, Math.min(delay, charge.cap - (performance.now() - sent))),
        )
      },
      release: () => {
        if (h.released) return
        clearTimeout(timer)
        h.released = true
        // Account for the requested interval. Windows timer jitter must not
        // turn equal opposite pulses into a residual balance.
        const planned = pulse ? delay : charge.cap
        duration =
          pulse && expired ? delay : Math.min(planned, Math.round(performance.now() - sent))
        wake()
        if (manualPair) {
          const lastMs = Math.round(performance.now() - sent)
          const prev = this.manualHolds[side]
          this.manualHolds = {
            ...this.manualHolds,
            last: side,
            [side]: {
              count: (prev?.count ?? 0) + 1,
              lastMs,
              totalMs: (prev?.totalMs ?? 0) + lastMs,
              confirmed: (prev?.confirmed ?? 0) + Number(confirmed),
            },
          }
        }
      },
      closed: Promise.resolve(),
    }
    this.hold = h
    ++this.valveRevision
    h.renew()
    // Start timing when we send, not when the cloud acknowledges the open.
    let failed = false
    const opening = this.request(path, { valveState: true }, 1600)
      .then((state) => {
        confirmed = expected(state) && valves(state) === side
        if (h.released) return
        check(confirmed, 'Stroke valve unconfirmed.')
        budget?.confirm(side)
        this.read(state)
        this.notify('state', this.device)
      })
      .catch(() => {
        failed = true
        h.release()
      })
      .finally(() => {
        h.pending = false
      })
    const shut = () => this.request(path, { valveState: false }, 1600)
    h.closed = released.then(async () => {
      // Release immediately. A delayed open could overtake this first close.
      if (h.pending) await Promise.allSettled([opening, shut()])
      const reply = await shut()
      const state =
        reply?.operationalMode && valves(reply) === 'closed'
          ? reply
          : await this.request('state', undefined, 1600)
      check(valves(state) === 'closed', 'Stroke valve closure unconfirmed.')
      charge.finish(duration, confirmed && !failed)
      if (this.active) {
        check(expected(state), 'Playback changed during a valve command.')
        this.read(state)
        this.notify('state', this.device)
      }
      check(!failed, 'Stroke valve opening unconfirmed.')
    })
    try {
      await h.closed
    } catch (error) {
      charge.finish(duration, false)
      if (this.active) await this.stop('Valve command failed. Check the device.')
      throw error
    } finally {
      if (this.hold === h) this.hold = undefined
      ++this.valveRevision
    }
  }
  private async stopGlide(inFlight?: Promise<unknown>) {
    const holding = this.hold
    holding?.release()
    const motor = () =>
      this.request(this.manual ? 'target-speed/stop' : 'sync-script/stop', null, 1800)
    const halt = async () => {
      if (inFlight) await Promise.allSettled([inFlight, motor()])
      await motor()
    }
    // Never delay stopping the motor behind valve traffic, or vice versa.
    const results = await Promise.allSettled([halt(), holding?.closed])
    const closeBoth = () =>
      Promise.allSettled(
        ['plus', 'minus'].map((side) =>
          this.request('valve/stroke-' + side, { valveState: false }, 1600),
        ),
      )
    if (
      results[1].status === 'rejected' ||
      this.uncertain ||
      (!holding && valves(this.device) !== 'closed')
    )
      await closeBoth()
    const checkState = async () => this.read(await this.request('state', undefined, 1800))
    let s = await checkState()
    if (valves(s) !== 'closed') {
      await closeBoth()
      s = await checkState()
    }
    check(
      this.idle(s.operationalMode) && valves(s) === 'closed',
      'Motor or valve stop unconfirmed.',
    )
  }
  async drive(settings: Drive, limits?: Limits) {
    const update = limits === undefined
    if (!update) this.buttonPaused = false
    check(!this.hold, 'Release the stroke control before changing speed.')
    check(!this.uncertain && !this.loading && !this.stopping, 'Wait for the previous command.')
    if (update)
      check(
        this.active && this.manual && settings.seconds === this.manual.seconds,
        'Start a manual interval first.',
      )
    else check(!this.active, 'Stop playback first.')
    const bounds = limits ?? this.manual!.limits
    validateDrive(settings, bounds, this.model)
    const autopilot = 'autopilot' in settings && settings.autopilot === true
    if (update) check(autopilot === !!this.manual?.autopilot, 'Drive mode changed.')
    const glidePilot = 'glidePilot' in settings ? settings.glidePilot : undefined
    if (update)
      check(
        (glidePilot ? programKey(glidePilot) : '') ===
          (this.manual?.glidePilot ? programKey(this.manual.glidePilot) : ''),
        'Valve program changed.',
      )
    if (autopilot || glidePilot) check(this.device.events, 'Device button stream unavailable.')
    const ticket = ++this.ticket
    const current = () => check(ticket === this.ticket, 'Manual command cancelled.')
    this.loading = true
    try {
      const state = await this.request('state', undefined, 2000)
      current()
      check(
        update
          ? state.operationalMode === this.manualMode() && performance.now() < this.deadline
          : this.idle(state.operationalMode),
        'Unexpected device state.',
      )
      if (this.model === 'pump') {
        check(Number.isFinite(state.currentVacuumKpa), 'Pump measurement unavailable.')
        if (update)
          check(
            this.matchesPumpTarget(state, this.manual?.targetKpa),
            'Pump target changed outside PulseDeck.',
          )
        else check(Math.abs(state.currentVacuumKpa) < 1, 'Release vacuum before starting.')
      }
      if (this.model === 'glide')
        check(
          valves(state) === 'closed',
          'Confirm both stroke valves are closed before Manual Drive.',
        )
      if (this.model === 'glide' && update)
        check(
          state.targetSpeed === this.manual?.targetSpeed,
          'Motor speed changed outside PulseDeck.',
        )
      if (autopilot) {
        check(this.device.events, 'Ultra button stream unavailable.')
        if (update)
          check(
            this.manual &&
              state.oscillatorTargetSpeed === this.manual.targetSpeed &&
              state.oscillatorLowPoint === this.manual.low &&
              state.oscillatorHighPoint === this.manual.high,
            'Ultra settings changed outside Autopilot.',
          )
      }
      if (glidePilot) check(this.device.events, 'Glide button stream unavailable.')
      const { seconds } = settings
      if (!update) {
        this.mediaEnd = 0
        this.manual = { limits: { ...bounds }, seconds, autopilot, glidePilot }
        this.active = true
        this.deadline = seconds ? performance.now() + seconds * 1000 : Infinity
        if (seconds) this.schedule(seconds * 1000, 0)
      }
      if ('targetInHg' in settings) {
        const targetKpa = -fromInches(settings.targetInHg)
        const command = async (path: string, body: object | null) => {
          this.pendingStart = this.request(path, body, 2500)
          const response = await this.pendingStart
          this.pendingStart = undefined
          current()
          const result =
            typeof response?.operationalMode === 'string' &&
            Number.isFinite(response.targetVacuumKpa) &&
            Number.isFinite(response.currentVacuumKpa)
              ? response
              : await this.request('state', undefined, 2000)
          current()
          check(
            this.matchesPumpTarget(result, targetKpa) && Number.isFinite(result.currentVacuumKpa),
            'Pump target unconfirmed.',
          )
          return result
        }
        // Never start from an edit. Only a confirmed start may enter MANUAL.
        let result = await command('manual/target', { targetVacuumKpa: targetKpa })
        current()
        if (!update) {
          check(
            this.idle(result.operationalMode) && Math.abs(result.currentVacuumKpa) < 1,
            'Pump is no longer idle.',
          )
          result = await command('manual/start', null)
          current()
        }
        check(result.operationalMode === 'MANUAL', 'Manual hold unconfirmed.')
        this.manual!.targetKpa = targetKpa
        this.read(result)
        return this.device
      }
      const { speed, low: minY, high: maxY } = settings
      this.pendingStart =
        this.model === 'ultra'
          ? this.request('oscillate', { speed, minY, maxY }, 2500)
          : this.request('target-speed', { targetSpeed: speed }, 2500)
      const result = await this.pendingStart
      current()
      this.read(result)
      check(
        result.operationalMode === this.manualMode() &&
          (this.model === 'ultra'
            ? result.oscillatorTargetSpeed === speed &&
              result.oscillatorLowPoint === minY &&
              result.oscillatorHighPoint === maxY
            : result.targetSpeed === speed && valves(result) === 'closed'),
        'Manual settings unconfirmed.',
      )
      this.manual!.targetSpeed = speed
      if (this.model === 'ultra') {
        this.manual!.low = minY
        this.manual!.high = maxY
      }
      return this.device
    } catch (e) {
      if (ticket === this.ticket && this.active)
        await this.stop('Manual command failed. Playback stopped.')
      throw e
    } finally {
      this.pendingStart = undefined
      this.loading = false
    }
  }
  private schedule(end: number, at: number) {
    clearTimeout(this.timer)
    this.timer = setTimeout(
      () => void this.stop('Session time reached.').catch(() => {}),
      Math.max(0, Math.min(end - at, this.deadline - performance.now())),
    )
  }
  async seek(at: number) {
    check(
      this.active && !this.uncertain && !this.loading && !this.stopping && this.mediaEnd > 0,
      'Only an active video session can seek.',
    )
    check(this.model !== 'pump', 'Pause before seeking a pressure session.')
    check(Number.isSafeInteger(at) && at >= 0 && at < this.mediaEnd, 'Invalid video position.')
    clearTimeout(this.valveTimer)
    const ticket = ++this.ticket
    const current = () =>
      check(
        ticket === this.ticket && this.active && performance.now() < this.deadline,
        'Seek cancelled.',
      )
    const sameScript = (s: any) =>
      check(
        s.operationalMode === 'SYNC_SCRIPT_PLAYING' &&
          s.syncScriptToken === this.script &&
          !s.syncScriptLoop,
        'The device changed playback.',
      )
    this.loading = true
    try {
      // Keep the old stop timer armed until the device is verified.
      if (this.hold) {
        this.hold.release()
        await this.hold.closed
        current()
      }
      const s = await this.request('state', undefined, 1800)
      current()
      sameScript(s)
      this.schedule(this.mediaEnd, at)
      this.pendingStart = this.request('sync-script/start', { startTimeMs: at }, 2200)
      const response = await this.pendingStart
      current()
      sameScript(response)
      this.read(response)
      this.armValves(ticket, at, response)
      return this.device
    } catch (e) {
      if (ticket === this.ticket && this.active) await this.stop('Seek failed. Playback stopped.')
      throw e
    } finally {
      this.pendingStart = undefined
      this.loading = false
    }
  }
  async start(
    plan: Plan,
    limits: Limits,
    at: number,
    videoMs?: number,
    original = false,
    buttonResume = false,
  ) {
    if (buttonResume) check(this.canResumeFromButton, 'No paused Ultra session to resume.')
    this.buttonPaused = false
    check(
      !this.active && !this.loading && !this.stopping && !this.uncertain,
      'Wait for a confirmed stop.',
    )
    check(this.model !== 'pump' || this.device.pumpSync, pumpSyncIssue)
    const data = compilePlayback(plan, limits, this.model, videoMs, original)
    this.mediaEnd = videoMs === undefined ? 0 : checkLength(duration(plan), videoMs)
    const end = this.mediaEnd
      ? plan.pump
        ? Math.min(this.mediaEnd, duration(plan))
        : this.mediaEnd
      : duration(plan)
    check(Number.isInteger(at) && at >= 0 && at < end, 'Invalid start time.')
    const ticket = ++this.ticket
    const current = () => check(ticket === this.ticket, 'Start cancelled.')
    this.loading = true
    try {
      const state = await this.request('state')
      current()
      this.read(state)
      check(this.idle(state.operationalMode), 'Device is busy or reporting an error.')
      if (this.model === 'pump')
        check(
          Number.isFinite(state.currentVacuumKpa) && Math.abs(state.currentVacuumKpa) < 1,
          'Release vacuum and verify the reading before starting.',
        )
      const key = JSON.stringify(data)
      const sameScript =
        !!this.script &&
        this.currentKey === key &&
        this.script === state.syncScriptToken &&
        ['SYNC_SCRIPT_PAUSED', 'SYNC_PAUSED'].includes(state.operationalMode)
      if (buttonResume)
        check(
          sameScript && !state.syncScriptLoop && this.device.events,
          'Paused script changed. Review it in PulseDeck.',
        )
      if (!sameScript) {
        let file: FormData | undefined
        if (!data.exercises) {
          file = new FormData()
          file.append('file', new Blob([key], { type: 'application/json' }), 'session.funscript')
        }
        const upload = await this.request(
          'sync-script/' + (file ? 'upload-funscript' : 'upload-exercises'),
          file ?? data,
          75000,
        )
        current()
        this.read(upload)
        check(
          ['SYNC_SCRIPT_PAUSED', 'SYNC_PAUSED'].includes(upload.operationalMode) &&
            typeof upload.syncScriptToken === 'string' &&
            upload.syncScriptToken.length,
          'Could not verify loaded script.',
        )
        this.script = upload.syncScriptToken
        this.currentKey = key
      }
      if (this.model !== 'pump') {
        await this.request('sync-script/loop', { loop: false })
        current()
      }
      await this.request('sync-script/offset', { offsetTimeMs: limits.offset })
      current()
      const ready = await this.request('state')
      current()
      check(
        ['SYNC_SCRIPT_PAUSED', 'SYNC_PAUSED'].includes(ready.operationalMode) &&
          ready.syncScriptToken === this.script &&
          !ready.syncScriptLoop,
        'Playback changed. Start cancelled.',
      )
      if (this.model === 'pump')
        check(
          Number.isFinite(ready.currentVacuumKpa) && Math.abs(ready.currentVacuumKpa) < 1,
          'Verify release before starting.',
        )
      this.deadline =
        performance.now() + (this.mediaEnd && !plan.pump ? 16777214 : limits.minutes * 60000)
      if (this.model === 'glide') {
        const windows = valveWindows(plan)
        const budget =
          at > 0 && this.lastBudget?.planId === plan.id
            ? this.lastBudget.budget
            : strokeBudget(plan.glideRules ?? {})
        budget.update(plan.glideRules ?? {})
        this.lastBudget = { planId: plan.id, budget }
        this.sequence = windows.length ? { windows, offset: limits.offset, end, budget } : undefined
      }
      if (buttonResume) check(this.device.events, 'Button connection lost. Resume in PulseDeck.')
      this.active = true
      this.schedule(end, at)
      this.pendingStart = this.request('sync-script/start', { startTimeMs: at })
      const playing = await this.pendingStart
      current()
      this.read(playing)
      if (this.model === 'pump')
        check(this.device.pressure !== undefined, 'Pump measurement unavailable. Verify release.')
      check(
        ['SYNC_SCRIPT_PLAYING', 'SYNC_PLAYING'].includes(playing.operationalMode) &&
          playing.syncScriptToken === this.script,
        'Device failed to confirm playback.',
      )
      this.armValves(ticket, at, playing)
      return this.device
    } catch (e) {
      if (ticket === this.ticket && this.active) await this.stop('Start interrupted.')
      throw e
    } finally {
      this.pendingStart = undefined
      this.loading = false
    }
  }
  // Manual Stop closes the valves. Request ambient pressure first and verify
  // the sensor before stopping, including for timers, disconnects and handoffs.
  private async releaseManualPump(inFlight?: Promise<unknown>) {
    const zero = () => this.request('manual/target', { targetVacuumKpa: 0 }, 2000)
    const settled = (s: any) =>
      Number.isFinite(s.currentVacuumKpa) && Math.abs(s.currentVacuumKpa) < 1
    const read = async () => {
      const state = this.read(await this.request('state', undefined, 1800))
      this.notify('state', { ...this.device, releasing: true })
      return state
    }
    this.notify('state', { ...this.device, releasing: true })
    // A pending positive target may reach the device after the first zero.
    if (inFlight) await Promise.allSettled([zero(), inFlight])
    try {
      await zero()
    } catch {
      // A stop alone cannot establish release. Do not report success without a sensor check.
      await this.request('manual/stop', null, 1800).catch(() => {})
      const state = await read()
      check(
        this.idle(state.operationalMode) && settled(state) && this.matchesPumpTarget(state, 0),
        'Release unconfirmed.',
      )
      return
    }
    const until = performance.now() + 3500
    let state = await read()
    while (!settled(state) && performance.now() < until) {
      await new Promise((r) => setTimeout(r, 400))
      state = await read()
    }
    check(settled(state) && this.matchesPumpTarget(state, 0), 'Release unconfirmed.')
    if (state.operationalMode === 'MANUAL') {
      await this.request('manual/stop', null, 1800)
      state = await read()
    }
    check(
      this.idle(state.operationalMode) && settled(state) && this.matchesPumpTarget(state, 0),
      'Manual stop unconfirmed.',
    )
  }
  stop(reason = 'Stopped.', replacing = false, pause = false, fromPair = false): Promise<void> {
    if (this.groupStop && !fromPair) return this.groupStop(reason)
    this.buttonPaused = false
    const revision = ++this.pauseRevision
    const pilotPause =
      pause &&
      this.active &&
      !!this.manual?.autopilot &&
      this.manual.targetSpeed !== undefined &&
      !this.uncertain
    const allowResume =
      pause &&
      this.model === 'ultra' &&
      this.active &&
      !this.manual &&
      !this.loading &&
      !this.uncertain
    if (this.stopping) return this.stopping
    ++this.ticket
    clearTimeout(this.timer)
    clearTimeout(this.valveTimer)
    const moving = this.active || this.uncertain
    const endpoint = this.manual
      ? this.model === 'ultra'
        ? 'oscillate/stop'
        : 'target-speed/stop'
      : 'sync-script/stop'
    this.active = false
    const inFlight = this.pendingStart
    const attempt = async () => {
      if (moving && this.model === 'pump' && this.manual) {
        await this.releaseManualPump(inFlight)
      } else if (moving && (this.manual || this.sequence) && this.model === 'glide') {
        await this.stopGlide(inFlight)
      } else if (moving) {
        if (inFlight) {
          await Promise.allSettled([inFlight, this.request(endpoint, null)])
        }
        await this.request(endpoint, null)
        let s = this.read(await this.request('state'))
        if (this.model === 'pump') {
          for (let i = 0; i < 3 && Math.abs(s.currentVacuumKpa) >= 1; i++) {
            await new Promise((r) => setTimeout(r, 500))
            s = this.read(await this.request('state'))
          }
          check(
            Number.isFinite(s.currentVacuumKpa) && Math.abs(s.currentVacuumKpa) < 1,
            'Vacuum release unconfirmed.',
          )
        }
        check(this.idle(s.operationalMode), 'Motion stop unconfirmed.')
        this.pilotPaused =
          pilotPause &&
          revision === this.pauseRevision &&
          this.device.events &&
          s.operationalMode === 'OSCILLATOR_PAUSED'
        this.buttonPaused =
          this.pilotPaused ||
          (allowResume &&
            revision === this.pauseRevision &&
            this.device.events &&
            s.operationalMode === 'SYNC_SCRIPT_PAUSED' &&
            !!this.script &&
            s.syncScriptToken === this.script &&
            !s.syncScriptLoop)
      }
      this.manual = undefined
      this.sequence = undefined
      this.uncertain = false
      this.notify(replacing ? 'handoff' : 'stopped', this.device, reason)
    }
    this.stopping = attempt()
      .catch(() => {
        this.uncertain = true
        const warning =
          this.model === 'pump'
            ? 'Release unconfirmed. Use the physical emergency release now.'
            : this.model === 'glide' && (this.manual || this.sequence)
              ? 'Motor stop or valve closure unconfirmed. Use the physical power control now.'
              : 'Stop unconfirmed. Use the physical power control now.'
        this.notify('warning', this.device, warning)
        throw Error(warning)
      })
      .finally(() => {
        this.stopping = undefined
      })
    return this.stopping
  }
  close() {
    this.buttonPaused = false
    ++this.ticket
    this.feed?.abort()
    clearInterval(this.monitor)
    clearTimeout(this.valveTimer)
    clearTimeout(this.timer)
    this.token = ''
    this.script = ''
    this.currentKey = ''
  }
}
