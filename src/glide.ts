import type { Device, Plan } from './engine.ts'

export type Stroke = 'minus' | 'plus'
export type ValveTiming = {
  side: Stroke
  openMs: number
  closedSecs: number
  delaySecs: number
  maxPulses?: number
}
export type GlideRules = {
  minSpeed?: number
  maxSpeed?: number
  plusRun?: number
  minusRun?: number
  plusTotal?: number
  minusTotal?: number
}

export const directions = ['minus', 'plus'] as const
export function ruleLabel(r: GlideRules) {
  const parts: string[] = []
  if (r.maxSpeed !== undefined)
    parts.push(
      'Speed ' + (r.minSpeed === r.maxSpeed ? '' : (r.minSpeed ?? 0) + '–') + r.maxSpeed + '%',
    )
  if (r.plusTotal === 0 && r.minusTotal === 0) return [...parts, 'Valves closed'].join(' · ')
  for (const side of directions) {
    const run = r[`${side}Run`],
      total = r[`${side}Total`]
    if (run !== undefined) parts.push(strokeName(side) + ' ≤ ' + run + ' in a row')
    if (total !== undefined) parts.push(strokeName(side) + ' ≤ ' + total + ' total')
  }
  return parts.join(' · ')
}

// Count every attempted opening. Only a confirmed opposite opening ends a run.
// Closing the valve, resting or moving the playhead never clears the counters.
export function strokeBudget(rules: GlideRules) {
  const used = { plus: 0, minus: 0 }
  const run = { plus: 0, minus: 0 }
  return {
    update(next: GlideRules) {
      rules = next
    },
    remaining(side: Stroke) {
      return Math.min(
        (rules[`${side}Run`] ?? Infinity) - run[side],
        (rules[`${side}Total`] ?? Infinity) - used[side],
      )
    },
    reserve(side: Stroke, count = 1) {
      if (count > this.remaining(side)) return false
      run[side] += count
      used[side] += count
      return true
    },
    confirm(side: Stroke) {
      run[side === 'minus' ? 'plus' : 'minus'] = 0
    },
  }
}
export type ValveWindow = { side: Stroke; start: number; end: number }
export const pulsePeriod = (v: ValveTiming) => v.openMs + Math.round(v.closedSecs * 1000)
export const pulseStart = (v: ValveTiming, index: number) =>
  v.delaySecs * 1000 + index * pulsePeriod(v)
export function pulseCount(seconds: number, v: ValveTiming) {
  const remaining = (seconds - v.delaySecs) * 1000 - v.openMs
  if (remaining < 0 || !(v.openMs > 0) || v.closedSecs < 0) return 0
  const fit = v.closedSecs ? 1 + Math.floor(remaining / pulsePeriod(v)) : 1
  return Math.min(fit, v.maxPulses ?? fit)
}
// All values here are relative to a phase. Use the same integer millisecond
// schedule for the timeline, the editor explanation and the live windows.
export function pulseTiming(seconds: number, v: ValveTiming) {
  const count = pulseCount(seconds, v)
  const valid =
    Number.isInteger(seconds) &&
    seconds >= 1 &&
    seconds <= 3600 &&
    Number.isInteger(v.delaySecs) &&
    v.delaySecs >= 0 &&
    Number.isInteger(v.openMs) &&
    v.openMs > 0 &&
    (v.closedSecs === 0 ||
      (v.closedSecs >= 1 &&
        v.closedSecs <= 3600 &&
        Math.round(v.closedSecs * 1000) / 1000 === v.closedSecs)) &&
    (v.maxPulses === undefined ||
      (Number.isInteger(v.maxPulses) && v.maxPulses >= 1 && v.maxPulses <= 10000))
  if (!valid || !count) return undefined
  const first = pulseStart(v, 0),
    last = pulseStart(v, count - 1)
  const tail = seconds * 1000 - last - v.openMs
  const end = tail > 0 ? ' Both valves stay closed for the last ' + tail / 1000 + ' s.' : ''
  let when: string
  if (count === 1) when = first === 0 ? 'immediately' : 'at ' + first / 1000 + ' s'
  else if (count === 2 && first === 0) when = 'immediately and again at ' + last / 1000 + ' s'
  else if (count <= 5) {
    const times = Array.from({ length: count - 1 }, (_, i) => String(pulseStart(v, i) / 1000))
    when = 'at ' + times.join(', ') + ' and ' + last / 1000 + ' s'
  } else
    when =
      'every ' + pulsePeriod(v) / 1000 + ' s from ' + first / 1000 + ' s to ' + last / 1000 + ' s'
  return {
    count,
    explanation:
      'Opens ' + when + ' for ' + v.openMs / 1000 + ' s' + (count > 1 ? ' each' : '') + '.' + end,
  }
}
export function pulseStatus(seconds: number, v: ValveTiming, elapsed: number) {
  const count = pulseCount(seconds, v)
  const index = Math.floor((elapsed - pulseStart(v, 0)) / pulsePeriod(v))
  if (index >= 0 && index < count && elapsed < pulseStart(v, index) + v.openMs)
    return 'Open · pulse ' + (index + 1) + ' of ' + count
  const next = Math.max(0, index + 1)
  if (next < count)
    return (
      'Closed · pulse ' +
      (next + 1) +
      ' of ' +
      count +
      ' in ' +
      Math.ceil((pulseStart(v, next) - elapsed) / 100) / 10 +
      ' s'
    )
  return 'Closed · ' + count + (count === 1 ? ' pulse complete' : ' pulses complete')
}
// Build an independent clock for the app. These commands are never serialized as positions.
export function valveWindows(plan: Plan): ValveWindow[] {
  const windows: ValveWindow[] = []
  let start = 0
  for (const phase of plan.phases) {
    const v = phase.valve
    if (v && phase.shape !== 'Break') {
      const n = pulseCount(phase.secs, v)
      for (let i = 0; i < n; i++) {
        const at = start + pulseStart(v, i)
        windows.push({ side: v.side, start: at, end: at + v.openMs })
      }
    }
    start += phase.secs * 1000
  }
  return windows
}
export type Automation = 'off' | 'low' | 'medium' | 'high'

// PulseDeck presets, in milliseconds. See the community timing reference in README.
// Durations are command spacing on the PC. The API offers no timed valve command.
export const pulses = {
  low: { width: 300, interval: 12000 },
  medium: { width: 400, interval: 9000 },
  high: { width: 500, interval: 6000 },
} as const
export type PulseSetting = { level: keyof typeof pulses; side: Stroke }
export function pulseLabel(setting: PulseSetting) {
  const preset = pulses[setting.level]
  return (
    strokeName(setting.side) + ' · ' + preset.width + ' ms every ' + preset.interval / 1000 + ' s'
  )
}
export const strokeName = (side: Stroke) => (side === 'minus' ? 'Stroke −' : 'Stroke +')
export function valves(state: Pick<Device, 'strokePlusValve' | 'strokeMinusValve'>) {
  const { strokePlusValve: plus, strokeMinusValve: minus } = state
  if (typeof plus !== 'boolean' || typeof minus !== 'boolean') return 'unknown'
  if (plus && minus) return 'both'
  return plus ? 'plus' : minus ? 'minus' : 'closed'
}
export function valveLabel(device: Device) {
  const state = valves(device)
  if (device.mode === 'UNREACHABLE' || state === 'unknown') return 'Valve status unavailable'
  if (state === 'closed') return 'Both valves closed'
  return state === 'both' ? 'Both valves open' : strokeName(state) + ' open'
}
