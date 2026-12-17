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
import { checkLength, compilePlayback } from '../src/sync.ts'
import { PUMP_POLL_MS, STALE_AFTER_MS, fromInches, pumpSyncIssue } from '../src/pressure.ts'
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
export class Controller {
  model: Model
  private token: string
  private cluster = 'latency.autoblowapi.com'
  private feed?: AbortController
  private monitor?: ReturnType<typeof setInterval>
  private timer?: ReturnType<typeof setTimeout>
  private ticket = 0
  private polling = false
  private currentKey = ''
  private script = ''
  private manual?: { limits: Limits; seconds: number; targetKpa?: number }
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
  private async request(path: string, body?: object | null, timeout = 5500) {
    const form = body instanceof FormData
    const headers: Record<string, string> = { 'x-device-token': this.token }
    if (body && !form) headers['Content-Type'] = 'application/json'
    const response = await this.transport(
      'https://' + this.cluster + '/' + routes[this.model] + '/' + path,
      {
        method: body === undefined ? 'GET' : 'PUT',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeout),
        body: form ? body : body ? JSON.stringify(body) : undefined,
      },
    ).catch(() => {
      throw Error('Device service unreachable or timed out.')
    })
    const errors: Record<number, string> = {
      401: 'Token rejected.',
      429: 'Device rate limit reached. Wait before retrying.',
      502: 'Device offline or its server changed. Reconnect.',
    }
    if (!response.ok)
      throw Error(
        errors[response.status] || 'Device service returned HTTP ' + response.status + '.',
      )
    return await response.json().catch(() => {
      throw Error('Unexpected device response.')
    })
  }
  private read(state: any) {
    check(typeof state?.operationalMode === 'string', 'Device state unavailable.')
    this.device = {
      ...this.device,
      mode: state.operationalMode,
      temp: state.motorTemperature,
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
  watch() {
    this.monitor = setInterval(() => void this.poll(), this.model === 'pump' ? PUMP_POLL_MS : 3500)
    if (this.model !== 'pump') void this.events()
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
        if (
          lines.some((s) =>
            /^event:\s*(pause-button-pressed|mode-button-pressed|speed-minus-button-pressed|speed-down-button-pressed)\s*$/.test(
              s,
            ),
          ) &&
          (this.active || this.loading)
        ) {
          void this.stop('Stopped by device button.').catch(() => {})
        }
      }
    } catch {
    } finally {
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
    if (this.polling || this.loading || this.stopping) return
    const ticket = this.ticket
    this.polling = true
    try {
      const s = await this.request(
        'state',
        undefined,
        this.model === 'pump' ? STALE_AFTER_MS : undefined,
      )
      if (ticket !== this.ticket) return
      this.read(s)
      if (this.model === 'pump' && this.active && this.device.pressure === undefined) {
        await this.stop('Pressure unavailable. Check the pump and release.').catch(() => {})
        return
      }
      if (
        this.active &&
        (this.manual
          ? s.operationalMode !== this.manualMode() ||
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
  async drive(settings: Drive, limits?: Limits) {
    const update = limits === undefined
    check(!this.uncertain && !this.loading && !this.stopping, 'Wait for the previous command.')
    if (update)
      check(
        this.active && this.manual && settings.seconds === this.manual.seconds,
        'Start a manual interval first.',
      )
    else check(!this.active, 'Stop playback first.')
    const bounds = limits ?? this.manual!.limits
    validateDrive(settings, bounds, this.model)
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
      const { seconds } = settings
      if (!update) {
        this.mediaEnd = 0
        this.manual = { limits: { ...bounds }, seconds }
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
            : result.targetSpeed === speed),
        'Manual settings unconfirmed.',
      )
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
      const s = await this.request('state', undefined, 1800)
      current()
      sameScript(s)
      this.schedule(this.mediaEnd, at)
      this.pendingStart = this.request('sync-script/start', { startTimeMs: at }, 2200)
      const response = await this.pendingStart
      current()
      sameScript(response)
      this.read(response)
      return this.device
    } catch (e) {
      if (ticket === this.ticket && this.active) await this.stop('Seek failed. Playback stopped.')
      throw e
    } finally {
      this.pendingStart = undefined
      this.loading = false
    }
  }
  async start(plan: Plan, limits: Limits, at: number, videoMs?: number, original = false) {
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
      if (
        !this.script ||
        this.currentKey !== key ||
        this.script !== state.syncScriptToken ||
        !['SYNC_SCRIPT_PAUSED', 'SYNC_PAUSED'].includes(state.operationalMode)
      ) {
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
  stop(reason = 'Stopped.', replacing = false): Promise<void> {
    if (this.stopping) return this.stopping
    ++this.ticket
    clearTimeout(this.timer)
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
      }
      this.manual = undefined
      this.uncertain = false
      this.notify(replacing ? 'handoff' : 'stopped', this.device, reason)
    }
    this.stopping = attempt()
      .catch(() => {
        this.uncertain = true
        const warning =
          this.model === 'pump'
            ? 'Release unconfirmed. Use the physical emergency release now.'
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
    ++this.ticket
    this.feed?.abort()
    clearInterval(this.monitor)
    clearTimeout(this.timer)
    this.token = ''
    this.script = ''
    this.currentKey = ''
  }
}
