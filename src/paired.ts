import {
  check,
  validateDrive,
  type Device,
  type Limits,
  type MotorDrive,
  type Saved,
} from './engine.ts'

export type PairModel = 'ultra' | 'glide'
export const pairModels = ['ultra', 'glide'] as const
export type PairLimits = Record<PairModel, Limits>
export type PairTokens = Record<PairModel, string>
export type PairValues = {
  pilot?: import('./strokeBalance.ts').ValveProgram
  ultra: number
  glide: number
  low: number
  high: number
  seconds: number
}
export type PairSettings = Omit<PairValues, 'seconds'>
export type HoldSummary = { count: number; lastMs: number; totalMs: number; confirmed: number }
export type ManualHolds = { minus?: HoldSummary; plus?: HoldSummary; last?: 'minus' | 'plus' }
export type PairRating = PairSettings & {
  score: number
  resistance: 'yes' | 'no' | 'unsure'
  valve: 'closed' | 'minus' | 'plus' | 'unknown' | 'both'
  holds: ManualHolds
}
export function matchPair(a: PairSettings, b: PairSettings) {
  const sameTravel = a.low === b.low && a.high === b.high
  const sameSpeeds = a.ultra === b.ultra && a.glide === b.glide
  if (sameTravel && sameSpeeds) return 0
  if (sameTravel && Math.abs(a.ultra - b.ultra) <= 5 && Math.abs(a.glide - b.glide) <= 5) return 1
  if (sameSpeeds || (sameTravel && (a.ultra === b.ultra || a.glide === b.glide))) return 2
  return 3
}
// Persist only explicit ratings and numeric summaries. Never serialize a controller or device.
export function savedRating(r: PairRating): PairRating {
  const { ultra, glide, low, high, score, resistance, valve } = r
  const integer = (v: number, min: number, max: number) =>
    Number.isSafeInteger(v) && v >= min && v <= max
  check(
    integer(ultra, 1, 100) &&
      integer(glide, 1, 100) &&
      integer(low, 0, 90) &&
      integer(high, low + 10, 100) &&
      integer(score, 1, 10) &&
      ['yes', 'no', 'unsure'].includes(resistance) &&
      ['minus', 'plus', 'closed', 'both', 'unknown'].includes(valve),
    'Invalid pairing rating.',
  )
  const holds: ManualHolds = {}
  for (const side of ['minus', 'plus'] as const) {
    const h = r.holds[side]
    if (!h) continue
    const { count, lastMs, totalMs, confirmed } = h
    check(
      integer(count, 1, Number.MAX_SAFE_INTEGER) &&
        integer(confirmed, 0, count) &&
        integer(lastMs, 0, Number.MAX_SAFE_INTEGER) &&
        integer(totalMs, lastMs, Number.MAX_SAFE_INTEGER),
      'Invalid valve timings.',
    )
    holds[side] = { count, lastMs, totalMs, confirmed }
    if (r.holds.last === side) holds.last = side
  }
  return { ultra, glide, low, high, score, resistance, valve, holds }
}
export type PairPhase = 'paused' | 'idle' | 'starting' | 'running' | 'stopping' | 'fault'
export const clockRetryMs = 500
export const maxClockReplyMs = 1000
export const maxClockDifferenceMs = 250
export type PairReading = {
  retry?: { original: Partial<Record<PairModel, number>>; elapsed: number }
  noisy?: boolean
  timedOut?: boolean
  at: number
  ultra?: number
  glide?: number
  difference?: number
  problem?: string
}
export function networkLabel(state: PairState['networkCheck']) {
  return {
    off: '',
    ready: 'Network Check starts with the next paired run',
    starting: 'Starting Network Check…',
    recording: 'Network Check running',
    saving: 'Saving network report…',
    saved: 'Network report saved',
    error: 'Network Check unavailable · Check the helper and .NET 10 Desktop Runtime',
  }[state]
}
export type PairState = {
  media?: { glide: number; adjusting?: 'start' | 'edit' | 'stop' }
  timingLog: 'off' | 'ready' | 'recording' | 'error'
  networkCheck: 'off' | 'ready' | 'starting' | 'recording' | 'saving' | 'saved' | 'error'
  idleReplies: Record<PairModel, number[]>
  lastManual?: PairSettings
  holds: ManualHolds
  readings: PairReading[]
  lastCounts?: { sent: number; skipped: number; uncertain: number; recovered: number }

  phase: PairPhase
  studio?: {
    at: number
    stamp: number
    drift?: number
    retrying: boolean
    skipped: number
    sent: number
    duration: number
  }
  ultra: Device
  glide: Device
  message: string
  faults: PairModel[]
  values?: PairValues
  since: number
  sequence: number
}
export function pairLimits(data: Saved): PairLimits {
  return { ultra: data.limits, glide: data.glideLimits ?? data.limits }
}
export function initialPair(l: PairLimits): PairValues {
  return {
    ultra: Math.min(20, l.ultra.speed),
    glide: Math.min(20, l.glide.speed),
    low: l.ultra.low,
    high: l.ultra.high,
    seconds: 0,
  }
}
export function pairCommands(v: PairValues, l: PairLimits): Record<PairModel, MotorDrive> {
  check(
    !!v &&
      Object.keys(v).every((k) =>
        ['ultra', 'glide', 'low', 'high', 'seconds', 'pilot'].includes(k),
      ),
    'Invalid paired controls.',
  )
  const ultra: MotorDrive = {
    ...(v.pilot ? { autopilot: true } : {}),
    speed: v.ultra,
    low: v.low,
    high: v.high,
    seconds: v.seconds,
  }
  const glide: MotorDrive = {
    ...(v.pilot ? { glidePilot: v.pilot } : {}),
    speed: v.glide,
    low: 0,
    high: 100,
    seconds: v.seconds,
  }
  validateDrive(ultra, l.ultra, 'ultra')
  validateDrive(glide, l.glide, 'glide')
  return { ultra, glide }
}
export const pairMaxSeconds = (l: PairLimits) =>
  Math.min(300, l.ultra.minutes * 60, l.glide.minutes * 60)
export const offline = (d: Device) =>
  d.mode === 'UNREACHABLE' || d.mode === 'POWERED_OFF' || d.mode.startsWith('ERROR')
export const motorMoving = (d: Device) => /PLAYING|GO_TO|^MANUAL$/.test(d.mode)
