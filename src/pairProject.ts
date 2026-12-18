import {
  check,
  clamp,
  compile,
  defaults,
  intensity,
  sample,
  uid,
  validate,
  type Phase,
  type Plan,
  type Point,
  type Shape,
} from './engine.ts'
import {
  strokeBudget,
  strokeName,
  pulseStart,
  pulseCount,
  type Stroke,
  type ValveTiming,
  type GlideRules,
  type ValveWindow,
} from './glide.ts'
import { initialRecipe } from './recipes.ts'
import { parseUltraPrompt, ultraPromptDraft } from './ultraPrompt.ts'
import { parseGlidePrompt, glidePromptDraft } from './glidePrompt.ts'
import { peakSpeed } from './profiles.ts'
import { type PairLimits } from './paired.ts'

// A paired document has no single-device "phases" or "actions" array.
// Times are integers in ms on one shared clock. Only source settings are saved.
export type Direction = Stroke | 'off'
export const travelGapMs = 200
export const travelOpenMs = 800
export type PairStep = {
  name: string
  secs: number
  low: number
  high: number
  speed: number
  shape: Shape
  glide: number
  glideShape: Shape
  top: Direction
  bottom: Direction
  every: number
  openMs: number
  base?: boolean
  follow?: boolean
  valve?: ValveTiming
  dip?: number
  recovery?: number
  glideDip?: number
  glideRecovery?: number
}
export type PairProject = {
  kind: 'pulsedeck-pair'
  version: 1
  id: string
  title: string
  steps: PairStep[]
  floor?: number
  glideFloor?: number
  caps?: GlideRules
}
export type PairPulse = ValveWindow & { index: number; origin: string }
export type Span = {
  start: number
  end: number
  index: number
  step: PairStep
  events: PairPulse[]
}
export type Schedule = {
  omitted: number
  duration: number
  spans: Span[]
  motion: Point[]
  glide: Phase[]
  events: PairPulse[]
  issues: string[]
  glideFloor: number
}

export function pairPromptsFor({ ultra, glide }: PairLimits) {
  const low = Math.max(ultra.low, ultra.high - 20)
  // 4 travel units/s per speed point. Leave at least 500 ms per leg
  // for a 300 ms opening and a closed interval before the opposite cue.
  const speed = Math.min(ultra.speed, Math.floor((ultra.high - low) / 2))
  const minutes = Math.min(2, ultra.minutes, glide.minutes)
  return [
    [
      'Wide travel',
      '2 min, Ultra speed 15%, travel 20–80%, Glide speed 15%, more suction on the way up, less suction on the way down',
    ],
    [
      'Top and bottom',
      `${minutes} min, Ultra speed ${speed}%, travel ${low}–${ultra.high}%, Glide speed ${Math.min(15, glide.speed)}%, increase suction at the top, decrease suction at the bottom`,
    ],
    [
      'Every third stroke',
      '5 minutes, gradually increase speed from 15% to 35%, alternate between full travel and upper range, Glide speed 20%, increase suction every third stroke, decrease suction during recovery',
    ],
    [
      'Timed groups',
      '3 min, Ultra 12–30% speed, smooth, full travel; Glide: speed 18%, alternate stroke minus x3 and stroke plus x2',
    ],
    [
      'Motor only',
      '3 min, 6 phases, heartbeat, alternate low and high; Glide: 10–25% speed, smooth, motor only',
    ],
  ] as const
}

export const pairPrompts = pairPromptsFor({ ultra: defaults, glide: defaults })

