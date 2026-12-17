import { fromInches, validVacuum, MAX_INHG, vacuumLabel } from './pressure.ts'
export const models = { ultra: 'Autoblow AI Ultra', glide: 'VacuGlide 2', pump: 'VacuPump' }
export type Model = keyof typeof models
export type Shape = 'Steady' | 'Rise' | 'Wave' | 'Fall' | 'Pulse' | 'Break' | 'Hold'
export type Phase = { name: string; secs: number; level: number; shape: Shape }
export type Point = { at: number; pos: number }
export type Plan = {
  id: string
  title: string
  theme: number
  phases: Phase[]
  points?: Point[]
  declaredMs?: number
  pump?: boolean
}
export type Limits = {
  speed: number
  low: number
  high: number
  minutes: number
  offset: number
  vacuum: number
}
export type Device = {
  model: Model
  firmware: string
  mode: string
  temp?: number
  pressure?: number
  pressureTarget?: number
  pressureAt?: number
  sequence?: number
  pumpSync?: boolean
  releasing?: boolean
  position?: number
  events: boolean
  hotkey: boolean
}
export type Saved = {
  plans: Plan[]
  favorites: string[]
  history: { title: string; ms: number; time: number; live: boolean }[]
  limits: Limits
  mediaOptions?: { custom: boolean; speed: number; low: number; high: number }
  privateMode: boolean
  reduce: boolean
}
export const defaults: Limits = { speed: 40, low: 15, high: 85, minutes: 30, offset: 0, vacuum: 0 }
export const shapes: Shape[] = ['Steady', 'Rise', 'Wave', 'Fall', 'Pulse', 'Break']
export const clamp = (x: number, min: number, max: number) => Math.max(min, Math.min(max, x))
export const duration = (p: Plan) =>
  (p.points ? (p.declaredMs ?? p.points.at(-1)?.at) : undefined) ??
  p.phases.reduce((a, b) => a + b.secs * 1000, 0)
