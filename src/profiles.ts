import type { Model, Phase, Plan } from './engine.ts'
import { strokeName } from './glide.ts'
import { vacuumLabel } from './pressure.ts'

export const profiles = {
  ultra: {
    editor: 'Speed & travel',
    session: 'Position script',
    media: 'Video + position script',
    formats: 'Funscript, CSV or a compatible .pulse.json project',
    help: 'Set motor speed and the travel range. Position previews come from the script. The device does not report its live position.',
  },
  glide: {
    editor: 'Motor speed & valves',
    session: 'Speed script',
    media: 'Video + speed script',
    formats: 'Funscript, CSV or a compatible .pulse.json project',
    help: 'Set speed and time Stroke − or Stroke + in Studio. The device reports valve states, without a pressure reading. Keep PulseDeck open for timed valve commands.',
  },
  pump: {
    editor: 'Vacuum holds & releases',
    session: 'Pressure routine',
    media: 'Video + pressure routine',
    formats: 'VacuPump .pulse.json projects only',
    help: 'Set the vacuum limit, then choose hold targets and release durations. End every routine with a release. Studio and video playback require sync support.',
  },
}

export const hasValves = (p: Plan) => p.phases.some((s) => s.valve !== undefined)
export const hasTravel = (p: Plan) => p.phases.some((s) => s.travel !== undefined)
export function compatible(p: Plan, model: Model) {
  if (p.forModel && p.forModel !== model) return false
  if (p.pump) return model === 'pump' && !hasValves(p) && !hasTravel(p)
  return (
    model !== 'pump' && (!hasValves(p) || model === 'glide') && (!hasTravel(p) || model === 'ultra')
  )
}
export function planLabel(p: Plan, model: Model) {
  if (hasValves(p)) return 'Speed + timed valves'
  if (hasTravel(p)) return 'Speed + travel'
  return profiles[model].session
}
// Existing saved levels are percentages of the limit. Editing a speed stores the
// actual requested script percentage, so another change of limit cannot amplify it.
export function peakSpeed(s: Phase, cap: number) {
  return s.shape === 'Break'
    ? 0
    : s.fixedSpeed
      ? s.level
      : Number(((cap * s.level) / 100).toFixed(2))
}
export function phaseLabel(s: Phase, model: Model, cap: number) {
  if (model === 'pump') return s.shape === 'Break' ? 'Release' : vacuumLabel(s.level) + ' hold'
  if (s.shape === 'Break')
    return model === 'ultra' ? 'Hold position' : 'Motor stopped · Valves closed'
  const speed = peakSpeed(s, cap) + '% ' + (s.shape === 'Steady' ? 'speed' : 'peak')
  if (model === 'glide')
    return speed + ' · ' + (s.valve ? strokeName(s.valve.side) : 'Valves closed')
  return speed + (s.travel ? ' · ' + s.travel.low + '–' + s.travel.high + '% travel' : '')
}
