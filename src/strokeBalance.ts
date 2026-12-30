import type { Stroke } from './glide.ts'

export const unitMs = 300
export type ValveLimits = {
  minus: number
  plus: number
  maxMs: number
  gapMs: number
  perMinute: number
}
export const defaultValveLimits: ValveLimits = {
  plus: 3,
  minus: 5,
  maxMs: 0,
  gapMs: 0,
  perMinute: 0,
}
export const limitRanges = { plus: 50, minus: 50, maxMs: 15000, gapMs: 30000, perMinute: 120 }
export function valveLimits(x: ValveLimits): ValveLimits {
  const result = { ...defaultValveLimits }
  for (const k of Object.keys(result) as (keyof ValveLimits)[]) {
    const n = x?.[k]
    if (!Number.isSafeInteger(n) || n < 0 || n > limitRanges[k]) throw Error('Invalid valve limit.')
    result[k] = n
  }
  return result
}
// Only automated standalone playback shares the rolling fit balance.
// A hold can be renewed, whereas a pulse must fit its whole requested width.
export type ValveAction = 'solo' | 'manual-pulse' | 'paired' | 'hold'
export function pilotAction(manual: boolean, paired: boolean): ValveAction {
  return manual ? 'manual-pulse' : paired ? 'paired' : 'solo'
}
export type BalanceState = {
  limits: ValveLimits
  count: number
  ms: number
  pending?: Stroke
  uncertain: boolean
  message: string
  skippedSolo?: boolean
  blockedBy?: keyof ValveLimits
  last: number
  starts: number[]
}
const sign = (side: Stroke) => (side === 'plus' ? 1 : -1)
export function allowance(
  s: BalanceState,
  side: Stroke,
  action: ValveAction = 'solo',
  now = Date.now(),
) {
  const blocked = (reason: string, field?: keyof ValveLimits) => ({ reason, field, room: 0 })
  if (s.uncertain) return blocked('Check valves and reset while idle')
  if (s.pending) return blocked('Valve busy')
  const n = s.limits[side]
  if (!n) return blocked('Direction disabled', side)
  let room = Infinity
  if (action === 'solo') {
    const k = sign(side)
    if (k * s.count >= n) return blocked('Count limit', side)
    room = unitMs * n - k * s.ms
    if (room <= 0) return blocked('Time limit', side)
  }
  const { gapMs, perMinute, maxMs } = s.limits
  if (gapMs && now - s.last < gapMs) return blocked('Closed gap', 'gapMs')
  if (perMinute && s.starts.filter((t) => now - t < 60000).length >= perMinute)
    return blocked('Minute limit', 'perMinute')
  return {
    reason: '',
    field: maxMs && maxMs <= room ? ('maxMs' as const) : side,
    room: Math.min(room, maxMs || Infinity),
  }
}
// Two signed balances. One opposite opening offsets one request, and only
// the requested time offsets time. A late or missing close is never a credit.
export class StrokeBalance {
  state: BalanceState
  private publish: (v: BalanceState) => void
  constructor(saved?: BalanceState, publish: (v: BalanceState) => void = () => {}) {
    this.publish = publish
    this.state = {
      limits: { ...defaultValveLimits },
      count: 0,
      ms: 0,
      last: 0,
      starts: [],
      message: '',
      uncertain: false,
    }
    if (saved) {
      if (
        !Number.isSafeInteger(saved.count) ||
        !Number.isSafeInteger(saved.ms) ||
        !Array.isArray(saved.starts) ||
        !saved.starts.every(Number.isSafeInteger) ||
        !Number.isSafeInteger(saved.last)
      )
        throw Error('Invalid valve balance.')
      this.state = {
        ...this.state,
        limits: valveLimits(saved.limits),
        count: saved.count,
        ms: saved.ms,
        starts: saved.starts.slice(-120),
        last: saved.last,
        uncertain: !!saved.uncertain || !!saved.pending,
      }
    }
  }
  private change(patch: Partial<BalanceState>) {
    this.state = { ...this.state, ...patch }
    this.publish(this.state)
  }
  configure(limits: ValveLimits, reset = false) {
    if (this.state.pending) throw Error('Wait for both valves to close.')
    this.change({
      limits: valveLimits(limits),
      message: '',
      ...(reset ? { ms: 0, count: 0, uncertain: false } : {}),
    })
  }
  allows(side: Stroke, ms: number, action: ValveAction = 'solo', now = Date.now()) {
    const { reason, room, field } = allowance(this.state, side, action, now)
    if (room > 0 && (action === 'hold' || ms <= room)) return true
    let detail = reason
    if (!reason || reason === 'Time limit') {
      const available =
        field === 'maxMs'
          ? 'Max open is ' + room + ' ms'
          : room + ' ms left in the automatic allowance'
      detail = Math.round(ms) + ' ms requested · ' + available
    } else if (reason === 'Count limit') {
      detail += ' reached (' + this.state.limits[side] + ')'
    }
    const message = 'Stroke ' + (side === 'plus' ? '+' : '−') + ' skipped · ' + detail
    const skippedSolo = action === 'solo'
    if (message !== this.state.message || this.state.skippedSolo !== skippedSolo)
      this.change({ message, skippedSolo, blockedBy: field })
    return false
  }
  begin(side: Stroke, ms: number, action: ValveAction = 'solo', now = Date.now()) {
    if (!this.allows(side, ms, action, now)) return
    const cap = allowance(this.state, side, action, now).room
    const starts = [...this.state.starts.filter((t) => now - t < 60000).slice(-119), now]
    this.change({ pending: side, starts, message: '' })
    let finished = false
    return {
      cap,
      finish: (duration: number, confirmed: boolean, closedAt = Date.now()) => {
        if (finished) return
        finished = true
        const s = this.state
        if (!confirmed) {
          this.change({
            pending: undefined,
            uncertain: true,
            last: closedAt,
            message: 'Valve timing unconfirmed. Check the device.',
          })
          return
        }
        this.change({
          ...(action === 'solo'
            ? {
                count: s.count + sign(side),
                ms: s.ms + sign(side) * Math.max(0, Math.round(duration)),
              }
            : {}),
          pending: undefined,
          last: closedAt,
        })
      },
    }
  }
}
export type ValveProgram = {
  cadence: 'Off' | 'Occasional' | 'Regular' | 'Frequent'
  direction: 'Minus only' | 'Plus only' | 'Both'
  width: number
}
export const cadenceMs = { Off: 0, Occasional: 12000, Regular: 9000, Frequent: 6000 }
export function programKey(program: ValveProgram) {
  if (
    !program ||
    !Object.hasOwn(cadenceMs, program.cadence) ||
    !['Minus only', 'Plus only', 'Both'].includes(program.direction) ||
    !Number.isInteger(program.width) ||
    program.width < 100 ||
    program.width > 1000
  )
    throw Error('Invalid Autopilot valve settings.')
  return [program.cadence, program.direction, program.width].join('/')
}
export function programLabel(p: ValveProgram) {
  programKey(p)
  return p.cadence === 'Off'
    ? 'Automatic valves off'
    : p.direction + ' · ' + p.width + ' ms every ' + cadenceMs[p.cadence] / 1000 + ' s'
}
export function pulseSide(p: ValveProgram, n: number): Stroke {
  return p.direction === 'Plus only' || (p.direction === 'Both' && n % 2 === 0) ? 'plus' : 'minus'
}