export function clock(ms: number) {
  const t = Math.max(0, Math.floor(ms / 1000))
  const part = (n: number) => String(n).padStart(2, '0')
  return (
    (t >= 3600 ? part(Math.floor(t / 3600)) + ':' : '') +
    part(Math.floor(t / 60) % 60) +
    ':' +
    part(t % 60)
  )
}
export const uid = () => crypto.randomUUID() as string
export const phase = (name: string, secs: number, level: number, shape: Shape): Phase => ({
  name,
  secs,
  level,
  shape,
})
function preset(title: string, theme: number, ...phases: Phase[]): Plan {
  return { id: 'factory' + theme, title, theme, phases }
}
export const factory: Plan[] = [
  preset(
    'Afterglow',
    0,
    phase('Warm up', 120, 35, 'Rise'),
    phase('Build', 240, 65, 'Wave'),
    phase('Interlude', 60, 0, 'Break'),
    phase('Peak', 180, 85, 'Pulse'),
    phase('Cool down', 120, 40, 'Fall'),
  ),
  preset(
    'Slow Drift',
    1,
    phase('Ease in', 120, 25, 'Rise'),
    phase('Drift', 240, 36, 'Wave'),
    phase('Ease out', 120, 25, 'Fall'),
  ),
  preset(
    'Neon Rush',
    2,
    phase('Start', 60, 48, 'Rise'),
    phase('Pulse', 150, 90, 'Pulse'),
    phase('Reset', 30, 0, 'Break'),
    phase('Surge', 240, 95, 'Wave'),
    phase('Release', 120, 47, 'Fall'),
  ),
  preset(
    'Deep Focus',
    3,
    phase('Align', 180, 29, 'Rise'),
    phase('Steady', 420, 53, 'Steady'),
    phase('Rest', 60, 0, 'Break'),
    phase('Flow', 420, 48, 'Wave'),
    phase('Fade', 120, 30, 'Fall'),
  ),
  preset(
    'Orbit',
    4,
    phase('Launch', 90, 40, 'Rise'),
    phase('Orbit', 180, 58, 'Wave'),
    phase('Return', 90, 41, 'Fall'),
  ),
  preset(
    'Daybreak',
    5,
    phase('Sunrise', 120, 32, 'Rise'),
    phase('Float', 120, 48, 'Steady'),
    phase('Settle', 60, 31, 'Fall'),
  ),
  {
    id: 'pump-rest',
    pump: true,
    theme: 3,
    title: 'Pressure check',
    phases: [
      phase('Rest', 10, 0, 'Break'),
      phase('Hold', 5, 1, 'Hold'),
      phase('Release', 10, 0, 'Break'),
    ],
  },
]
export const check = (ok: unknown, why: string) => {
  if (!ok) throw Error(why)
}
function int(x: number, a: number, b: number, label: string) {
  check(
    Number.isInteger(x) && x >= a && x <= b,
    label + ' must be between ' + a + ' and ' + b + '.',
  )
}
export function checkLimits(l: Limits) {
  int(l.speed, 1, 100, 'Speed limit')
  int(l.low, 0, 90, 'Start')
  int(l.high, l.low + 10, 100, 'End')
  int(l.minutes, 1, 120, 'Time limit')
  int(l.offset, -2000, 2000, 'Offset')
  check(
    validVacuum(l.vacuum),
    'Choose a vacuum limit from 0 to ' + MAX_INHG + ' inHg in 0.5 steps.',
  )
}
export function validate(p: Plan) {
  check(
    typeof p.title === 'string' && p.title.trim() && p.title.length <= 70,
    'Give this session a title.',
  )
  check(
    Array.isArray(p.phases) && p.phases.length > 0 && p.phases.length <= 100,
    'Use 1–100 phases.',
  )
  if (p.points) {
    check(
      p.phases.length === 1 &&
        p.phases[0].shape === 'Steady' &&
        typeof p.phases[0].name === 'string' &&
        p.phases[0].name.length <= 48,
      'Invalid motion track.',
    )
    check(
      !p.pump && Array.isArray(p.points) && p.points.length >= 2 && p.points.length <= 100000,
      'Use 2–100,000 motion points.',
    )
    let t = -1
    for (const a of p.points) {
      int(a.at, 0, 16777214, 'Timestamp')
      int(a.pos, 0, 100, 'Position')
      check(a.at > t, 'Timestamps must increase. Check ' + a.at + ' ms.')
      t = a.at
    }
    check(p.points[0].at === 0, 'The first point must start at zero.')
    if (p.declaredMs !== undefined) int(p.declaredMs, t, 16777214, 'Declared duration')
    check(p.phases[0].secs === duration(p) / 1000, 'Imported duration mismatch.')
  } else {
    for (const s of p.phases) {
      check(
        typeof s.name === 'string' && s.name.trim().length && s.name.length <= 48,
        'Give every phase a name.',
      )
      int(s.secs, 1, 3600, 'Phase seconds')
      check(
        (p.pump ? ['Hold', 'Break'] : shapes).includes(s.shape),
        'Invalid phase for this device.',
      )
      if (p.pump) {
        check(
          validVacuum(s.level) && (s.shape !== 'Hold' || s.level > 0),
          'Choose a hold target from 0.5 to ' +
            MAX_INHG +
            ' inHg in 0.5 steps. Use Break for zero.',
        )
      } else int(s.level, 0, 100, 'Intensity')
    }
  }
  check(duration(p) <= 16777214, 'Session exceeds device timeline limit.')
}
export function importMotion(text: string, name: string): Plan {
  const raw = text.trim().replace(/^\uFEFF/, '')
  const json = raw.startsWith('{') ? JSON.parse(raw) : undefined
  const points: Point[] = json
    ? json.actions
    : raw.split(/\r?\n/).map((line) => {
        const pair = line.split(',')
        check(
          pair.length === 2 && pair.every((s) => s.trim()),
          'Expected time,position on each CSV line.',
        )
        return { at: Number(pair[0]), pos: Number(pair[1]) }
      })
  check(Array.isArray(points) && points.length >= 2, 'Expected a funscript actions array or CSV.')
  if (points[0].at > 0) points.unshift({ at: 0, pos: points[0].pos })
  const metadata = Number(json?.metadata?.duration)
  const declared = Math.round(metadata * 1000)
  const last = points.at(-1)!.at
  const declaredMs =
    Number.isSafeInteger(declared) && declared > last && declared <= 16777214 ? declared : undefined
  const plan = {
    declaredMs,
    id: uid(),
    title: name.replace(/\.[^.]+$/, '').slice(0, 70),
    theme: 4,
    points: points.map(({ at, pos }) => ({ at, pos })),
    phases: [phase('Imported motion', (declaredMs ?? last) / 1000, 100, 'Steady')],
  }
  validate(plan)
  return plan
}
export function locate(p: Plan, ms: number) {
  let start = 0
  for (const [index, s] of p.phases.entries()) {
    if (ms < start + s.secs * 1000 || index === p.phases.length - 1) return { index, start, s }
    start += s.secs * 1000
  }
  throw Error('Missing phase')
}
export function intensity(s: Phase, f: number) {
  if (s.shape === 'Break') return 0
  const amount = {
    Steady: 1,
    Hold: 1,
    Rise: 0.35 + 0.65 * f,
    Fall: 1 - 0.8 * f,
    Wave: 0.72 - 0.28 * Math.cos(8 * Math.PI * f),
    Pulse: Math.floor(f * 12) % 2 ? 0.45 : 1,
  }
  return s.level * amount[s.shape]
}
// Keep the source clock intact. Only add a stationary tail or trim the
// small end discrepancy after validating the pair in compilePlayback.
export function coverTimeline(source: Point[], end: number) {
  const points = source.filter((pt) => pt.at <= end)
  const last = points.at(-1)!
  if (last.at !== end) {
    check(points.length < 100000, 'No room for a final hold within the 100,000 point limit.')
    points.push({ at: end, pos: Math.round(sample(source, end).pos) })
  }
  return points
}
// Keep the most informative source points under the Ultra's timing limit.
// Choose a subsequence with the smallest total interpolation error.
// Adjacent candidates closer than 70 ms are valid input, not valid device moves.
function simplify(points: Point[]) {
  if (points.length < 3 || points.every((p, i) => !i || p.at - points[i - 1].at >= 70))
    return points
  const n = points.length
  const cost = new Float64Array(n).fill(Infinity),
    back = new Int32Array(n).fill(-1)
  const sums = Array.from({ length: 5 }, () => new Float64Array(n + 1))
  cost[0] = 0
  for (let i = 0; i < n; i++) {
    const { at: x, pos: y } = points[i]
    const row = [x, y, x * x, x * y, y * y]
    for (let j = 0; j < 5; j++) sums[j][i + 1] = sums[j][i] + row[j]
    for (let j = i - 1; j >= 0; j--) {
      const a = points[j],
        dt = x - a.at
      if (dt < 70 || !Number.isFinite(cost[j])) continue
      const skipped = i - j - 1,
        slope = (y - a.pos) / dt,
        intercept = a.pos - slope * a.at
      const sum = (k: number) => sums[k][i] - sums[k][j + 1]
      const error = skipped
        ? Math.max(
            0,
            sum(4) -
              2 * slope * sum(3) -
              2 * intercept * sum(1) +
              slope * slope * sum(2) +
              2 * slope * intercept * sum(0) +
              skipped * intercept * intercept,
          )
        : 0
      const score = cost[j] + error + skipped
      if (score < cost[i]) {
        cost[i] = score
        back[i] = j
      }
      if (j === i - 1 || dt >= 210) break
    }
  }
  const result: Point[] = []
  for (let i = n - 1; i >= 0; i = back[i]) result.push(points[i])
  return result.reverse()
}
export function compile(p: Plan, l: Limits, model: Model, mediaEnd?: number) {
  checkLimits(l)
  validate(p)
  check(!!p.pump === (model === 'pump'), 'Choose a compatible session.')
  check(
    (mediaEnd !== undefined && !p.pump) || duration(p) <= l.minutes * 60000,
    'Over the ' + l.minutes + ' min session limit. Shorten this session or change Settings.',
  )
  if (p.pump) {
    check(p.phases.at(-1)!.shape === 'Break', 'End pressure sessions with a release phase.')
    return {
      exercises: p.phases.map((s) => {
        if (s.shape === 'Break') return { type: 'REST', durationMs: s.secs * 1000 }
        check(
          s.level > 0 && s.level <= l.vacuum,
          l.vacuum === 0
            ? 'Set a vacuum limit in Settings to enable holds.'
            : 'Hold target ' +
                vacuumLabel(s.level) +
                ' exceeds the vacuum limit of ' +
                vacuumLabel(l.vacuum) +
                '. Review the routine before playback.',
        )
        return { type: 'HOLD', durationMs: s.secs * 1000, vacuumKpa: -s.level }
      }),
    }
  }
  const lo = model === 'glide' ? 0 : l.low,
    hi = model === 'glide' ? 100 : l.high
  const rate = ((model === 'glide' ? 600 : 400) * l.speed) / 100
  if (p.points) {
    let prev = 0,
      pos = 0
    const timeline = coverTimeline(p.points, mediaEnd ?? duration(p))
    if (model === 'ultra')
      check(timeline.at(-1)!.at >= 70, 'This motion track is too short for the Ultra.')
    const source = model === 'ultra' ? simplify(timeline) : timeline
    const actions = source.map((pt, i) => {
      const target = Math.round(lo + (pt.pos * (hi - lo)) / 100)
      const step = Math.floor((rate * (pt.at - prev)) / 1000)
      // A stationary source interval must never become a slow catch-up move.
      if (!i || pt.pos !== source[i - 1].pos)
        pos = i ? clamp(target, pos - step, pos + step) : target
      prev = pt.at
      return { at: prev, pos }
    })
    return { actions: filterRates(actions, model) }
  }
  const actions: Point[] = [{ at: 0, pos: lo }]
  let pos = lo,
    t = 0,
    goal = hi
  for (const s of p.phases) {
    const start = t,
      end = t + s.secs * 1000
    while (t < end) {
      const speed = (rate * intensity(s, (t - start) / (end - start))) / 100
      let dt = speed > 0 ? Math.max(70, Math.ceil((Math.abs(goal - pos) * 1000) / speed)) : end - t
      if (end - t - dt < 70) dt = end - t
      const diff = Math.min(Math.abs(goal - pos), Math.floor((speed * dt) / 1000))
      pos += Math.sign(goal - pos) * diff
      t += dt
      actions.push({ at: t, pos })
      if (pos === goal) goal = goal === hi ? lo : hi
      check(actions.length <= 100000, 'Too many motion points. Shorten the session.')
    }
  }
  return { actions: filterRates(actions, model) }
}
// VacuGlide interprets changes as speed. Replace sub-stall changes with
// stationary intervals, preserving each later interval's intended speed.
function filterRates(actions: Point[], model: Model) {
  if (model !== 'glide') return actions
  let pos = 0
  return actions.map((a, i) => {
    if (i === 0) return { at: a.at, pos }
    const last = actions[i - 1]
    const delta = Math.abs(a.pos - last.pos)
    if (delta * 1000 >= 25 * (a.at - last.at)) {
      if (pos + delta <= 100) pos += delta
      else if (pos >= delta) pos -= delta
      else pos = pos >= 50 ? 0 : 100
    }
    return { at: a.at, pos }
  })
}
export function sample(points: Point[], ms: number) {
  let left = 0,
    right = points.length - 1
  while (right - left > 1) {
    const mid = (left + right) >> 1
    if (points[mid].at <= ms) left = mid
    else right = mid
  }
  const a = points[left],
    b = points[right]
  const v = (b.pos - a.pos) / (b.at - a.at)
  return { pos: a.pos + v * clamp(ms - a.at, 0, b.at - a.at), velocity: Math.abs(v) * 1000 }
}
export function generate(
  minutes: number,
  count: number,
  peak: number,
  style: string,
  breaks: boolean,
  r = Math.random,
): Plan {
  int(minutes, 1, 120, 'Minutes')
  int(count, 2, 12, 'Phases')
  int(peak, 5, 100, 'Peak')
  const slots = Array.from(
    { length: count },
    (_, i) => breaks && i > 0 && i < count - 1 && i % 3 === 2,
  )
  const weights = slots.map((b) => (b ? 0.32 : 0.75 + r() * 0.5)),
    sum = weights.reduce((a, b) => a + b)
  let remaining = minutes * 60
  const phases = slots.map((b, i) => {
    const secs =
      i === count - 1 ? remaining : Math.max(1, Math.floor((minutes * 60 * weights[i]) / sum))
    remaining -= secs
    if (b) return phase('Rest', secs, 0, 'Break')
    const shape: Shape =
      i === 0
        ? 'Rise'
        : i === count - 1
          ? 'Fall'
          : style === 'Smooth'
            ? 'Wave'
            : style === 'Intervals'
              ? 'Pulse'
              : shapes[Math.floor(r() * 5)]
    const level = Math.max(1, Math.round(peak * (0.45 + 0.55 * r())))
    return phase(
      i === 0 ? 'Warm up' : i === count - 1 ? 'Cool down' : shape + ' ' + (i + 1),
      secs,
      level,
      shape,
    )
  })
  return {
    id: uid(),
    title: ['Mirage', 'Solstice', 'Nightfall', 'Tidal Shift', 'Lunar Drift', 'Aurora'][
      Math.floor(r() * 6)
    ],
    theme: Math.floor(r() * 6),
    phases,
  }
}
export type MotorDrive = { speed: number; low: number; high: number; seconds: number }
export type Drive = MotorDrive | { targetInHg: number; seconds: number }
export function validateDrive(d: Drive, limits: Limits, model: Model) {
  checkLimits(limits)
  if ('targetInHg' in d) {
    check(model === 'pump', 'Pressure control requires VacuPump.')
    const target = fromInches(d.targetInHg)
    check(
      target > 0 && target <= limits.vacuum,
      'Choose a nonzero target within your vacuum limit.',
    )
  } else {
    check(model === 'ultra' || model === 'glide', 'Choose a compatible manual control.')
    int(d.speed, model === 'glide' ? 5 : 1, limits.speed, 'Manual speed')
    if (model === 'ultra') {
      int(d.low, limits.low, limits.high - 10, 'Travel minimum')
      int(d.high, d.low + 10, limits.high, 'Travel maximum')
    }
  }
  int(d.seconds, 0, Math.min(300, limits.minutes * 60), 'Run timer')
}
