import { readEffects } from './behaviors.ts'
import { conversational, readStyle, patterns, variablePattern } from './promptWords.ts'
import { check } from './engine.ts'
import { phaseCount, type Recipe } from './recipes.ts'

const words: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
  hundred: 100,
  once: 1,
  twice: 2,
  thrice: 3,
}
export function normalizePrompt(raw: string) {
  check(raw.length <= 1000, 'Use a shorter prompt.')
  const cleaned = raw
    .toLowerCase()
    .replace(/[−–—]/g, '-')
    .replace(/×/g, 'x')
    .replace(/\b(step it up|build up|ramp up) to (?=(?:max(?:imum)?|full|top) speed|\d+%)/g, '$1 ')
    .replace(/\bslow down once in a while\b/g, 'occasional slowdowns')
    .replace(/\bone long build\b/g, 'pyramid')
  return conversational(cleaned)
    .replace(/\b(?:fastest(?: speed)?|as fast as possible)\b/g, 'max speed')
    .replace(
      /\b(?:speed|suction) plus (?=(?:maximum|max|full|highest) (?:speed|suction)\b)/g,
      (part) => part.replace('plus', 'and'),
    )
    .replace(/\b(?:a\s+)?couple(?:\s+of)?\b/g, '2')
    .replace(/\b(?:one |a )hundred\b/g, '100')
    .replace(
      /\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/g,
      (_, a, b) => String(words[a] + words[b]),
    )
    .replace(/\b[a-z]+\b/g, (w) => (Object.hasOwn(words, w) ? String(words[w]) : w))
    .replace(/\bper\s*cent\b/g, '%')
    .replace(/\b(\d+)-(?:minutes?|min)\b/g, '$1 minutes')
    .replace(/\b(\d+)\s*%\s+(min(?:imum)?|max(?:imum)?)\b(?! speed)/g, '$2 speed $1%')
    .replace(/\b(\d+) (?:segments?|stages?|sections?)\b/g, '$1 phases')
    .replace(/\bstrokes?\s*(?:\+|plus\b)/g, ' plus ')
    .replace(/\bstrokes?\s*(?:-|minus\b)/g, ' minus ')
    .replace(/\b(plus|minus)\s+strokes?\b/g, '$1')
    .replace(
      /\b(?:max(?:imum)?|full|highest|strongest)\s+(?:minus\s+)?(?:suction|vacuum)\b|\bsuction (?:to |at )?(?:max(?:imum)?|full)\b|\bfull minus\b/g,
      ' MAXSUCTION ',
    )
    .replace(/\b(?:increase|more|stronger|raise|add|higher)\s+(?:suction|vacuum)\b/g, ' minus ')
    .replace(/\b(?:decrease|less|weaker|reduce|lower)\s+(?:suction|vacuum)\b/g, ' plus ')
    .replace(
      /\b(?:no more than|never more than|not more than|at most|up to|no more then|limit(?:ed)? to|cap(?:ped)? at|maximum of|a max of)\b/g,
      'limit',
    )
    .replace(
      /\b(?:in a row|at (?:any |a |any given )?time|consecutive(?:ly)?|back[ -]to[ -]back|per (?:burst|group|run|cycle))\b/g,
      'row',
    )
    .replace(
      /\b(?:in total|overall|total(?:ly)?|(?:across|in|for|per|over) (?:the )?(?:(?:whole|entire) )?(?:session|routine|plan))\b/g,
      'total',
    )
    .replace(/\b(?:you know|like|um|uh)\b,?/g, ' ')
    .replace(/\b(plus|minus)\s+(?:pulses?|press(?:es)?|openings?)\b/g, '$1')
    .replace(/\b(?:cap|limit)\s+(plus|minus)\s+(?:at|to)\s+/g, 'limit $1 times ')
    .replace(
      /\b(plus|minus)\s+(?:x\s*|times\s*)?(\d+)\s+max(?:imum)?\b(?!\s+(?:\d|speed|motor))/g,
      'limit $1 times $2',
    )
    .replace(/\b(?:dont|do not|don't|never)\s+(?:use |open )?(plus|minus)\b/g, 'no $1')
    .replace(/(\d+)\s*x\b/g, '$1')
    .replace(/(\d+)\s+(?:times|pulses? of)\s+(?=minus|plus)/g, '$1 ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Parse the timing, motor speed and style words shared by the two motors.
// Leave all other words for the device-specific grammar to verify.
export function readMotorPrompt(text: string, base: Recipe, cap: number, model: 'ultra' | 'glide') {
  let matched = false
  const recipe = { ...base }
  const rules: { minSpeed?: number; maxSpeed?: number } = {}
  const summary: string[] = []
  const parsed = readEffects(text, summary)
  const { effects, ending } = parsed
  text = parsed.text
  const modified = !!(effects.countdown || effects.slowdowns)
  if (modified || ending !== undefined) matched = true
  const clear = (pattern: RegExp, consume: (...parts: string[]) => void) => {
    text = text.replace(pattern, (...args) => {
      matched = true
      consume(...args.slice(0, -2))
      return ' ; '
    })
  }
  let minutes: number | undefined, phases: number | undefined
  clear(/\b(\d+)\s*(?:min(?:ute)?s?|m)\b/g, (_, v) => {
    check(minutes === undefined, 'Choose one session duration.')
    minutes = Number(v)
    recipe.minutes = minutes
    recipe.count = phaseCount(model, minutes)
  })
  clear(/\b(\d+)\s*(?:parts?|phases?|blocks?)\b/g, (_, v) => {
    check(phases === undefined, 'Choose one phase count.')
    phases = recipe.count = Number(v)
  })
  let low: number | undefined,
    high: number | undefined,
    fixed: number | undefined,
    share: number | undefined
  const speed = (kind: string, v: string) => {
    const n = Number(v)
    check(Number.isInteger(n) && n >= 1 && n <= 100, 'Choose speeds from 1% to 100%.')
    if (/^min|^low|^at least/.test(kind)) {
      check(low === undefined || low === n, 'Choose one minimum speed.')
      low = n
    } else if (kind === 'fixed') {
      check(fixed === undefined || fixed === n, 'Choose one speed or use a range.')
      fixed = n
    } else {
      check(high === undefined || high === n, 'Choose one maximum speed.')
      high = n
    }
  }
  clear(
    /\b(?:speed\s*)?(?:between\s+|from\s+)?(\d+)\s*%?\s*(?:-|to|through|and)\s*(\d+)\s*%(?:\s+speed)?/g,
    (_, a, b) => {
      speed('min', a)
      speed('max', b)
    },
  )
  clear(
    /\b(min(?:imum)?|low(?:est)?|high(?:est)?|max(?:imum)?|peak|limit|at least)\s*(?:motor )?speed\s*(?:of |at |to |is |[=:]\s*)?(\d+)\s*%?/g,
    (_, kind, v) => speed(kind, v),
  )
  clear(
    /\b(min(?:imum)?|low|high|max(?:imum)?|peak|limit|at least)\s*(\d+)\s*%(?:\s+speed)?/g,
    (_, kind, v) => speed(kind, v),
  )
  clear(/\b(?:motor )?speed\s*(?:of |at |to |is |[=:]\s*)?(\d+)\s*%?/g, (_, v) => speed('fixed', v))
  clear(/\b(\d+)\s*%\s*(?:(min(?:imum)?|max(?:imum)?|high|low|peak)\s+)?speed\b/g, (_, v, kind) =>
    speed(kind || 'fixed', v),
  )
  clear(
    /\b(?:max(?:imum)?|full|highest|top)\s+(?:motor )?speed\b|\bspeed (?:at |to )?(?:max(?:imum)?|full)\b/g,
    () => {
      speed('max', String(cap))
      summary.push('Max speed uses your ' + cap + '% limit')
    },
  )
  clear(/\b(\d+)\s*%(?:\s+of (?:the |my )?(?:speed )?limit)?/g, (_, v) => {
    check(share === undefined, 'Label the two speeds, or use a range such as 20–35%.')
    share = recipe.peak = Number(v)
  })
  const absolute = high !== undefined || low !== undefined || fixed !== undefined
  if (absolute) {
    check(
      share === undefined && (fixed === undefined || (high === undefined && low === undefined)),
      'Choose a single speed or one minimum and maximum.',
    )
    rules.maxSpeed = fixed ?? high ?? cap
    rules.minSpeed = fixed ?? low ?? rules.maxSpeed
    check(
      rules.minSpeed <= rules.maxSpeed,
      'The minimum speed exceeds the maximum of ' +
        rules.maxSpeed +
        '%. Check the range and your speed limit.',
    )
    check(
      model === 'ultra' || rules.minSpeed >= 5,
      'Speeds below 5% fall in the VacuGlide script stall range. Choose at least 5% or a break.',
    )
    recipe.peak = 100
    recipe.breaks = false
  }
  let rest: boolean | undefined
  clear(
    /\b(?:(no|without|skip) )?(?:breaks?|rests?|pauses?)\b|\b(?:nonstop|continuous|non-stop)\b/g,
    (label, negative) => {
      const value = !negative && !/^non|^continuous/.test(label)
      check(rest === undefined || rest === value, 'Choose either breaks or continuous motion.')
      rest = recipe.breaks = value
    },
  )
  const { remaining, style, pace, paceWord, styleWord } = readStyle(text)
  text = remaining
  if (style) {
    matched = true
    recipe.style = style
    const definition = patterns.find((entry) => entry.style === style)!
    summary.push('“' + styleWord + '” · ' + definition.meaning)
  }
  if ((style && variablePattern(style)) || modified) {
    if (rest === undefined) recipe.breaks = false
    if ((style === 'Edging' || style === 'Tease') && phases === undefined) {
      recipe.count = Math.max(4, Math.min(100, recipe.count + (recipe.count % 2)))
    }
    if (absolute && low === undefined && fixed === undefined) {
      rules.minSpeed = Math.max(model === 'glide' ? 5 : 1, Math.floor(rules.maxSpeed! / 2))
    }
    check(
      !absolute || rules.minSpeed !== rules.maxSpeed,
      'This pattern varies speed. Give a minimum and maximum, or remove the fixed speed.',
    )
  }
  if (effects.countdown && rest) {
    check(phases === undefined || phases >= 5, 'Choose at least five phases for decreasing breaks.')
    recipe.count = Math.max(recipe.count, 5)
  }
  if (pace) {
    matched = true
    if (absolute || share !== undefined)
      summary.push('Your numeric speed setting takes priority over “' + paceWord + '”.')
    else {
      recipe.peak = pace
      summary.push('“' + paceWord + '” · Up to ' + pace + '% of your speed limit.')
    }
  }

  if (ending !== undefined) {
    const seconds = ending || recipe.minutes * 6
    const speed = Math.min(
      cap,
      rules.maxSpeed ??
        (pace || share !== undefined ? Number(((recipe.peak * cap) / 100).toFixed(2)) : cap),
    )
    check(
      speed >= (rules.minSpeed ?? 0),
      'The speed range exceeds your limit. Lower the requested minimum.',
    )
    check(
      model !== 'glide' || speed >= 5,
      'Increase the finisher speed to at least 5% for VacuGlide.',
    )
    if (phases === undefined) {
      const available = Math.floor((recipe.minutes * 60 - seconds) / 3)
      recipe.count = Math.min(recipe.count, 99, available)
      if ((style === 'Edging' || style === 'Tease') && recipe.count % 2) recipe.count--
    }
    check(
      recipe.count >= (effects.countdown && rest ? 5 : 2) &&
        recipe.count < 100 &&
        recipe.count * 3 + seconds <= recipe.minutes * 60,
      'Leave at least 3 seconds per main phase and one phase for the finisher.',
    )
    effects.finish = { seconds, speed }
    summary.push(
      'Finisher · Last ' +
        seconds +
        ' s at ' +
        speed +
        '% speed' +
        (model === 'glide' ? ' · Valves closed' : ''),
    )
  }
  return { text, matched, recipe, rules, summary, absolute, phases, style, rest, pace, effects }
}
