import {
  check,
  phase,
  uid,
  validate,
  type Plan,
  type Phase,
  type Limits,
  type Model,
  type Shape,
} from './engine.ts'
import { fromInches } from './pressure.ts'
import { pulseCount, type Stroke } from './glide.ts'

export type Region = 'vary' | 'low' | 'middle' | 'high' | 'all'
export type Pattern = 'alternating' | 'closed' | Stroke
export type Recipe = {
  minutes: number
  count: number
  peak: number
  style: string
  breaks: boolean
  region: Region
  valve: Pattern
  gap: number
}

export function phaseCount(model: Model, minutes: number) {
  return Math.min(100, Math.max(3, Math.round(minutes * (model === 'glide' ? 2.5 : 1.5))))
}
export function initialRecipe(model: Model, limit: number): Recipe {
  const minutes = Math.min(limit, model === 'glide' ? 4 : 6)
  return {
    minutes,
    count: phaseCount(model, minutes),
    peak: 65,
    style: 'Mixed',
    breaks: true,
    region: 'vary',
    valve: 'alternating',
    gap: 0,
  }
}

export function regionBounds(band: Region, limits: Limits, index: number) {
  const { low, high } = limits
  const region =
    band === 'vary' ? (['middle', 'low', 'all', 'high', 'middle', 'all'] as const)[index % 6] : band
  if (region === 'all') return undefined
  const width = Math.max(10, Math.round((high - low) / 2))
  const start =
    region === 'low' ? low : region === 'high' ? high - width : Math.floor((low + high - width) / 2)
  return { low: start, high: start + width }
}

// A single short opening and an interval are different choices. The alternating
// pattern includes unassisted motor phases, and no valve is scheduled on a rest.
function withValve(s: Phase, index: number, mode: Pattern, gap: number): Phase {
  if (s.shape === 'Break' || !s.level || mode === 'closed') return s
  if (mode === 'alternating' && index % 5 === 2) return s
  const side =
    mode === 'alternating'
      ? (['minus', 'plus', 'minus', 'minus', 'plus'] as const)[index % 5]
      : mode
  const openMs = 300
  const delaySecs = Math.min(s.secs - 1, mode === 'alternating' ? 2 + (index % 3) : 0)
  const closedSecs = mode === 'alternating' ? (s.secs >= 22 && index % 2 === 0 ? 12 : 0) : gap
  return { ...s, valve: { side, openMs, closedSecs, delaySecs } }
}

export function valveSummary(plan: Plan) {
  let minus = 0,
    plus = 0
  for (const s of plan.phases) {
    if (s.valve) {
      const n = pulseCount(s.secs, s.valve)
      if (s.valve.side === 'minus') minus += n
      else plus += n
    }
  }
  if (!minus && !plus) return 'Valves closed'
  return [minus && 'Stroke − × ' + minus, plus && 'Stroke + × ' + plus].filter(Boolean).join(' · ')
}

export function restSlots({ count, breaks }: Recipe, glide: boolean, countdown = false) {
  return Array.from(
    { length: count },
    (_, i) =>
      breaks &&
      i > 0 &&
      i < count - 1 &&
      (countdown ? i % (count === 5 ? 2 : 3) === 1 : i % (glide ? 4 : 5) === (glide ? 2 : 3)),
  )
}
export function motorDraft(
  model: 'ultra' | 'glide',
  limits: Limits,
  recipe: Recipe,
  seed: number,
  reservedSeconds = 0,
  countdown = false,
): Plan {
  const { minutes, count, peak, style, region, valve, gap } = recipe
  check(Number.isInteger(minutes) && minutes >= 1 && minutes <= 120, 'Choose 1–120 minutes.')
  check(
    Number.isInteger(count) && count >= 2 && count <= Math.min(100, minutes * 20),
    'Choose 2–' + Math.min(100, minutes * 20) + ' phases.',
  )
  check(
    Number.isInteger(peak) && peak >= 5 && peak <= 100,
    'Set the peak between 5 and 100% of the speed limit.',
  )
  const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
  const glide = model === 'glide'
  const rest = restSlots(recipe, glide, countdown)
  const weights = rest.map((b) => (b ? 0.38 : 0.9 + random() * 0.2))
  const sum = weights.reduce((a, b) => a + b, 0)
  // Allocate using cumulative boundaries. This avoids accumulated rounding
  // error and leaves at least three seconds for every generated section.
  const free = minutes * 60 - reservedSeconds - count * 3
  check(
    Number.isInteger(reservedSeconds) && reservedSeconds >= 0 && free >= 0,
    'Leave at least 3 seconds for each phase before the finisher.',
  )
  let cursor = 0,
    weight = 0,
    active = 0
  const phases = weights.map((w, i) => {
    weight += w
    const end = 3 * (i + 1) + Math.round((free * weight) / sum)
    const secs = end - cursor
    cursor = end
    if (rest[i]) return phase(glide ? 'Motor rest' : 'Hold position', secs, 0, 'Break')
    const j = active++
    const shape: Shape =
      i === 0
        ? 'Rise'
        : i === count - 1
          ? 'Fall'
          : style === 'Smooth'
            ? 'Wave'
            : style === 'Intervals'
              ? 'Pulse'
              : (['Steady', 'Wave', 'Rise', 'Pulse'] as const)[Math.floor(random() * 4)]
    const level = Math.max(
      1,
      Math.round(peak * (i === 0 ? 0.55 : i === count - 1 ? 0.5 : 0.65 + 0.35 * random())),
    )
    const s = phase('', secs, level, shape)
    if (glide) {
      const adjusted = withValve(s, j, valve, gap)
      adjusted.name = adjusted.valve
        ? (adjusted.valve.side === 'plus' ? 'Plus' : 'Minus') +
          (adjusted.valve.closedSecs ? ' intervals' : ' pulse')
        : i === count - 1
          ? 'Ease down'
          : 'Motor only'
      return adjusted
    }
    const travel = regionBounds(region, limits, j)
    const name = travel
      ? travel.low === limits.low
        ? 'Low'
        : travel.high === limits.high
          ? 'High'
          : 'Middle'
      : 'Full range'
    return { ...s, ...(travel ? { travel } : {}), name: name + ' · ' + shape.toLowerCase() }
  })
  const theme = Math.floor(random() * 6)
  const title = glide
    ? valve === 'closed'
      ? 'Glide · Motor only'
      : valve === 'alternating'
        ? 'Glide · Alternating valves'
        : valve === 'plus'
          ? 'Glide · Plus pulses'
          : 'Glide · Minus pulses'
    : region === 'vary'
      ? 'Ultra · Travel sequence'
      : 'Ultra · ' +
        (region === 'all' ? 'Full' : region[0].toUpperCase() + region.slice(1)) +
        ' range'
  const plan = { id: uid(), title, theme, phases, forModel: model }
  validate(plan)
  return plan
}

