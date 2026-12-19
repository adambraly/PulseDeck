import { programKey } from '../src/strokeBalance.ts'
import { check, type Drive, type Model, type Limits, type Plan } from '../src/engine.ts'
import { pulses, type PulseSetting } from '../src/glide.ts'
import { vacuumLabel } from '../src/pressure.ts'

export function presetKey(p: PulseSetting) {
  check(
    !!p &&
      (p.side === 'minus' || p.side === 'plus') &&
      typeof p.level === 'string' &&
      Object.hasOwn(pulses, p.level),
    'Invalid vacuum automation.',
  )
  return p.side + ':' + p.level
}

type Start = { plan: Plan; videoMs?: number; original: boolean } | { drive: Drive }

// Only use validated main-process settings. Never carry a permission from an
// original media upload over to a limited session or an untimed manual run.
export function boundsFor(model: Model, limits: Limits, start: Start) {
  const drive = 'drive' in start ? start.drive : undefined
  const media = 'plan' in start && start.videoMs !== undefined && model !== 'pump'
  const original = media && 'plan' in start && start.original && !!start.plan.points
  let valves = ''
  if (model === 'glide' && 'plan' in start && start.plan.phases.some((p) => p.valve)) {
    // Compare the actual schedule, including delays and the direction. Names,
    // themes and changes to the motor pattern alone never alter this key.
    let at = 0
    const schedule = []
    for (const phase of start.plan.phases) {
      const v = phase.valve
      if (v)
        schedule.push([
          at + v.delaySecs,
          phase.secs - v.delaySecs,
          v.side,
          v.openMs,
          v.closedSecs,
          v.maxPulses,
        ])
      at += phase.secs
    }
    valves = JSON.stringify([limits.offset, schedule])
  }
  const preset =
    drive && 'automation' in drive && drive.automation ? presetKey(drive.automation) : ''
  check(!preset || model === 'glide', 'Vacuum automation requires VacuGlide 2.')
  if (drive && 'glidePilot' in drive && drive.glidePilot) valves = programKey(drive.glidePilot)
  const mode =
    drive &&
    (('autopilot' in drive && drive.autopilot) || ('glidePilot' in drive && drive.glidePilot))
      ? drive.seconds
        ? 'autopilot'
        : 'continuous'
      : drive?.seconds === 0
        ? 'untimed'
        : original
          ? 'original'
          : media
            ? 'media'
            : 'timed'
  return {
    model,
    mode,
    valves,
    preset,
    seconds: drive ? drive.seconds : media ? 0 : limits.minutes * 60,
    speed: model === 'pump' ? 0 : limits.speed,
    low: model === 'ultra' ? limits.low : 0,
    high: model === 'ultra' ? limits.high : 0,
    vacuum: model === 'pump' ? limits.vacuum : 0,
  }
}
type Bounds = ReturnType<typeof boundsFor>

export function limitText(b: Bounds) {
  const output =
    b.model === 'pump'
      ? 'Vacuum limit ' + vacuumLabel(b.vacuum)
      : 'Speed limit ' +
        b.speed +
        '%' +
        (b.model === 'ultra' ? ' · Travel ' + b.low + '–' + b.high + '%' : '')
  return (
    output +
    (b.seconds
      ? ' · Up to ' + (b.seconds % 60 === 0 ? b.seconds / 60 + ' min' : b.seconds + ' s')
      : b.mode === 'untimed' || b.mode === 'continuous'
        ? ' · Timer off'
        : ' · Video duration')
  )
}

// One instance per connection. Keep each authorization intact so two
// individually approved settings never combine into a more powerful one.
export class LiveConfirmations {
  private approved: Bounds[] = []
  private presets = new Set<string>()
  private activePreset = ''
  private strict = false
  get everyStart() {
    return this.strict
  }
  set everyStart(on: boolean) {
    if (on !== this.strict) {
      this.strict = on
      this.approved = []
      this.presets.clear()
    }
  }
  reset() {
    this.approved = []
    this.presets.clear()
    this.endRun()
  }
  endRun() {
    this.activePreset = ''
  }
  needs(b: Bounds) {
    return (
      this.strict ||
      (!!b.preset && !this.presets.has(b.preset)) ||
      !this.approved.some(
        (a) =>
          a.model === b.model &&
          a.mode === b.mode &&
          b.seconds <= a.seconds &&
          b.speed <= a.speed &&
          b.low >= a.low &&
          b.high <= a.high &&
          b.vacuum <= a.vacuum &&
          (!b.valves || a.valves === b.valves),
      )
    )
  }
  started(b: Bounds) {
    if (!this.strict && this.needs(b)) {
      this.approved.push(b)
      if (this.approved.length > 32) this.approved.shift()
    }
    this.activePreset = b.preset
    if (b.preset) this.presets.add(b.preset)
  }
  needsPreset(setting: PulseSetting) {
    const key = presetKey(setting)
    return this.activePreset !== key && (this.strict || !this.presets.has(key))
  }
  selectPreset(setting: PulseSetting) {
    this.activePreset = presetKey(setting)
    this.presets.add(this.activePreset)
  }
  permitsPulse(setting: PulseSetting) {
    return this.activePreset === presetKey(setting)
  }
}
