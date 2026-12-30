import { cadenceMs, pulseSide, type ValveProgram } from './strokeBalance.ts'
import { clamp, type Limits, type MotorDrive } from './engine.ts'

// Each beat pairs a share of the selected pace with a duration in seconds.
// "peak" uses Edge control's hold time wherever it falls in the pattern.
type Beat = number | readonly [number, number] | 'peak'
const patterns = [
  { name: 'Gradual build', family: 'build', beats: [0.42, 0.64, 0.82, 'peak'] },
  { name: 'Rolling wave', family: 'wave', beats: [0.6, 0.91, 0.56, 0.84, 'peak'] },
  { name: 'Double peak', family: 'pulse', beats: [0.8, 0.46, 0.94, 0.58, 'peak'] },
  { name: 'Staircase', family: 'build', beats: [0.35, 0.51, 0.67, 0.83, 'peak'] },
  { name: 'Slow drift', family: 'wave', beats: [0.72, 0.6, 0.48, 0.69, 'peak'] },
  { name: 'Quick shift', family: 'pulse', beats: [0.93, 0.38, 0.88, 0.53, 'peak'] },
  {
    name: 'Swell and fade',
    family: 'wave',
    beats: [[0.22, 5], 0.5, 0.77, 'peak', 0.73, 0.45, [0.22, 6]],
  },
  {
    name: 'Descending steps',
    family: 'fall',
    beats: [[0.76, 3], 'peak', 0.81, 0.62, 0.44, [0.26, 5]],
  },
  {
    name: 'Heartbeat',
    family: 'pulse',
    beats: [
      [0.27, 4],
      [0.84, 2],
      [0.4, 2],
      [0.96, 2],
      [0.26, 6],
      [0.85, 2],
      [0.43, 2],
      'peak',
      [0.28, 4],
    ],
  },
  {
    name: 'Fading echoes',
    family: 'fall',
    beats: [[0.59, 3], 'peak', [0.24, 3], [0.81, 3], [0.23, 3], [0.63, 3], [0.22, 3], [0.45, 3]],
  },
  {
    name: 'Pendulum',
    family: 'wave',
    beats: [[0.31, 5], [0.77, 5], [0.32, 5], 'peak', [0.31, 5], [0.78, 5], [0.29, 5]],
  },
  {
    name: 'Surge and settle',
    family: 'fall',
    beats: [[0.32, 5], [0.49, 3], 'peak', [0.34, 3], [0.58, 7], [0.52, 6]],
  },
] as const satisfies readonly { name: string; family: string; beats: readonly Beat[] }[]
type Pattern = (typeof patterns)[number]
export type Opening = Pattern['name'] | 'Random'
export const openers: readonly Opening[] = ['Random', ...patterns.map((p) => p.name)]

function randomStream(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return seed / 4294967296
  }
}

// Shuffle without replacement, preferring a different movement family.
// Derive each set from the run seed so refreshing the graph never rerolls it.
function sequence(opening: Opening, seed: number, cycle: number) {
  const random = randomStream(seed ^ Math.imul(cycle + 1, 0x85ebca6b))
  const pool = [...patterns]
  const order: Pattern[] = []
  if (cycle === 0) {
    const index =
      opening === 'Random' ? seed % patterns.length : patterns.findIndex((p) => p.name === opening)
    order.push(pool.splice(Math.max(0, index), 1)[0])
  }
  while (pool.length) {
    const prev = order.at(-1)
    const contrast = pool.filter((p) => p.family !== prev?.family)
    const available = contrast.length ? contrast : pool
    const choice = available[Math.floor(random() * available.length)]
    order.push(choice)
    pool.splice(pool.indexOf(choice), 1)
  }
  return order
}
function patternFor(opening: Opening, c: Course) {
  const cycle = Math.floor(c.round / patterns.length)
  const slot = c.round % patterns.length
  const order = sequence(opening, c.seed, cycle)
  // Only swap the first two, so the previous set's last item is always stable.
  if (cycle && slot < 2 && order[0] === sequence(opening, c.seed, cycle - 1).at(-1))
    return order[1 - slot]
  return order[slot]
}