export function blankStep(l: PairLimits): PairStep {
  return {
    name: 'Full travel',
    secs: 30,
    low: l.ultra.low,
    high: l.ultra.high,
    speed: Math.min(20, l.ultra.speed),
    shape: 'Steady',
    glide: Math.min(15, l.glide.speed),
    glideShape: 'Steady',
    top: 'off',
    bottom: 'off',
    every: 1,
    openMs: 300,
  }
}
function project(title: string, steps: PairStep[]): PairProject {
  return { kind: 'pulsedeck-pair', version: 1, id: uid(), title, steps }
}
export function pairStarters(l: PairLimits) {
  const base = blankStep(l)
  return [
    project('Wide travel', [
      { ...base, name: 'Settle in', shape: 'Rise' },
      { ...base, name: 'Endpoint exchange', top: 'minus', bottom: 'plus', every: 3 },
      { ...base, name: 'Ease out', shape: 'Fall' },
    ]),
    project(
      'Timed exchange',
      (['minus', 'plus'] as const).map((side, i) => ({
        ...base,
        name: strokeName(side) + ' group',
        shape: i ? 'Wave' : 'Steady',
        valve: { side, delaySecs: 2, openMs: 300, closedSecs: 3, maxPulses: 3 },
      })),
    ),
    project('Two motor waves', [
      { ...base, shape: 'Wave', glideShape: 'Rise' },
      { ...base, shape: 'Drift', glideShape: 'Wave', name: 'Slow drift' },
    ]),
  ]
}
const isDir = (s: unknown) => s === 'off' || s === 'minus' || s === 'plus'
const validInt = (n: number, min: number, max: number) =>
  Number.isInteger(n) && n >= min && n <= max
const keys = (o: object, allowed: string) =>
  Object.keys(o).every((k) => allowed.split(' ').includes(k))
