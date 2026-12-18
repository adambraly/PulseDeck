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
  ultra: number
  glide: number
  low: number
  high: number
  seconds: number
}
export type PairPhase = 'paused' | 'idle' | 'starting' | 'running' | 'stopping' | 'fault'
export type PairState = {
  phase: PairPhase
  studio?: {
    at: number
    stamp: number
    drift?: number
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
    !!v && Object.keys(v).every((k) => ['ultra', 'glide', 'low', 'high', 'seconds'].includes(k)),
    'Invalid paired controls.',
  )
  const ultra = { speed: v.ultra, low: v.low, high: v.high, seconds: v.seconds }
  const glide = { speed: v.glide, low: 0, high: 100, seconds: v.seconds }
  validateDrive(ultra, l.ultra, 'ultra')
  validateDrive(glide, l.glide, 'glide')
  return { ultra, glide }
}
export const pairMaxSeconds = (l: PairLimits) =>
  Math.min(300, l.ultra.minutes * 60, l.glide.minutes * 60)
export const offline = (d: Device) =>
  d.mode === 'UNREACHABLE' || d.mode === 'POWERED_OFF' || d.mode.startsWith('ERROR')
export const motorMoving = (d: Device) => /PLAYING|GO_TO|^MANUAL$/.test(d.mode)