export const choices = {
  cadence: ['Off', 'Occasional', 'Regular', 'Frequent'],
  direction: ['Minus only', 'Plus only', 'Both'],
  coordination: ['Follow', 'Inverse', 'Staggered', 'Independent', 'Dynamic'],
  intensity: ['Warm-up', 'Low', 'Medium', 'High'],
  area: ['Dynamic', 'Full', 'Head', 'Base', 'Custom'],
  edge: ['Gentle', 'Moderate', 'Intense'],
  variation: ['Subtle', 'Varied', 'Bold'],
  transition: ['Smooth', 'Mixed', 'Abrupt'],
  recovery: ['Often', 'Regular', 'Occasional'],
} as const

export type PilotSettings = {
  [K in keyof typeof choices]: (typeof choices)[K][number]
} & {
  glideMin: number
  glideMax: number
  width: number
  opening: Opening
  min: number
  max: number
  low: number
  high: number
  minutes: number
}
export type PilotProfile = { name: string; settings: PilotSettings }
export type PilotLibrary = {
  current: PilotSettings
  profiles: PilotProfile[]
  hidePreview?: boolean
}

const full: Pick<Limits, 'speed' | 'low' | 'high' | 'minutes'> = {
  speed: 100,
  low: 0,
  high: 100,
  minutes: 120,
}
export function fitPilot(
  input: Partial<PilotSettings> | undefined,
  limits = full,
  glideCap = 100,
): PilotSettings {
  const v = input ?? {}
  function option<K extends keyof typeof choices>(
    key: K,
    fallback: PilotSettings[K],
  ): PilotSettings[K] {
    const value = v[key]
    return typeof value === 'string' && (choices[key] as readonly string[]).includes(value)
      ? (value as PilotSettings[K])
      : fallback
  }
  const num = (x: number | undefined, fallback: number, lo: number, hi: number) =>
    clamp(Number.isInteger(x) ? x! : fallback, lo, hi)
  const max = num(v.max, limits.speed, 1, limits.speed)
  const low = num(v.low, limits.low, limits.low, limits.high - 10)
  return {
    cadence: option('cadence', 'Off'),
    direction: option('direction', 'Minus only'),
    coordination: option('coordination', 'Follow'),
    width: num(v.width, 300, 100, 1000),
    glideMax: num(v.glideMax, glideCap, 1, glideCap),
    glideMin: num(v.glideMin, 10, 1, num(v.glideMax, glideCap, 1, glideCap)),
    opening: v.opening && openers.includes(v.opening) ? v.opening : 'Gradual build',
    intensity: option('intensity', 'Medium'),
    area: option('area', 'Dynamic'),
    edge: option('edge', 'Moderate'),
    variation: option('variation', 'Varied'),
    transition: option('transition', 'Smooth'),
    recovery: option('recovery', 'Regular'),
    min: num(v.min, Math.min(10, max), 1, max),
    max,
    low,
    high: num(v.high, limits.high, low + 10, limits.high),
    minutes: num(v.minutes, 0, 0, limits.minutes),
  }
}

