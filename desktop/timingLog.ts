import { randomUUID } from 'node:crypto'
import type { PairedNetwork } from './networkCheck.ts'
import { join } from 'node:path'
import { mkdir, open, readdir, lstat, unlink, type FileHandle } from 'node:fs/promises'
import type { Model } from '../src/engine.ts'
import type { PairModel, PairReading } from '../src/paired.ts'
import type { ValveWindow } from '../src/glide.ts'

const filename = /^paired-\d{17}-[a-f0-9-]{36}\.jsonl$/
const safeNumber = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null
const routes = new Set([
  'state',
  'sync-script/upload-funscript',
  'sync-script/loop',
  'sync-script/offset',
  'sync-script/start',
  'sync-script/stop',
  'valve/stroke-plus',
  'valve/stroke-minus',
  'oscillate',
  'oscillate/stop',
  'target-speed',
  'target-speed/stop',
])
type Fields = Record<string, string | number | boolean | null | (number | null)[] | undefined>

// Error strings can include external data. Only these categories reach disk.
function category(reason: string) {
  const codes: [RegExp, string][] = [
    [/clock gap reliably/i, 'timing_uncertain'],
    [/complete timing check|reply took/i, 'deadline'],
    [/clocks differ/i, 'clock_gap'],
    [/stalled|jumped|progressing/i, 'clock_progress'],
    [/heartbeat/i, 'heartbeat'],
    [/lost|unreachable|offline|interrupted connection/i, 'connection'],
    [/device button/i, 'device_button'],
    [/shortcut/i, 'shortcut'],
    [/Exiting/i, 'exit'],
    [/disconnect/i, 'disconnect'],
    [/valve/i, 'valve'],
    [/rate limit/i, 'rate_limit'],
    [/changed script|playback changed/i, 'device_state'],
    [/ended|timer|time reached/i, 'ended'],
    [/start failed|playback interrupted/i, 'start_failed'],
    [/manual command|adjustment/i, 'manual_command'],
    [/paused/i, 'pause'],
    [/^Stopped\.|^Both devices stopped\./i, 'user_stop'],
  ]
  return codes.find(([pattern]) => pattern.test(reason))?.[1] ?? 'other'
}

// One serial write queue per app. No file operation is awaited by playback or Stop.
export class PairLogs {
  readonly folder: string
  private readonly marker: string
  private readonly version: string
  private tail = Promise.resolve()
  enabled = false
  failed = false
  reportFailure?: () => void
  readonly network?: PairedNetwork
  constructor(profile: string, version: string, network?: PairedNetwork) {
    this.network = network
    this.folder = join(profile, 'Timing')
    this.marker = join(profile, 'paired-timing.enabled')
    this.version = version
  }
  async load() {
    await this.network?.load()
    try {
      this.enabled = (await lstat(this.marker)).isFile()
    } catch (e) {
      this.enabled = false
      if ((e as NodeJS.ErrnoException).code !== 'ENOENT') this.failed = true
    }
  }
  async directory() {
    await mkdir(this.folder, { recursive: true, mode: 0o700 })
    const info = await lstat(this.folder)
    if (info.isSymbolicLink() || !info.isDirectory()) throw Error('Invalid timing folder.')
    return this.folder
  }
  async configure(enabled: boolean) {
    if (enabled) await this.directory()
    else await this.network?.configure(false)
    if (enabled !== this.enabled) {
      if (enabled) await (await open(this.marker, 'wx', 0o600)).close()
      else await unlink(this.marker)
      this.enabled = enabled
    }
    this.failed = false
    return this.enabled
  }
  flush() {
    return this.tail
  }
  start(
    mode: 'studio' | 'manual' | 'media' | 'autopilot',
    at: number,
    baseline: Record<PairModel, number[]>,
  ) {
    if (!this.enabled) return
    this.failed = false
    const stamp = new Date().toISOString()
    const file = 'paired-' + stamp.replace(/\D/g, '') + '-' + randomUUID() + '.jsonl'
    let handle: FileHandle | undefined
    let broken = false
    let endCheck: (() => void) | undefined
    const enqueue = (work: () => Promise<void>) => {
      this.tail = this.tail.then(work).catch(() => {
        broken = true
        this.failed = true
        this.reportFailure?.()
      })
    }
    enqueue(async () => {
      const dir = await this.directory()
      handle = await open(join(dir, file), 'wx', 0o600)
      endCheck = this.network?.start(file)
      const older = (await readdir(dir, { withFileTypes: true }))
        .filter((e) => e.isFile() && e.name !== file && filename.test(e.name))
        .map((e) => e.name)
        .sort()
        .reverse()
        .slice(4)
      for (const name of older) {
        try {
          await unlink(join(dir, name))
          void this.network?.rotate(name).catch(() => {})
        } catch {
          this.failed = true
          this.reportFailure?.()
        }
      }
    })
    const session = new TimingSession((line) => {
      if (line === null)
        enqueue(async () => {
          // The helper reads the final stop/reply rows only after the writer has flushed.
          try {
            await handle?.close()
          } finally {
            endCheck?.()
          }
        })
      else if (!broken)
        enqueue(async () => {
          if (!broken && handle) await handle.writeFile(line, 'utf8')
        })
    })
    session.begin(mode, this.version, stamp, at, baseline)
    return session
  }
}