export function validateProject(p: PairProject) {
  check(
    p?.kind === 'pulsedeck-pair' &&
      p.version === 1 &&
      keys(p, 'kind version id title steps floor glideFloor caps'),
    'Choose a version 1 paired PulseDeck project.',
  )
  check(
    typeof p.id === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(p.id),
    'Invalid paired project ID.',
  )
  check(
    typeof p.title === 'string' && p.title.trim() && p.title.length <= 70,
    'Name your paired session.',
  )
  check(
    Array.isArray(p.steps) && p.steps.length >= 1 && p.steps.length <= 100,
    'Use 1–100 paired phases.',
  )
  for (const floor of [p.floor, p.glideFloor])
    check(floor === undefined || validInt(floor, 1, 100), 'Invalid minimum speed.')
  if (p.caps !== undefined)
    check(
      p.caps &&
        typeof p.caps === 'object' &&
        !Array.isArray(p.caps) &&
        keys(p.caps, 'minusTotal plusTotal minusRun plusRun') &&
        Object.values(p.caps).every((n) => validInt(n, 0, 10000)),
      'Invalid valve limits.',
    )
  const ultra: Phase[] = [],
    glide: Phase[] = []
  for (const [index, s] of p.steps.entries()) {
    const at = 'Phase ' + (index + 1) + ' · '
    check(
      s &&
        keys(
          s,
          'name secs speed shape low high glide glideShape top bottom every openMs base follow valve dip recovery glideDip glideRecovery',
        ),
      at + 'Unknown phase setting.',
    )
    check(
      validInt(s.low, 0, 90) && validInt(s.high, s.low + 10, 100),
      at + 'Travel must span at least 10 points.',
    )
    check(
      isDir(s.top) &&
        isDir(s.bottom) &&
        validInt(s.every, 1, 1000) &&
        validInt(s.openMs, 1, 1000) &&
        (s.base === undefined || typeof s.base === 'boolean') &&
        (s.follow === undefined || typeof s.follow === 'boolean') &&
        (!s.follow || (!s.base && !s.valve && (s.top !== 'off' || s.bottom !== 'off'))),
      at + 'Check endpoint directions, interval and opening time.',
    )
    const moving = s.shape !== 'Break'
    check(
      !moving || (s.speed > 0 && s.speed >= (p.floor ?? 0)),
      at + 'Check the Ultra minimum speed.',
    )
    check(
      s.glideShape === 'Break' || (s.glide > 0 && s.glide >= (p.glideFloor ?? 0)),
      at + 'Check the Glide minimum speed.',
    )
    check(
      [s.speed, s.glide].every((v) => Number.isFinite(v) && v >= 0 && v <= 100),
      at + 'Choose speeds up to 100%.',
    )
    check(
      (s.top === 'off' && s.bottom === 'off') || (moving && !s.valve && s.glideShape !== 'Break'),
      at + 'Endpoint cues require both motors and no timed group.',
    )
    if (s.valve !== undefined)
      check(
        s.valve &&
          keys(s.valve, 'side openMs delaySecs closedSecs maxPulses') &&
          s.valve.openMs <= 1000 &&
          s.glideShape !== 'Break',
        at + 'Check the timed group and Glide motor.',
      )
    ultra.push({
      name: s.name,
      secs: s.secs,
      level: moving ? s.speed : 0,
      shape: s.shape,
      fixedSpeed: true,
      travel: moving ? { low: s.low, high: s.high } : undefined,
      dip: s.dip,
      recovery: s.recovery,
    })
    glide.push({
      name: s.name,
      secs: s.secs,
      level: s.glideShape === 'Break' ? 0 : s.glide,
      shape: s.glideShape,
      fixedSpeed: true,
      valve: s.valve,
      dip: s.glideDip,
      recovery: s.glideRecovery,
    })
  }
  const make = (phases: Phase[], forModel: 'ultra' | 'glide'): Plan => ({
    id: p.id,
    title: p.title,
    theme: 0,
    phases,
    forModel,
  })
  const up = make(ultra, 'ultra')
  if (p.floor) up.ultraRules = { minSpeed: p.floor, maxSpeed: 100, fitFloor: true }
  validate(up)
  validate(make(glide, 'glide'))
  return { up, glide }
}
export function readPairProject(raw: string) {
  check(raw.length <= 400000, 'Choose a smaller paired project.')
  const p: PairProject = JSON.parse(raw.replace(/^\uFEFF/, ''))
  validateProject(p)
  return { ...p, id: uid() }
}
export function planPair(p: PairProject, l: PairLimits): Schedule {
  const { up, glide } = validateProject(p)
  // Analyse the requested shape even outside saved limits so the editor can
  // explain conflicts without silently clipping the prompt or moving a device.
  const motion = compile(
    up,
    {
      ...defaults,
      speed: 100,
      low: up.phases[0].shape === 'Break' ? l.ultra.low : 0,
      high: 100,
      minutes: 120,
    },
    'ultra',
  ).actions!
  const spans: Span[] = [],
    events: PairPulse[] = [],
    issues: string[] = []
  let omitted = 0,
    start = 0,
    cursor = 1,
    previous: PairPulse | undefined
  const budget = strokeBudget(p.caps ?? {})
  for (const [index, step] of p.steps.entries()) {
    const end = start + step.secs * 1000
    const span: Span = { start, end, index, step, events: [] }
    const warn = (why: string) => {
      const message = 'Phase ' + (index + 1) + ' · ' + why
      if (!issues.includes(message)) issues.push(message)
    }
    if (
      step.shape !== 'Break' &&
      (step.speed > l.ultra.speed || step.low < l.ultra.low || step.high > l.ultra.high)
    )
      warn(
        'Outside Ultra limits of ' +
          l.ultra.speed +
          '% speed and ' +
          l.ultra.low +
          '–' +
          l.ultra.high +
          '% travel.',
      )
    if (step.glideShape !== 'Break' && (step.glide > l.glide.speed || step.glide < 5))
      warn('Glide speed must fit 5–' + l.glide.speed + '%.')
    if (step.base && step.bottom !== 'off' && step.low !== 0)
      warn('Travel never reaches the absolute base (0%). Choose Bottom or change travel.')
    let conflict = false
    function add(at: number, side: Stroke, width: number, origin: string) {
      if (at + width > end) {
        omitted++
        return
      }
      if (previous && previous.end >= at && !conflict) {
        warn(
          'A ' +
            (previous.end - previous.start) +
            ' ms pulse leaves no closure gap before the next cue at ' +
            (at - previous.start) +
            ' ms. Try fewer cues or slower movement.',
        )
        conflict = true
      }
      if (!budget.reserve(side)) warn(strokeName(side) + ' exceeds its count limit.')
      else budget.confirm(side)
      const pulse = { index, start: at, end: at + width, side, origin }
      events.push(pulse)
      span.events.push(pulse)
      previous = pulse
    }
    const v = step.valve
    if (v) {
      const n = pulseCount(step.secs, v)
      if (v.maxPulses && v.maxPulses > n)
        warn(
          'Only ' + n + ' of ' + v.maxPulses + ' pulses fit. Extend the phase or adjust the group.',
        )
      for (let i = 0; i < n; i++) add(start + pulseStart(v, i), v.side, v.openMs, 'Timed group')
    }
    let tops = 0,
      bottoms = 0
    while (cursor < motion.length && motion[cursor].at <= end) {
      const point = motion[cursor],
        before = motion[cursor - 1]
      cursor++
      if (v || point.pos === before.pos) continue
      if (step.follow) {
        // Direction is determined by the compiled motion, including at phase boundaries.
        const up = point.pos > before.pos
        const side = up ? step.top : step.bottom
        if (side === 'off' || (up ? ++tops : ++bottoms) % step.every !== 0) continue
        const available = point.at - before.at - travelGapMs
        if (available <= 0) {
          // A phase can split one movement into a partial departure and arrival.
          if (
            (point.at === end && point.pos !== (up ? step.high : step.low)) ||
            (before.at === start && before.pos !== (up ? step.low : step.high))
          )
            omitted++
          else warn('Travel is too fast for a closed gap. Slow down or widen the range.')
          continue
        }
        if (previous && before.at - previous.end < travelGapMs)
          warn(
            'Allow ' +
              travelGapMs +
              ' ms after the previous valve opening before following travel.',
          )
        add(before.at, side, Math.min(step.openMs, available), up ? 'Moving up' : 'Moving down')
        continue
      }
      if (point.at >= end) continue
      if (step.top !== 'off' && point.pos === step.high && ++tops % step.every === 0)
        add(point.at, step.top, step.openMs, 'Top')
      if (
        step.bottom !== 'off' &&
        (!step.base || step.low === 0) &&
        point.pos === step.low &&
        ++bottoms % step.every === 0
      )
        add(point.at, step.bottom, step.openMs, step.base ? 'Base' : 'Bottom')
    }
    if (step.top !== 'off' && tops < step.every)
      warn(
        step.follow
          ? 'Too few upward movements for this interval.'
          : 'Too few top arrivals for this interval.',
      )
    if (step.bottom !== 'off' && bottoms < step.every && (!step.base || step.low === 0))
      warn(
        step.follow
          ? 'Too few downward movements for this interval.'
          : 'Too few bottom arrivals for this interval.',
      )
    if (
      !span.events.length &&
      (step.top !== 'off' || step.bottom !== 'off') &&
      !issues.some((v) => v.startsWith('Phase ' + (index + 1) + ' · '))
    )
      warn('No complete opening fits in this phase.')
    spans.push(span)
    start = end
  }
  const minutes = Math.min(l.ultra.minutes, l.glide.minutes)
  if (start > minutes * 60000)
    issues.unshift('Exceeds the shared ' + minutes + ' min session limit.')
  return {
    omitted,
    duration: start,
    spans,
    motion,
    glide,
    events,
    issues,
    glideFloor: p.glideFloor ?? 0,
  }
}
export function pairFrame(t: Schedule, ms: number) {
  const at = clamp(ms, 0, t.duration)
  const span = t.spans.find((s) => at < s.end) ?? t.spans.at(-1)!
  const { pos, velocity } = sample(t.motion, at)
  const f = (at - span.start) / (span.end - span.start)
  let left = 0,
    right = span.events.length
  while (left < right) {
    const m = (left + right) >>> 1
    if (span.events[m].start <= at) left = m + 1
    else right = m
  }
  const pulse = span.events[left - 1]
  const event = pulse && pulse.end > at ? pulse : undefined
  return {
    at,
    span,
    pos,
    ultra: at < t.duration ? velocity / 4 : 0,
    glide: at < t.duration ? intensity(t.glide[span.index], f, t.glideFloor) : 0,
    event,
  }
}