// Persist only user preferences. No run, cursor or override can survive a restart.
export function pilotLibrary(value?: PilotLibrary): PilotLibrary | undefined {
  if (!value?.current) return
  const profiles: PilotProfile[] = []
  if (Array.isArray(value.profiles))
    for (const item of value.profiles) {
      if (typeof item?.name !== 'string' || !item.settings) continue
      const name = item.name.trim().slice(0, 40)
      if (!name || profiles.some((p) => p.name.toLowerCase() === name.toLowerCase())) continue
      profiles.push({ name, settings: fitPilot(item.settings) })
      if (profiles.length === 40) break
    }
  return { current: fitPilot(value.current), profiles, hidePreview: value.hidePreview === true }
}
export type Course = {
  seed: number
  round: number
  since: number
  pulseOrigin?: number
  overrideAt?: number
}
export type Target = Pick<MotorDrive, 'speed' | 'low' | 'high'> & { glideSpeed?: number }
export type PilotStep = Target & { name: string; ms: number }
export type Flight = Course & { seconds: number; applied: Target }
export function newCourse(seed: number): Course {
  return { seed, round: 0, since: 0 }
}
export function advance<T extends Course>(course: T, at: number): T {
  return { ...course, round: course.round + 1, since: at, overrideAt: undefined }
}
export function leaveOverride<T extends Course>(course: T, at: number): T {
  if (course.overrideAt === undefined) return course
  return {
    ...course,
    since: course.since + Math.max(0, at - course.overrideAt),
    overrideAt: undefined,
  }
}
export function sameTarget(a: Target, b: Target) {
  return (
    a.glideSpeed === b.glideSpeed && a.speed === b.speed && a.low === b.low && a.high === b.high
  )
}
export function pilotCommand(target: Target, seconds: number): MotorDrive {
  return { autopilot: true, seconds, speed: target.speed, low: target.low, high: target.high }
}
export const every = { Often: 1, Regular: 2, Occasional: 3 }
const edgeTimes = { Gentle: [5, 15], Moderate: [9, 10], Intense: [14, 6] }
const levels = { 'Warm-up': 0.27, Low: 0.48, Medium: 0.73, High: 1 }
export function region(area: PilotSettings['area'], p: PilotSettings, l: Limits) {
  const { low, high } = l
  const half = Math.max(10, Math.round((high - low) / 2))
  switch (area) {
    case 'Head':
      return { low: high - half, high }
    case 'Base':
      return { low, high: low + half }
    case 'Custom':
      return { low: p.low, high: p.high }
    default:
      return { low, high }
  }
}

