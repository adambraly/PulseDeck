import { check, validate, type Limits, type Plan } from './engine.ts'
import {
  directions,
  pulseCount,
  ruleLabel,
  strokeBudget,
  strokeName,
  type GlideRules,
  type Stroke,
} from './glide.ts'
import { motorDraft, type Recipe } from './recipes.ts'
import { finishPhase, timePattern, type Effects } from './behaviors.ts'
import { omitFiller, shapePattern } from './promptWords.ts'
import { normalizePrompt, readMotorPrompt } from './motorPrompt.ts'

type Counts = Partial<Record<Stroke, number>>
export type GlidePrompt = {
  recipe: Recipe
  effects: Effects
  rules: GlideRules
  counts: Counts
  first: Stroke
  openMs: number
  gap: number
  timed: boolean
  custom: boolean
  summary: string[]
  explicitPhases: boolean
}

// Parse numbers together with their units and direction. Unbound numbers and
// unhandled restrictions must never fall through to an unrelated default.
export function parseGlidePrompt(raw: string, base: Recipe, cap: number): GlidePrompt {
  const common = readMotorPrompt(normalizePrompt(raw), base, cap, 'glide')
  let { text, matched } = common
  const { recipe, summary, absolute, phases } = common
  const rules: GlideRules = common.rules
  const counts: Counts = {}
  const clear = (pattern: RegExp, consume: (...parts: string[]) => void) => {
    text = text.replace(pattern, (...args) => {
      matched = true
      consume(...args.slice(0, -2))
      return ' ; '
    })
  }
  let width: number | undefined, closed: number | undefined
  clear(
    /\b(?:open(?: for)? )?(\d+)\s*(?:milliseconds?|ms)\b(?:\s+(?:pulses?|openings?|open))?/g,
    (_, v) => {
      check(
        width === undefined && +v >= 1 && +v <= 1000,
        'Use one opening time from 1–1000 ms. Longer openings require Studio review.',
      )
      width = +v
    },
  )
  clear(
    /\b(?:closed(?: for)?|gap(?: of)?)\s+(\d+)\s*(?:s|sec(?:ond)?s?)\b|\b(\d+)\s*(?:s|sec(?:ond)?s?)\s+(?:closed|gap)\b/g,
    (_, a, b) => {
      check(
        closed === undefined && +(a || b) >= 1 && +(a || b) <= 3600,
        'Use one closed gap in whole seconds.',
      )
      closed = +(a || b)
    },
  )
  clear(/\bevery\s+(\d+)\s*(?:s|sec(?:ond)?s?)\b/g, (_, n) => {
    check(
      closed === undefined && +n >= 2 && +n <= 3600,
      'Use one interval of 2–3600 seconds, or specify the closed gap.',
    )
    closed = (+n * 1000 - (width ?? 300)) / 1000
  })
  const timed = width !== undefined || closed !== undefined
  let alternating = false,
    motorOnly = false
  clear(/\b(?:alternat(?:ing|e|ely|es)|switch(?:ing)? between|back and forth)\b/g, () => {
    alternating = true
  })
  clear(
    /\b(?:motor only|speed only|valves? (?:off|closed)|(?:no|without) (?:pulses?|valves?|suction|vacuum)|closed valves?)\b/g,
    () => {
      motorOnly = true
    },
  )
  const boost = text.includes('MAXSUCTION')
  text = text.replaceAll('MAXSUCTION', 'minus')
  const order: Stroke[] = []
  const limit = (side: Stroke, n: number, total: boolean) => {
    const key = total
      ? side === 'plus'
        ? 'plusTotal'
        : 'minusTotal'
      : side === 'plus'
        ? 'plusRun'
        : 'minusRun'
    check(
      rules[key] === undefined || rules[key] === n,
      'Conflicting limits for ' + strokeName(side) + '.',
    )
    rules[key] = n
  }

  // Accept the count before or after its valve, plus a separate upper bound
  // such as "a couple of Stroke+ (no more than 3)".
  text = text
    .replace(
      /\b(limit|max(?:imum)?)\s+(\d+)\s+(?:(row|total)\s+)?(plus|minus)\b/g,
      (_, prefix, n, scope, side) =>
        prefix + ' ' + side + ' times ' + n + (scope ? ' ' + scope : ''),
    )
    .replace(/(?<=\d)\s*x\s*(?=(?:minus|plus)\b)/g, ' ')
  clear(
    /\b(?:(no|never|without|limit|max(?:imum)?)\s+)?(?:(\d+)\s+(?:(row|total)\s+)?)?(minus|plus)\b(?:\s+(?:(?:x|times?)\s*)?(\d+)(?:\s+times?)?)?(?:\s+(row|total))?(?:\s*[,([]?\s*(?:limit|max(?:imum)?)\s*(?:x\s*)?(\d+)(?:\s+times?)?(?:\s+(row|total))?\s*\)?)?/g,
    (_, prefix, before, preScope, name, after, postScope, bound, scope) => {
      const side = name as Stroke
      check(!before || !after, 'Specify a single count for ' + strokeName(side) + '.')
      const n = Number(before || after)
      const forbid = prefix === 'no' || prefix === 'never' || prefix === 'without'
      if (forbid) {
        check(!before && !after && !bound, 'Use “no ' + strokeName(side) + '” or a numeric cap.')
        limit(side, 0, true)
        return
      }
      order.push(side)
      const count = before || after
      const total = (postScope || preScope) === 'total'
      if (prefix) check(count, 'Give a numeric cap for ' + strokeName(side) + '.')
      if (count) {
        check(n >= 1 && n <= 10000, 'Use a positive count or say “no ' + strokeName(side) + '”.')
        if (prefix || total) limit(side, n, total)
        if (!prefix && !total) {
          check(
            counts[side] === undefined || counts[side] === n,
            'Choose one group size per direction.',
          )
          counts[side] = n
        }
      }
      if (bound) limit(side, +bound, scope === 'total')
    },
  )
  const both = order.includes('plus') && order.includes('minus')
  const first = order[0] ?? 'minus'
  check(
    !(motorOnly && (order.length || alternating || timed)),
    'Motor only conflicts with timed valves. Choose one.',
  )
  if (
    motorOnly ||
    ((absolute ||
      common.pace ||
      common.style ||
      Object.keys(common.effects).length > 0 ||
      common.rest === false) &&
      !order.length &&
      !alternating &&
      !timed) ||
    (!order.length && !alternating && (rules.plusTotal === 0 || rules.minusTotal === 0))
  ) {
    recipe.valve = 'closed'
    rules.plusTotal = rules.minusTotal = 0
  } else if (alternating || both) recipe.valve = 'alternating'
  else if (order.length) recipe.valve = first
  check(!timed || order.length || alternating, 'Choose a stroke direction for the valve timing.')
  if (boost) {
    check(
      (counts.minus ?? 5) === 5,
      'Max suction means five Stroke − pulses. Use a specific count instead to change it.',
    )
    counts.minus = 5
    summary.push('Max suction → Stroke − ×5. Pressure is not measured.')
  }
  check(
    !(alternating && (rules.minusTotal === 0 || rules.plusTotal === 0)),
    'Alternating needs both stroke directions.',
  )
  const custom = !!(order.length || timed)
  const gap = closed ?? 3,
    openMs = width ?? 300
  if (custom) {
    for (const side of directions) {
      if (recipe.valve !== 'alternating' && recipe.valve !== side) continue
      const run = side === 'plus' ? rules.plusRun : rules.minusRun
      const total = side === 'plus' ? rules.plusTotal : rules.minusTotal
      const n = counts[side] ?? Math.min(run ?? 1, total ?? Infinity)
      check(
        n > 0 && n <= Math.min(run ?? Infinity, total ?? Infinity),
        'The ' + strokeName(side) + ' group conflicts with its limit.',
      )
      if (counts[side] !== undefined && run === undefined) limit(side, n, false)
      // A single direction with a count is one group for the whole session.
      if (
        recipe.valve !== 'alternating' &&
        total === undefined &&
        (counts[side] !== undefined || run !== undefined)
      )
        limit(side, n, true)
      if (
        counts[side] !== undefined ||
        run !== undefined ||
        (total !== undefined && recipe.valve !== 'alternating' && closed === undefined)
      ) {
        counts[side] = counts[side] ?? run ?? total
      }
    }
  }
  check(matched, 'Try “5 min, max speed, alternate Stroke − ×5 and Stroke + ×2”.')
  const unknown = omitFiller(
    text.replace(
      /\b(?:because|otherwise|so) (?:it|the device) (?:will|could|might|can|may|doesn't) (?:slip|slide|come|fall) off\b/g,
      ' ',
    ),
  )
    .replace(
      /\b(?:a|the|to|of|at|and|or|with|then|from|between|for|on|my|please|because|it|will|i|want|wanting|do|me|give|make|run|use|set|using|going|in|any|given|time|pattern|motor|session|start|starting|include|keep|some|everywhere|both|valves|direction|directions)\b/g,
      ' ',
    )
    .replace(/[\s.,;:!?"'()]/g, ' ')
    .trim()
    .replace(/\s+/g, ' ')
  check(
    !unknown,
    'Could not match “' + unknown.slice(0, 75) + '”. Reword this part before generating.',
  )
  if (recipe.style === 'Steady' && absolute)
    check(
      rules.minSpeed === rules.maxSpeed,
      'Steady needs one speed. Choose Smooth to vary the speed.',
    )
  const label =
    recipe.valve === 'closed'
      ? ruleLabel({ minSpeed: rules.minSpeed, maxSpeed: rules.maxSpeed })
      : ruleLabel(rules)
  if (label) summary.unshift(label)
  if (!absolute)
    summary.unshift(
      (common.effects.finish ? 'Before the finisher · ' : '') +
        'Peak up to ' +
        recipe.peak +
        '% of your ' +
        cap +
        '% speed limit',
    )
  if (custom) {
    summary.push(
      (recipe.valve === 'alternating' ? 'Alternate groups · ' : '') +
        [first, first === 'plus' ? ('minus' as const) : ('plus' as const)]
          .filter((s) => recipe.valve === 'alternating' || recipe.valve === s)
          .map((s) => strokeName(s) + (counts[s] ? ' ×' + counts[s] : closed ? ' repeated' : ' ×1'))
          .join(' → '),
    )
    const single =
      recipe.valve !== 'alternating' &&
      (first === 'plus' ? rules.plusTotal : rules.minusTotal) !== undefined
    summary.push(
      openMs +
        ' ms open' +
        (closed || Object.values(counts).some((n) => n > 1)
          ? ' · ' + gap + ' s closed between pulses in a group'
          : single
            ? ' · One group'
            : ' · Once per active phase'),
    )
  }
  return {
    recipe,
    rules,
    counts,
    first,
    openMs,
    gap,
    timed: closed !== undefined,
    custom,
    summary,
    effects: common.effects,
    explicitPhases: phases !== undefined,
  }
}

export function glidePromptDraft(input: GlidePrompt, limits: Limits, seed: number): Plan {
  const { recipe, rules, counts, first, openMs, gap, custom, timed } = input
  const { effects } = input
  const prepare = (count: number) => {
    const plan = motorDraft(
      'glide',
      limits,
      { ...recipe, count },
      seed,
      effects.finish?.seconds,
      effects.countdown,
    )
    timePattern(plan.phases, recipe.style, effects, seed)
    return plan
  }
  let draft = prepare(recipe.count)
  // Leave enough room for the entire longest group. Never shorten the closed
  // gap or truncate a requested group to force it into the draft.
  const longest = Math.max(1, ...Object.values(counts))
  const need = longest * openMs + (longest - 1) * Math.round(gap * 1000)
  if (custom && !input.explicitPhases) {
    let count = recipe.count
    while (
      count > (effects.countdown && recipe.breaks ? 5 : 2) &&
      draft.phases.some((s) => s.shape !== 'Break' && s.secs * 1000 < need)
    ) {
      draft = prepare(--count)
    }
  }
  const budget = strokeBudget(rules)
  let active = 0,
    nextOpening = 0,
    elapsed = 0
  for (const phase of draft.phases) {
    const start = elapsed
    elapsed += phase.secs * 1000
    if (phase.shape === 'Break') continue
    const index = active++
    if (rules.maxSpeed !== undefined) {
      phase.fixedSpeed = true
      phase.level = rules.maxSpeed
      if (rules.minSpeed === rules.maxSpeed) phase.shape = 'Steady'
    }
    if (recipe.style === 'Steady') {
      phase.shape = 'Steady'
      phase.level = rules.maxSpeed ?? recipe.peak
    }
    if (!custom) continue
    const side =
      recipe.valve === 'alternating' && index % 2 ? (first === 'plus' ? 'minus' : 'plus') : first
    const remaining = budget.remaining(side)
    if (remaining <= 0) {
      delete phase.valve
      phase.name = 'Motor only'
      continue
    }
    const target = counts[side] ?? (timed ? Infinity : 1)
    const n = Math.min(target, remaining)
    const delaySecs = timed ? Math.max(0, Math.ceil((nextOpening - start) / 1000)) : 0
    if (delaySecs * 1000 + openMs > phase.secs * 1000 && !counts[side]) {
      delete phase.valve
      phase.name = 'Motor only'
      continue
    }
    const v = {
      side,
      delaySecs,
      openMs,
      closedSecs: n > 1 ? gap : 0,
      ...(Number.isFinite(n) ? { maxPulses: n } : {}),
    }
    const actual = pulseCount(phase.secs, v)
    check(
      actual > 0 && (!counts[side] || actual === n),
      'The ' +
        strokeName(side) +
        ' group needs more time. Choose fewer phases, fewer pulses or a longer duration.',
    )
    check(budget.reserve(side, actual), 'Stroke count exceeds the prompt limit.')
    budget.confirm(side)
    nextOpening = start + delaySecs * 1000 + actual * (openMs + Math.round(gap * 1000))
    phase.valve = v
    phase.name = side === 'minus' ? 'Minus group' : 'Plus group'
  }
  shapePattern(
    draft.phases.filter((s) => s.shape !== 'Break'),
    recipe,
    rules.minSpeed,
    rules.maxSpeed,
  )
  if (effects.finish) draft.phases.push(finishPhase(effects))
  if (['Edging', 'Tease', 'Plateau', 'Drift', 'Heartbeat'].includes(recipe.style))
    draft.title = 'Glide · ' + recipe.style
  if (Object.keys(rules).length) draft.glideRules = rules
  validate(draft)
  return draft
}
