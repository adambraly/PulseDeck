import {
  check,
  phase,
  validate,
  type Limits,
  type Plan,
  type Phase,
  type UltraRules,
} from './engine.ts'
import { finishPhase, timePattern, type Effects } from './behaviors.ts'
import { omitFiller, shapePattern, variablePattern } from './promptWords.ts'
import { normalizePrompt, readMotorPrompt } from './motorPrompt.ts'
import { motorDraft, restSlots, regionBounds, type Recipe, type Region } from './recipes.ts'

export type Travel = { low: number; high: number }
type Band = Region | 'random' | Travel
type Pause = { seconds: number; every: number }
export type UltraPrompt = {
  recipe: Recipe
  effects: Effects
  rules: UltraRules
  bands: Band[]
  hold?: Pause
  summary: string[]
  travelDescription: string
}
const name = (band: Band) =>
  typeof band === 'object'
    ? band.low + '–' + band.high + '%'
    : band === 'all'
      ? 'Full range'
      : band[0].toUpperCase() + band.slice(1)
const label = (r: Travel) => r.low + '–' + r.high + '%'

export function parseUltraPrompt(raw: string, base: Recipe, limits: Limits): UltraPrompt {
  let text = normalizePrompt(raw)
    .replace(/\bspeed range\b/g, 'speed')
    .replace(/\bhold position for\b/g, 'hold for')
    .replace(/(\d+)-(second|sec)s?\b/g, '$1 seconds')
    .replace(
      /\b(?:from )?(\d+)\s*%\s+to\s+(?:max(?:imum)?|full) speed\b/g,
      (_, n) => n + '% to ' + limits.speed + '%',
    )
    .replace(
      /\b(?:gradually increase speed|increase speed gradually|start slow and build up)\b/g,
      'ramp up',
    )
    .replace(/\b(?:gradually reduce speed|decrease speed gradually)\b/g, 'slow down')
  const ranges: Travel[] = []
  let hold: Pause | undefined
  // Bind travel and rest numbers before interpreting percentages or counting phases.
  text = text.replace(
    /\b(?:(\d+)\s*(?:s|sec(?:ond)?s?)[ -]*(?:breaks?|rests?|pauses?|holds?)|(?:breaks?|rests?|pauses?|holds?) (?:for |of )?(\d+)\s*(?:s|sec(?:ond)?s?))\b(?:\s+(?:every|after every|after)\s+(\d+)\s+(?:moving )?(?:phases?|parts?|blocks?))?/g,
    (_, a, b, interval) => {
      check(!hold, 'Give one break length and frequency.')
      hold = { seconds: Number(a || b), every: Number(interval ?? 2) }
      check(
        hold.seconds >= 1 && hold.seconds <= 3600 && hold.every >= 1 && hold.every < 100,
        'Choose a break of 1–3600 seconds and a positive phase interval.',
      )
      return ' ; '
    },
  )
  const travel = (_: string, a: string, b: string) => {
    const low = Number(a),
      high = Number(b)
    check(
      low >= 0 && high <= 100 && high - low >= 10,
      'Choose two travel positions at least 10 points apart, from 0 to 100%.',
    )
    check(
      low >= limits.low && high <= limits.high,
      'Travel ' +
        low +
        '–' +
        high +
        '% is outside your ' +
        label(limits) +
        ' range. Edit the prompt or review Settings.',
    )
    ranges.push({ low, high })
    return ' customtravel '
  }
  text = text
    .replace(
      /\b(?:travel(?: range)?|positions?|range|stroke range)\s*(?:of |from |between |[=:]\s*)?(\d+)\s*%?\s*(?:-|to|through|and)\s*(\d+)\s*%?/g,
      travel,
    )
    .replace(
      /\b(\d+)\s*%?\s*(?:-|to|through)\s*(\d+)\s*%?\s+(?:travel|position range|stroke range)\b/g,
      travel,
    )
    .replace(/\b(?:lower|bottom) (?:region|range|travel|half)\b/g, 'low')
    .replace(/\b(?:upper|top) (?:region|range|travel|half)\b/g, 'high')
    .replace(/\b(?:center|centre|central)(?: (?:region|range|travel))?\b/g, 'middle')
  const common = readMotorPrompt(text, base, limits.speed, 'ultra')
  const { rules, recipe, summary, rest, absolute, effects } = common
  const bands: Band[] = []
  let alternating = false
  let rangeIndex = 0
  const remaining = omitFiller(common.text)
    .replace(/\b(?:bottom|lower)\b/g, 'low')
    .replace(/\b(?:top|upper)\b/g, 'high')
    .replace(/\b(?:alternate|alternating|switch(?:ing)? between|back and forth)\b/g, () => {
      alternating = true
      return ' '
    })
    .replace(
      /\b(low|middle|high|full|vary|varied|random|randomized|customtravel)\b(?: (?:stroke|travel|range|region|half))?/g,
      (_, word) => {
        bands.push(
          word === 'customtravel'
            ? ranges[rangeIndex++]
            : word === 'full'
              ? 'all'
              : word === 'varied'
                ? 'vary'
                : word === 'randomized'
                  ? 'random'
                  : word,
        )
        return ' '
      },
    )
    .replace(
      /\b(?:a|and|the|use|with|from|between|then|to|in|please|for|of|on|at|session|make|me|start|using|my|travel|region|regions|only)\b/g,
      ' ',
    )
    .replace(/[\s.,;:!?"'()]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  check(
    !remaining,
    'Could not match “' + remaining.slice(0, 75) + '”. Try a phrase from “What can I type?”.',
  )
  check(common.matched || bands.length || hold, 'Try “5 min, smooth, alternate low and high, 60%”.')
  check(!alternating || bands.length === 2, 'Name two regions, such as “alternate low and high”.')
  check(
    bands.length < 2 || (alternating && !bands.some((b) => b === 'random' || b === 'vary')),
    'Use one travel setting or alternate between two specific regions.',
  )
  if (!bands.length) bands.push(recipe.region)
  check(!(hold && rest === false), 'Choose timed holds or no breaks.')
  check(!(hold && effects.countdown), 'Choose fixed holds or shortening recovery times.')
  if (hold) recipe.breaks = false
  if (absolute && rules.maxSpeed === rules.minSpeed) {
    recipe.style = 'Steady'
  }
  check(
    !(recipe.style === 'Steady' && rules.minSpeed !== rules.maxSpeed),
    'Choose a single speed for steady movement.',
  )
  const region = bands[0]
  const travelDescription = alternating
    ? 'Alternate ' + name(region) + ' → ' + name(bands[1])
    : typeof region === 'object'
      ? 'Travel ' + label(region)
      : region === 'vary'
        ? 'Vary travel within ' + label(limits)
        : region === 'random'
          ? 'Random regions within ' + label(limits)
          : name(region) + ' · ' + label(regionBounds(region, limits, 0) ?? limits) + ' travel'
  const constraints: UltraRules = { ...rules }
  if (
    (variablePattern(recipe.style) || effects.countdown || effects.slowdowns) &&
    rules.minSpeed !== undefined
  )
    constraints.fitFloor = true
  if (ranges.length === 1 && bands.length === 1) Object.assign(constraints, ranges[0])
  if (effects.finish) {
    // Follow the next band for explicit alternation. Random and varying
    // travel have no narrower fixed band, so use the allowed interval.
    const moves = restSlots(recipe, false, effects.countdown).filter((rest) => !rest).length
    const band = bands[moves % bands.length]
    const bounds =
      typeof band === 'object'
        ? band
        : band === 'random' || band === 'vary'
          ? limits
          : (regionBounds(band, limits, 0) ?? limits)
    effects.finish.travel = { low: bounds.low, high: bounds.high }
    summary[summary.length - 1] += ' · ' + label(bounds) + ' travel'
  }
  summary.unshift(travelDescription)
  if (absolute) {
    summary.push(
      rules.minSpeed === rules.maxSpeed
        ? 'Steady target · ' + rules.maxSpeed + '% speed'
        : 'Speed targets · ' + rules.minSpeed + '–' + rules.maxSpeed + '%',
    )
  } else
    summary.push(
      (effects.finish ? 'Before the finisher · ' : '') +
        'Peak up to ' +
        recipe.peak +
        '% of your ' +
        limits.speed +
        '% speed limit',
    )
  if (hold)
    summary.push(
      'Hold position for ' +
        hold.seconds +
        ' s after every ' +
        (hold.every === 1 ? 'moving phase' : hold.every + ' moving phases') +
        ', except at the end',
    )
  summary.push('The script may run slower on short moves or when entering a new region.')
  return { recipe, effects, rules: constraints, bands, hold, summary, travelDescription }
}

export function ultraPromptDraft(spec: UltraPrompt, limits: Limits, seed: number): Plan {
  const { recipe, rules, bands, hold } = spec
  const { effects } = spec
  const reserved = effects.finish?.seconds ?? 0
  const draft = motorDraft('ultra', limits, recipe, seed, reserved, effects.countdown)
  const moving = draft.phases.filter((s) => s.shape !== 'Break')
  const count = moving.length
  if (hold) {
    const rests = Math.floor((count - 1) / hold.every)
    check(rests > 0, 'Add more phases or shorten the interval between holds.')
    check(
      count + rests + Number(!!reserved) <= 100,
      'Use at most 100 moving phases and holds combined.',
    )
    const free = recipe.minutes * 60 - reserved - rests * hold.seconds
    check(
      free >= count * 3,
      'The holds leave too little time for movement. Shorten them or extend the session.',
    )
    const phases: Phase[] = []
    let boundary = 0
    moving.forEach((s, i) => {
      const end = Math.round(((i + 1) * free) / count)
      s.secs = end - boundary
      check(s.secs <= 3600, 'Choose more phases for this duration.')
      boundary = end
      phases.push(s)
      if ((i + 1) % hold.every === 0 && i + 1 < count)
        phases.push(phase('Hold position', hold.seconds, 0, 'Break'))
    })
    draft.phases = phases
  }
  timePattern(draft.phases, recipe.style, effects, seed)
  shapePattern(moving, recipe, rules.minSpeed, rules.maxSpeed)
  const choices = ['low', 'middle', 'high', 'all'] as const
  let previous = -1
  moving.forEach((s, i) => {
    let band = bands[i % bands.length]
    if (band === 'random') {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
      let idx = Math.floor((seed / 4294967296) * choices.length)
      if (idx === previous) idx = (idx + 1) % choices.length
      previous = idx
      band = choices[idx]
    }
    const bounds = typeof band === 'object' ? band : regionBounds(band, limits, i)
    // Freeze the resolved bounds so later changes to Settings cannot expand a saved prompt.
    s.travel = { low: bounds?.low ?? limits.low, high: bounds?.high ?? limits.high }
    if (rules.maxSpeed !== undefined) {
      if (!variablePattern(recipe.style)) s.level = rules.maxSpeed
      s.fixedSpeed = true
    }
    if (recipe.style === 'Steady') {
      s.level = rules.maxSpeed ?? recipe.peak
      s.shape = 'Steady'
    }
    s.name =
      (typeof band === 'object' ? 'Custom' : band === 'vary' ? 'Travel' : name(band)) +
      ' · ' +
      s.shape.toLowerCase()
  })
  draft.title =
    bands.length === 2
      ? 'Ultra · Alternating travel'
      : bands[0] === 'random'
        ? 'Ultra · Random travel'
        : typeof bands[0] === 'object'
          ? 'Ultra · Custom travel'
          : bands[0] === 'vary'
            ? 'Ultra · Variable travel'
            : bands[0] === 'all'
              ? 'Ultra · Full travel'
              : 'Ultra · ' + name(bands[0]) + ' travel'
  if (effects.finish) draft.phases.push(finishPhase(effects))
  if (['Edging', 'Tease', 'Plateau', 'Drift', 'Heartbeat'].includes(recipe.style))
    draft.title = 'Ultra · ' + recipe.style
  if (Object.keys(rules).length) draft.ultraRules = rules
  validate(draft)
  return draft
}
