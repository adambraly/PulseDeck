import type { Device, Plan } from './engine.ts'

// Saved limits and Hold levels are always positive kPa magnitudes, including v1.3 projects.
// Only the controls use inHg. The API represents vacuum with a negative sign.
export const KPA_PER_INHG = 3.386389
export const MAX_INHG = 17
export const STEP_INHG = 0.5
export const PUMP_POLL_MS = 1000
export const STALE_AFTER_MS = PUMP_POLL_MS * 3

export function inches(kpa: number) {
  return Number((kpa / KPA_PER_INHG).toFixed(2))
}
export function fromInches(value: number) {
  if (
    !Number.isFinite(value) ||
    value < 0 ||
    value > MAX_INHG ||
    !Number.isInteger(value / STEP_INHG)
  )
    throw Error('Choose 0 to 17 inHg in steps of 0.5.')
  return Number((value * KPA_PER_INHG).toFixed(7))
}
export const MAX_VACUUM_KPA = fromInches(MAX_INHG)
export function manualCeiling(kpa: number) {
  if (!validVacuum(kpa)) return 0
  let value = MAX_INHG
  while (value && fromInches(value) > kpa) value -= STEP_INHG
  return value
}
export const pumpSyncIssue =
  'This firmware supports Manual Drive only. Script playback needs sync-capable firmware.'
// v1.3 plans and limits were stored as whole kPa. Keep their exact original values.
export function legacyPressure(kpa: number) {
  return Number.isInteger(kpa) && kpa >= 1 && kpa <= 10
}
export function validVacuum(kpa: number) {
  if (legacyPressure(kpa)) return true
  if (!Number.isFinite(kpa) || kpa < 0 || kpa > MAX_VACUUM_KPA) return false
  const value = inches(kpa)
  return Number.isInteger(value / STEP_INHG) && fromInches(value) === kpa
}
export function vacuumLabel(kpa: number) {
  return Number.isFinite(kpa)
    ? inches(kpa).toFixed(legacyPressure(kpa) ? 2 : 1) + ' inHg'
    : 'Unavailable'
}
export const zone = (inHg: number) => (inHg <= 6 ? 'green' : inHg <= 10 ? 'yellow' : 'red')
export function peakVacuum(plan: Plan) {
  return plan.phases.reduce((peak, s) => (s.shape === 'Hold' ? Math.max(peak, s.level) : peak), 0)
}
export function pressureReading(device: Device, now: number) {
  const stamp = device.pressureAt
  const fresh =
    stamp !== undefined &&
    now >= stamp &&
    now - stamp < STALE_AFTER_MS &&
    device.mode !== 'UNREACHABLE'
  function reading(signed: number | undefined) {
    if (!fresh || typeof signed !== 'number' || !Number.isFinite(signed)) return 'Unavailable'
    return inches(Math.abs(signed)).toFixed(2) + ' inHg' + (signed > 0 ? ' above ambient' : '')
  }
  return {
    measured: reading(device.pressure),
    target: reading(device.pressureTarget),
    fresh: fresh && Number.isFinite(device.pressure),
  }
}