const ordinals: Record<string, number> = {
  first: 1,
  second: 2,
  other: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
}
export function generatePair(input: string, l: PairLimits, seed = 23) {
  check(
    input.trim() && input.length <= 1000,
    'Describe the paired session in up to 1,000 characters.',
  )
  let text = input.trim().toLowerCase().replace(/[–—−]/g, '-').replace(/\s+/g, ' ')
  let top: Direction = 'off',
    bottom: Direction = 'off',
    recovery: Direction = 'off',
    every = 1,
    openMs = 300,
    base = false
  let hasInterval = false,
    follow = false
  const action =
    '(?:(?:increase|more|raise|stronger|decrease|reduce|less|lower|weaker) (?:suction|vacuum)|stroke ?(?:minus|plus|[+\\-]))'
  const edge = '(?:top|bottom|base|upper end|lower end|peak)'
  const interval =
    'every (?:first|second|other|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|\\d+(?:st|nd|rd|th)?) (?:strokes?|cycles?|passes?)'
  function setIntervalPhrase(label: string) {
    const w = label.split(' ')[1],
      n = ordinals[w] ?? parseInt(w, 10)
    check(
      validInt(n, 1, 1000) && (!hasInterval || every === n),
      'Use one endpoint interval from 1 to 1000 strokes.',
    )
    every = n
    hasInterval = true
  }
  function cue(a: string, where: string, frequency?: string) {
    const direction = where === 'up' || where === 'down'
    check(
      (top === 'off' && bottom === 'off' && recovery === 'off') || follow === direction,
      'Use either travel directions or endpoint taps in one prompt. Edit phases separately in Studio.',
    )
    follow = direction
    const side = /increase|more|raise|stronger|minus|-$/.test(a) ? 'minus' : 'plus'
    if (frequency) setIntervalPhrase(frequency)
    if (/recovery|recoveries/.test(where)) {
      check(recovery === 'off', 'Choose one recovery action.')
      recovery = side
    } else if (/bottom|base|lower|down/.test(where)) {
      check(bottom === 'off', 'Choose one lower endpoint action.')
      bottom = side
      base = where === 'base'
    } else {
      check(top === 'off', 'Choose one top action.')
      top = side
    }
    return ' '
  }
  const travel =
    '(?:(?:on |during )?(?:the )?way (up|down)|(?:while |when )?(?:moving|going|travelling|traveling) (up|down)|(?:on |during )?(?:the )?(up|down)stroke)\\b'
  text = text
    .replace(new RegExp('\\b(?:hold )?(' + action + ') ' + travel, 'g'), (_, a, w, m, s) =>
      cue(a, w || m || s),
    )
    .replace(new RegExp('\\b' + travel + '[ ,]+(?:hold )?(' + action + ')', 'g'), (_, w, m, s, a) =>
      cue(a, w || m || s),
    )
  const when = '(?:when (?:it is |it.s |the ultra is )?)?at (?:the )?'
  text = text
    .replace(
      new RegExp(
        '\\b(' + action + ') ' + when + '(' + edge + ')\\b(?: (?:on )?(' + interval + '))?',
        'g',
      ),
      (_, a, w, f) => cue(a, w, f),
    )
    .replace(
      new RegExp(
        '\\b' + when + '(' + edge + ')[ ,]+(' + action + ')(?: (?:on )?(' + interval + '))?',
        'g',
      ),
      (_, w, a, f) => cue(a, w, f),
    )
    .replace(
      new RegExp(
        '\\b(' + action + ') (?:on )?(' + interval + ')(?: ' + when + '(' + edge + '))?',
        'g',
      ),
      (_, a, f, w) => cue(a, w ?? 'top', f),
    )
    .replace(new RegExp('\\b(' + interval + ')[ ,]+(' + action + ')', 'g'), (_, f, a) =>
      cue(a, 'top', f),
    )
    .replace(
      new RegExp(
        '\\b(' + action + ') (?:during|on|in) (?:each |the )?(recovery|recoveries)\\b',
        'g',
      ),
      (_, a, w) => cue(a, w),
    )
    .replace(
      new RegExp(
        '\\b(?:during|on|in) (?:each |the )?(recovery|recoveries)[ ,]+(' + action + ')',
        'g',
      ),
      (_, w, a) => cue(a, w),
    )
  const coordinated = top !== 'off' || bottom !== 'off' || recovery !== 'off'
  if (coordinated) {
    if (follow) openMs = travelOpenMs
    let width = false
    text = text.replace(/\b(?:open(?: for)? |for )?(\d+)\s*(?:ms|milliseconds?)\b/g, (_, n) => {
      check(!width && validInt(+n, 1, 1000), 'Use one pulse width of 1–1000 ms.')
      openMs = +n
      width = true
      return ' '
    })
  }
  const caps: GlideRules = {}
  if (coordinated)
    text = text.replace(
      /\b(?:no more than|up to|at most|max(?:imum)?)\s+(\d+)\s+(?:stroke\s*)?(minus|plus|[+\-])(?:\s+pulses?)?(?:\s+(in a row|consecutive|total))?/g,
      (_, n, side, scope) => {
        const key = ((side === 'minus' || side === '-' ? 'minus' : 'plus') +
          (scope === 'total' ? 'Total' : 'Run')) as keyof GlideRules
        check(
          caps[key] === undefined && validInt(+n, 0, 10000),
          'Choose one valve limit per direction.',
        )
        caps[key] = +n
        return ' '
      },
    )
  let glideText = ''
  text = text.replace(
    /\b(?:vacuglide(?: 2)?|glide)(?: motor)? (?:at )?(?:max(?:imum)? speed|speed max(?:imum)?|full speed)\b/g,
    () => {
      check(!glideText, 'Specify the Glide speed once.')
      glideText = 'max speed'
      return ' '
    },
  )
  text = text.replace(
    /\b(?:vacuglide(?: 2)?|glide)(?: motor)?(?: speed)?(?: at| to)?\s+(\d+)\s*%(?!\s*(?:-|to)\s*\d)/g,
    (_, n) => {
      check(!glideText, 'Specify the Glide speed once.')
      glideText = 'speed ' + n + '%'
      return ' '
    },
  )
  const separate = text.split(/\b(?:vacuglide(?: 2)?|glide)\s*:\s*/)
  check(separate.length <= 2, 'Use one Glide section.')
  if (separate.length === 2) {
    check(!glideText, 'Specify the Glide speed once.')
    glideText = separate[1].trim()
    text = separate[0]
    check(glideText, 'Add a speed or valve setting after Glide.')
  }
  const motor = text
    .replace(
      /\b(?:autoblow(?: ai)? )?ultra(?: motor)?(?: speed)? from (\d+)% to (\d+)%/g,
      'speed $1-$2%',
    )
    .replace(/\bultra(?: at)?\s+(\d+)\s*%(?!\s*(?:speed|-|to))/g, 'speed $1%')
    .replace(
      /\b(?:autoblow(?: ai)? )?ultra\b\s*:?\s*(?:at )?(?=(?:\d+\s*%(?!\s*(?:-|to|\s+speed))|\b))/g,
      '',
    )
    .replace(/\b(?:top end|upper band|upper end)(?: of the range)?\b/g, 'travel 80-100%')
    .replace(/\b(?:bottom end|lower band|low end)(?: of the range)?\b/g, 'travel 0-20%')
    .replace(/\balternate between\b/g, 'alternate')
    .replace(/\b(?:at|using) the\b/g, ' ')
    .replace(/\b(?:and|then)\s*[,;.]?\s*$/, '')
    .replace(/^[,;\s]+|[,;\s]+$/g, '')
    .trim()
  const range = { ...l.ultra }
  // Keep explicit out-of-limit travel visible for correction in Studio.
  if (
    /\b(?:travel|range|position)\s*(?:from |between )?\d+|\d+%?\s+(?:travel|position range)/.test(
      motor,
    )
  ) {
    range.low = 0
    range.high = 100
  }
  const recipe = {
    ...initialRecipe('ultra', 3),
    minutes: 2,
    count: 4,
    breaks: false,
    region: 'all' as const,
    style: 'Smooth',
  }
  const spec = parseUltraPrompt(
    motor || 'speed ' + Math.min(20, l.ultra.speed) + '%',
    recipe,
    range,
  )
  const draft = ultraPromptDraft(spec, l.ultra, seed)
  const defaultGlide = Math.max(5, Math.min(15, l.glide.speed))
  const separateMotor = glideText || 'speed ' + defaultGlide + '%'
  check(
    !/\d+\s*(?:min(?:ute)?s?|phases?|blocks?)\b/.test(separateMotor),
    'Specify duration and phase count once in the Ultra section.',
  )
  const gs = parseGlidePrompt(
    separateMotor,
    {
      ...recipe,
      minutes: spec.recipe.minutes,
      count: Math.max(2, draft.phases.filter((s) => s.shape !== 'Break').length),
      valve: 'closed',
    },
    l.glide.speed,
  )
  check(
    !gs.recipe.breaks && !gs.effects.finish,
    'Set breaks and the ending in the Ultra section so both devices share their timing.',
  )
  check(
    !coordinated ||
      (!gs.custom && !/\b(?:motor only|no valves|valves closed|no strokes)\b/.test(glideText)),
    'Choose endpoint cues or Glide valve groups, or edit individual phases in Studio.',
  )
  const gd = glidePromptDraft({ ...gs, explicitPhases: true }, l.glide, seed)
  const steps: PairStep[] = []
  let moving = 0,
    next = 0,
    start = 0
  for (const phase of draft.phases) {
    const stopped = phase.shape === 'Break'
    const g = stopped ? undefined : gd.phases[moving++]
    check(stopped || !!g, 'Both motors need the same phase count.')
    const s: PairStep = {
      ...blankStep(l),
      name: phase.name,
      secs: phase.secs,
      speed: peakSpeed(phase, l.ultra.speed),
      shape: phase.shape,
      ...phase.travel,
      glide: g ? peakSpeed(g, l.glide.speed) : 0,
      glideShape: g?.shape ?? 'Break',
      top: stopped ? 'off' : top,
      bottom: stopped ? 'off' : bottom,
      base,
      ...(follow && !stopped ? { follow: true } : {}),
      every,
      openMs,
      dip: phase.dip,
      recovery: phase.recovery,
      glideDip: g?.dip,
      glideRecovery: g?.recovery,
    }
    if (!stopped && g?.valve && !coordinated && phase.name !== 'Finisher') {
      const v = { ...g.valve }
      if (gs.timed) v.delaySecs = Math.max(0, Math.ceil((next - start) / 1000))
      check(
        v.delaySecs * 1000 + v.openMs <= s.secs * 1000,
        'A Glide pulse does not fit this phase. Choose fewer phases or a longer duration.',
      )
      s.valve = v
      const count = pulseCount(s.secs, v)
      next = start + pulseStart(v, count)
    }
    start += phase.secs * 1000
    if (!stopped && recovery !== 'off' && phase.name !== 'Finisher') {
      const secs = Math.max(1, Math.round(s.secs / 5))
      check(s.secs > secs, 'Allow more time for recovery.')
      s.secs -= secs
      steps.push(s, {
        ...s,
        name: 'Recovery',
        secs,
        shape: 'Steady',
        speed: Math.max(spec.rules.minSpeed ?? 1, Math.round(s.speed / 2)),
        dip: undefined,
        recovery: undefined,
        top: 'off',
        bottom: 'off',
        base: false,
        valve: { side: recovery, openMs, delaySecs: 0, closedSecs: 0, maxPulses: 1 },
      })
    } else steps.push(s)
  }
  const result = project(draft.title.replace(/^Ultra/, 'Paired'), steps)
  if (spec.rules.minSpeed !== undefined && spec.rules.minSpeed !== spec.rules.maxSpeed)
    result.floor = spec.rules.minSpeed
  if (gs.rules.minSpeed !== undefined && gs.rules.minSpeed !== gs.rules.maxSpeed)
    result.glideFloor = gs.rules.minSpeed
  if (Object.keys(caps).length) result.caps = caps
  if (gs.custom) {
    const { plusRun, minusRun, plusTotal, minusTotal } = gs.rules
    result.caps = Object.fromEntries(
      Object.entries({ plusRun, minusRun, plusTotal, minusTotal }).filter(
        ([, v]) => v !== undefined,
      ),
    )
  }
  const summary = [
    spec.travelDescription,
    glideText ? 'Glide · ' + glideText : 'Glide defaults to ' + defaultGlide + '% speed',
    ...(top !== 'off' ? [(follow ? 'Going up · ' : 'Top · ') + strokeName(top)] : []),
    ...(bottom !== 'off'
      ? [(follow ? 'Going down' : base ? 'Base' : 'Bottom') + ' · ' + strokeName(bottom)]
      : []),
    ...(follow
      ? ['Up to ' + openMs + ' ms open · ' + travelGapMs + ' ms closed before turns']
      : top !== 'off' || bottom !== 'off'
        ? [openMs + ' ms endpoint taps']
        : []),
    ...(hasInterval
      ? ['Every ' + every + ' arrivals at each selected endpoint, counted per phase']
      : []),
    ...(recovery !== 'off'
      ? [
          'Recovery uses the last fifth of each moving phase with one ' +
            strokeName(recovery) +
            ' request',
        ]
      : []),
  ]
  return { project: result, summary }
}
// Resolve the editable project again in the main process. Only the two
// action arrays are uploaded. Titles, caps and valve schedules stay local.
export function compilePair(project: PairProject, limits: PairLimits) {
  const timeline = planPair(project, limits)
  check(!timeline.issues.length, timeline.issues[0] || 'Check paired timing.')
  const { glide, up } = validateProject(project)
  const ultra = compile(up, limits.ultra, 'ultra').actions!
  const target: Plan = {
    id: project.id,
    title: project.title,
    theme: 0,
    forModel: 'glide',
    phases: glide.map(({ valve: _, ...s }) => s),
  }
  if (project.glideFloor)
    target.glideRules = { minSpeed: project.glideFloor, maxSpeed: limits.glide.speed }
  const motor = compile(target, limits.glide, 'glide').actions!
  check(
    ultra.length === timeline.motion.length &&
      ultra.every((pt, i) => pt.at === timeline.motion[i].at && pt.pos === timeline.motion[i].pos),
    'Check the first travel range or hold before pairing.',
  )
  for (const [track, cap] of [
    [ultra, 4 * limits.ultra.speed],
    [motor, 6 * limits.glide.speed],
  ] as const) {
    check(
      track[0].at === 0 && track.at(-1)?.at === timeline.duration,
      'Paired tracks need the same duration.',
    )
    for (let i = 1; i < track.length; i++) {
      const dt = track[i].at - track[i - 1].at
      check(
        dt >= 70 && Math.abs(track[i].pos - track[i - 1].pos) * 1000 <= cap * dt,
        'A track exceeds its speed or timing limit.',
      )
    }
  }
  check(
    ultra.every((point) => point.pos >= limits.ultra.low && point.pos <= limits.ultra.high),
    'Ultra travel exceeds your current limits.',
  )
  return {
    keys: { ultra: JSON.stringify({ actions: ultra }), glide: JSON.stringify({ actions: motor }) },
    end: timeline.duration,
    maxRunMs: Math.min(limits.ultra.minutes, limits.glide.minutes) * 60000,
    events: timeline.events,
    caps: project.caps ?? {},
    omitted: timeline.omitted,
    identity: JSON.stringify([project, limits]),
  }
}
export type PairProgram = ReturnType<typeof compilePair>