export class TimingSession {
  private startTime = performance.now()
  private next = 0
  private checkId = 0
  private pending = new Map<number, { model: Model; start: number }>()
  private ended = false
  private readonly write: (line: string | null) => void
  constructor(write: (line: string | null) => void) {
    this.write = write
  }
  private emit(event: string, fields: Fields = {}) {
    if (this.ended) return
    this.write(
      JSON.stringify({ tMs: Math.round(performance.now() - this.startTime), event, ...fields }) +
        '\n',
    )
  }
  begin(
    mode: 'studio' | 'manual' | 'media' | 'autopilot',
    version: string,
    startedUtc: string,
    at: number,
    idle: Record<PairModel, number[]>,
  ) {
    this.emit('start', {
      schema: 1,
      version,
      mode,
      startedUtc,
      atMs: at,
      idleUltraMs: idle.ultra.slice(-5).map(safeNumber),
      idleGlideMs: idle.glide.slice(-5).map(safeNumber),
    })
  }
  request(model: Model, route: string, opening: unknown, attempt?: 'first' | 'retry') {
    const id = ++this.next
    const start = performance.now()
    this.pending.set(id, { model, start })
    this.emit('request', {
      id,
      model,
      operation: routes.has(route) ? route : 'other',
      check: attempt ? this.checkId : undefined,
      attempt,
      open: route.startsWith('valve/') && typeof opening === 'boolean' ? opening : undefined,
    })
    return (
      outcome: 'ok' | 'http' | 'invalid_json' | 'network' | 'timeout' | 'cancelled',
      status?: number,
      state?: {
        syncScriptCurrentTime?: unknown
        strokePlusValve?: unknown
        strokeMinusValve?: unknown
      },
    ) => {
      if (!this.pending.delete(id)) return
      this.emit('reply', {
        id,
        model,
        ms: Math.round(performance.now() - start),
        outcome,
        status,
        scriptMs: attempt ? safeNumber(state?.syncScriptCurrentTime) : undefined,
        plus: typeof state?.strokePlusValve === 'boolean' ? state.strokePlusValve : undefined,
        minus: typeof state?.strokeMinusValve === 'boolean' ? state.strokeMinusValve : undefined,
      })
    }
  }
  checking(at: number) {
    this.emit('check_start', { check: ++this.checkId, atMs: at })
  }
  retry() {
    this.emit('retry', { check: this.checkId })
  }
  reading(r: PairReading) {
    this.emit('check', {
      check: this.checkId,
      atMs: r.at,
      ultraMs: r.ultra,
      glideMs: r.glide,
      firstUltraMs: r.retry?.original.ultra,
      firstGlideMs: r.retry?.original.glide,
      recoveryMs: r.retry?.elapsed,
      ultraLeadMs: r.difference,
      result: r.timedOut
        ? 'deadline'
        : r.noisy
          ? 'timing_uncertain'
          : r.problem
            ? category(r.problem)
            : r.retry
              ? 'recovered'
              : 'ok',
    })
  }
  cue(
    window: ValveWindow,
    at: number,
    result: 'sent' | 'uncertain' | 'late' | 'attempted' | 'feed' | 'unavailable',
  ) {
    this.emit('cue', {
      atMs: at,
      plannedMs: window.start,
      widthMs: window.end - window.start,
      side: window.side,
      result,
    })
  }
  resume(at: number) {
    this.emit('resume', { atMs: at })
  }
  stopping(why: string, at?: number) {
    this.emit('stopping', { reason: category(why), atMs: at })
  }
  pause(at: number) {
    this.emit('pause', { atMs: at })
  }
  finish(
    reason: string,
    faults: PairModel[],
    counts?: { sent: number; skipped: number; uncertain: number; recovered: number },
  ) {
    if (this.ended) return
    for (const [id, { model, start }] of this.pending) {
      this.emit('outstanding', { id, model, waitedMs: Math.round(performance.now() - start) })
    }
    this.emit('end', {
      reason: category(reason),
      ultraStopUnconfirmed: faults.includes('ultra'),
      glideStopUnconfirmed: faults.includes('glide'),
      checks: this.checkId,
      requests: this.next,
      outstanding: this.pending.size,
      sent: counts?.sent,
      skipped: counts?.skipped,
      uncertain: counts?.uncertain,
      recovered: counts?.recovered,
    })
    this.pending.clear()
    this.ended = true
    this.write(null)
  }
}