// Each round is deterministic so the preview, simulation and live commands agree.
// Smooth changes use a few spaced, intermediate targets, never one request per stroke.
export function pattern(
  p: PilotSettings,
  limits: Limits,
  c: Course,
  bridge = true,
): { name: string; steps: PilotStep[]; ms: number } {
  const random = randomStream(c.seed ^ Math.imul(c.round + 1, 0x9e3779b9))
  const v = { Subtle: 0.09, Varied: 0.24, Bold: 0.43 }[p.variation]
  const shape = patternFor(p.opening, c)
  const smooth = p.transition === 'Smooth' || (p.transition === 'Mixed' && random() < 0.5)
  const [peak, rest] = edgeTimes[p.edge]
  const recover = (c.round + 1) % every[p.recovery] === 0
  const top = (p.max - p.min) * levels[p.intensity]
  const tempo = 1 + v * (random() - 0.5)
  const steps: PilotStep[] = []
  const areas = ['Full', 'Head', 'Base'] as const
  const first = Math.floor(random() * areas.length)
  const direction = random() < 0.5 ? 1 : 2
  let last: Target | undefined =
    bridge && smooth && c.round > 0
      ? pattern(p, limits, { ...c, round: c.round - 1 }, false).steps.at(-1)
      : undefined
  function add(name: string, amount: number, seconds: number, i: number) {
    const area =
      p.area === 'Dynamic'
        ? areas[
            (first + direction * Math.floor(i / (v < 0.1 ? 3 : v < 0.3 ? 2 : 1))) % areas.length
          ]
        : p.area
    const target = {
      ...region(area, p, limits),
      speed: p.min + Math.round(top * clamp(amount, 0, 1)),
    }
    if (smooth && last && !sameTarget(target, last)) {
      const low = Math.round((last.low + target.low) / 2)
      steps.push({
        name: 'Transition',
        ms: 2000,
        low,
        high: Math.max(low + 10, Math.round((last.high + target.high) / 2)),
        speed: Math.round((last.speed + target.speed) / 2),
      })
    }
    steps.push({ ...target, name, ms: Math.max(2, Math.round(seconds * tempo)) * 1000 })
    last = target
  }
  const beats: readonly Beat[] = shape.beats
  beats.forEach((beat, i) => {
    if (beat === 'peak') return add('Plateau', 1, peak, i)
    const [level, hold] = typeof beat === 'number' ? [beat, 4] : beat
    // Vary the duration of individual beats as well as their speed, preserving
    // the contrast between short pulses and long holds.
    const amount = level + (random() - 0.5) * v * 0.65
    const seconds = hold * (1 + (random() - 0.5) * v)
    add('Movement', amount, seconds, i)
  })
  if (recover) add('Recovery', 0, rest, beats.length)
  return { name: shape.name, steps, ms: steps.reduce((n, s) => n + s.ms, 0) }
}
export function pilotView(p: PilotSettings, limits: Limits, c: Course, at: number) {
  const block = pattern(p, limits, c)
  const elapsed = Math.max(0, (c.overrideAt ?? at) - c.since)
  let pos = 0
  let i = 0
  while (i + 1 < block.steps.length && pos + block.steps[i].ms <= elapsed) {
    pos += block.steps[i++].ms
  }
  const step = block.steps[i]
  const upcoming = block.steps[i + 1] ? null : pattern(p, limits, advance(c, at))
  const next = upcoming?.steps[0] ?? block.steps[i + 1]
  const nextName = upcoming?.name ?? next.name
  const override = c.overrideAt !== undefined
  const target = override
    ? { ...region(p.area === 'Custom' ? 'Custom' : 'Full', p, limits), speed: p.max }
    : step
  return {
    block,
    elapsed,
    index: i,
    step,
    next,
    nextName,
    target,
    override,
    remaining: Math.max(0, pos + step.ms - elapsed),
    done: !override && elapsed >= block.ms,
  }
}

export type PilotMode = 'ultra' | 'glide' | 'paired'
export function pilotProgram(p: PilotSettings): ValveProgram {
  return { cadence: p.cadence, direction: p.direction, width: p.width }
}
export function withGlide(
  view: ReturnType<typeof pilotView>,
  mode: PilotMode,
  p: PilotSettings,
  c: Course,
  _at: number,
  end: number,
) {
  const coordination =
    p.coordination === 'Dynamic'
      ? choices.coordination[((c.seed >>> 0) + c.round) % 4]
      : p.coordination
  const block = view.block
  const interval = cadenceMs[p.cadence]
  const cues: { at: number; side: 'minus' | 'plus' }[] = []
  if (mode !== 'ultra' && interval && !view.override) {
    const origin = c.pulseOrigin ?? 0
    for (
      let n = Math.max(1, Math.floor((c.since - origin) / interval) + 1);
      origin + n * interval + p.width <= Math.min(c.since + block.ms, end || Infinity);
      n++
    )
      cues.push({ at: origin + n * interval - c.since, side: pulseSide(p, n) })
  }
  if (mode === 'paired') {
    const rng = randomStream(c.seed ^ Math.imul(c.round + 1, 0x27d4eb2d))
    const span = Math.max(1, p.max - p.min)
    let last = 0.25
    for (const step of block.steps) {
      const pace = (step.speed - p.min) / span
      const factor =
        coordination === 'Inverse'
          ? 1 - pace
          : coordination === 'Independent'
            ? rng()
            : coordination === 'Staggered'
              ? last
              : pace
      last = pace
      step.glideSpeed =
        step.name === 'Recovery'
          ? p.glideMin
          : Math.round(p.glideMin + (p.glideMax - p.glideMin) * factor)
    }
  }
  const target: Target =
    mode === 'paired' && view.override ? { ...view.target, glideSpeed: p.glideMax } : view.target
  return { ...view, target, coordination, cues }
}