export function glideCopy(original: Plan): Plan {
  validate(original)
  check(
    !original.pump &&
      !original.points &&
      !original.phases.some((s) => s.travel || s.valve) &&
      (!original.forModel || original.forModel === 'glide'),
    'Choose a speed-only phase session.',
  )
  // Keep all original boundaries and choose the shortest practical segments
  // without exceeding the editor's project-wide phase limit.
  const pieces = (s: Phase, span: number) =>
    s.shape === 'Break' || s.level === 0 ? 1 : Math.ceil(s.secs / span)
  let span = 30
  while (original.phases.reduce((n, s) => n + pieces(s, span), 0) > 100) span += 5
  let active = 0
  const phases = original.phases.flatMap((s) => {
    if (s.shape === 'Break' || !s.level) return [{ ...s }]
    const count = pieces(s, span)
    return Array.from({ length: count }, (_, i) => {
      const secs = Math.round((s.secs * (i + 1)) / count) - Math.round((s.secs * i) / count)
      const suffix = count > 1 ? ' ' + (i + 1) : ''
      const name = s.name.slice(0, 48 - suffix.length) + suffix
      return withValve({ ...s, secs, name }, active++, 'alternating', 0)
    })
  })
  const result: Plan = {
    ...original,
    id: uid(),
    title: original.title.slice(0, 62) + ' · Glide',
    forModel: 'glide',
    phases,
  }
  validate(result)
  return result
}

export function starterPlans(model: Model, limits: Limits): Plan[] {
  if (model === 'pump') {
    // Examples always use one dial step. The user-defined vacuum limit still
    // applies. No target is inferred from the last session or raised at random.
    return [
      { title: 'Pressure check', holds: [5], release: 10, theme: 3 },
      { title: 'Short intervals', holds: [3, 3, 3], release: 9, theme: 1 },
      { title: 'Even cycles', holds: [5, 5, 5, 5], release: 10, theme: 4 },
      {
        title: 'Timed steps',
        holds: [3, 5, 7, 5, 3],
        release: limits.minutes === 1 ? 11 : 12,
        theme: 0,
      },
    ].map(({ title, holds, release, theme }, i) => ({
      id: 'factory-pump-' + i,
      forModel: 'pump',
      pump: true,
      title,
      theme,
      phases: [
        phase('Rest', 10, 0, 'Break'),
        ...holds
          .slice(0, limits.minutes === 1 ? 3 : holds.length)
          .flatMap((secs, index) => [
            phase('Hold ' + (index + 1), secs, fromInches(0.5), 'Hold'),
            phase('Release ' + (index + 1), release, 0, 'Break'),
          ]),
      ],
    }))
  }
  const make = (
    id: number,
    title: string,
    minutes: number,
    count: number,
    theme: number,
    options: Partial<Recipe>,
  ) => {
    const recipe = {
      ...initialRecipe(model, limits.minutes),
      minutes: Math.min(minutes, limits.minutes),
      count,
      ...options,
    }
    const plan = motorDraft(model, limits, recipe, 4399 + id * 103)
    return { ...plan, id: 'factory-' + model + '-' + id, title, theme }
  }
  return model === 'glide'
    ? [
        make(0, 'Valve exchange', 3, 8, 3, { peak: 60 }),
        make(1, 'Minus intervals', 2, 6, 4, { valve: 'minus', gap: 12, style: 'Smooth', peak: 55 }),
        make(2, 'Plus accents', 2, 6, 1, { valve: 'plus', gap: 0, peak: 50 }),
        make(3, 'Motor only', 3, 8, 0, { valve: 'closed', style: 'Intervals' }),
      ]
    : [
        make(0, 'Travel sequence', 3, 5, 0, { peak: 60 }),
        make(1, 'Middle waves', 4, 7, 1, { region: 'middle', style: 'Smooth' }),
        make(2, 'Lower intervals', 3, 6, 4, { region: 'low', style: 'Intervals' }),
        make(3, 'Full range flow', 5, 8, 3, { region: 'all', style: 'Smooth' }),
      ]
}
