import { check, phase, type Phase } from './engine.ts'
import { matchList } from './promptWords.ts'

export const modifiers = [
  {
    key: 'countdown',
    phrases: [
      'countdown',
      'count down',
      'shorter rests',
      'shorter breaks',
      'shorter pauses',
      'shorter recovery',
      'shorter recoveries',
      'decreasing recovery',
      'decreasing rest',
      'progressively shorter breaks',
      'progressively shorter rests',
      'progressively shorter recovery',
      'progressively shorter recoveries',
      'less recovery each time',
      'less rest each time',
      'shorten the breaks',
      'shorten the rests',
      'shorten the recovery',
      'shorten recovery',
      'less time to recover',
      'shorter breaks each time',
      'shorter rests each time',
      'shorter recovery each time',
    ],
    meaning:
      'Shorten each recovery as the session progresses. Without scheduled breaks, recovery means slower motion.',
  },
  {
    key: 'slowdowns',
    phrases: [
      'random slowdowns',
      'random slowdown',
      'occasional random slowdowns',
      'occasional slowdowns',
      'unexpected slowdowns',
      'surprise slowdowns',
      'random dips',
      'occasional dips',
      'random speed dips',
      'surprise me',
      'occasionally back off',
      'back off occasionally',
      'randomly slow down',
      'slow down randomly',
      'slow down occasionally',
      'occasionally slow down',
      'sometimes slow down',
      'slow down every now and then',
      'brief slowdowns',
      'randomly back off',
      'slow down once in a while',
    ],
    meaning: 'Add brief speed dips without stopping. Generate a variation to move the dips.',
  },
] as const
export const endings = [
  'finisher',
  'finale',
  'finish strong',
  'finish hard',
  'strong finish',
  'intense finish',
  'big finish',
  'strong ending',
  'intense ending',
  'end strong',
  'end on a high',
  'end at max speed',
  'finish at max speed',
  'finish at full speed',
  'end at full speed',
  'full speed finish',
  'go all out at the end',
  'go all out to finish',
  'go all out for the finish',
  'finish it strong',
  'finish it off strong',
  'end it strong',
  'go out strong',
  'powerful finish',
  'finish at maximum speed',
  'end at maximum speed',
  'finish at top speed',
  'end at top speed',
  'finish strong at the end',
  'end with a bang',
  'big ending',
  'hard finish',
  'fast finish',
  'all out finish',
  'all-out finish',
  'finish with a bang',
  'finish with a burst',
  'big finale',
  'grand finale',
  'strong finisher',
  'intense finisher',
  'finish with a finisher',
  'finish with a finale',
]
const modifierMap = new Map<string, (typeof modifiers)[number]>(
  modifiers.flatMap((m) => m.phrases.map((p) => [p, m] as const)),
)
const modifierWords = matchList([...modifierMap.keys()])
const unit = String.raw`(\d+)[ -]*(m(?:in(?:ute)?s?)?|s(?:ec(?:ond)?s?)?)\b`
const endingWords = new RegExp(
  String.raw`\b(?:(?:for (?:the )?last |last )?` +
    unit +
    ' +)?' +
    matchList(endings).source +
    '(?: (?:for |of |lasting )?(?:(?:the )?last )?' +
    unit +
    ')?',
  'g',
)
export type Effects = {
  countdown?: boolean
  slowdowns?: boolean
  finish?: { seconds: number; speed: number; travel?: { low: number; high: number } }
}

// Extract these first so "1 minute finisher" is never a second session length,
// and "shorter rests" cannot silently turn a continuous routine into stops.
export function readEffects(text: string, summary: string[]) {
  const effects: Effects = {}
  let ending: number | undefined
  text = text
    .replace(
      /\b(?:finish with|end with|for the last|last) (\d+)[ -]*(sec(?:ond)?s?|s|min(?:ute)?s?|m) (?:at |of )?(?:full|max(?:imum)?|top) speed\b/g,
      '$1 $2 finisher',
    )
    .replace(
      /\b(?:max(?:imum)?|full|top) speed for (?:the )?(?:last|final) (\d+)[ -]*(sec(?:ond)?s?|s|min(?:ute)?s?|m)\b/g,
      '$1 $2 finisher',
    )
    .replace(
      /\b(?:finish|end) (?:it )?(?:off )?with (?:a |an )?(?=(?:\d+[ -]*(?:s(?:ec(?:ond)?s?)?|m(?:in(?:ute)?s?)?) )?(?:strong |intense |big |grand )?(?:finisher|finale|finish|ending)\b)/g,
      ' ',
    )
    .replace(endingWords, (_, before, a, after, b) => {
      check(!(before && after), 'Give one duration for the finisher.')
      const n = before ?? after
      const seconds = n === undefined ? 0 : Number(n) * ((a ?? b).startsWith('m') ? 60 : 1)
      check(
        n === undefined || (seconds >= 3 && seconds <= 3600),
        'Choose a finisher of 3–3600 seconds.',
      )
      check(
        ending === undefined || !ending || !seconds || ending === seconds,
        'Give one duration for the finisher.',
      )
      ending = seconds || ending || 0
      return ' ; '
    })
    .replace(modifierWords, (word) => {
      const m = modifierMap.get(word)!
      if (!effects[m.key]) summary.push('“' + word + '” · ' + m.meaning)
      effects[m.key] = true
      return ' ; '
    })
  return { text, effects, ending }
}

export function finishPhase(effects: Effects) {
  const end = effects.finish!
  const result = phase('Finisher', end.seconds, end.speed, 'Steady')
  result.fixedSpeed = true
  if (end.travel) result.travel = { ...end.travel }
  return result
}

// Adjust durations before assigning valve commands. Keep the clock, scheduled
// holds and number of valve groups intact.
export function timePattern(phases: Phase[], style: string, effects: Effects, seed: number) {
  const moving = phases.filter((s) => s.shape !== 'Break')
  const rests = phases.filter((s) => s.shape === 'Break')
  if (effects.countdown) {
    if (rests.length >= 2) {
      // Convert the time saved on later rests to movement in the next phase.
      const longest = Math.max(...rests.map((s) => s.secs))
      let prior = longest
      for (const [i, rest] of rests.entries()) {
        const target = Math.max(
          1,
          Math.min(prior, rest.secs, Math.round(longest * (1 - (0.75 * i) / (rests.length - 1)))),
        )
        phases[phases.indexOf(rest) + 1].secs += rest.secs - target
        rest.secs = target
        prior = target - 1
      }
    } else {
      moving.forEach((s, i) => {
        s.recovery = Number((0.4 - (0.3 * i) / Math.max(1, moving.length - 1)).toFixed(4))
      })
    }
  }
  if (style === 'Tease') {
    const pairs = Math.floor(moving.length / 2)
    check(pairs >= 2, 'Leave at least four moving phases for repeated shorter builds.')
    // Share the same time budget across cycles so later peaks occur sooner.
    const paired = moving.slice(0, pairs * 2)
    const seconds = paired.reduce((sum, s) => sum + s.secs, 0)
    let cursor = 0
    for (let i = 0; i < pairs; i++) {
      const boundary = Math.round(((i + 1) * seconds) / pairs)
      const span = boundary - cursor
      const fraction = 0.7 - (0.4 * i) / Math.max(1, pairs - 1)
      const up = Math.max(3, Math.min(span - 3, Math.round(fraction * span)))
      paired[2 * i].secs = up
      paired[2 * i + 1].secs = span - up
      cursor = boundary
    }
  }
  if (effects.slowdowns) {
    const random = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296
    for (let i = 0; i < moving.length; i += 4) {
      const s = moving[i + Math.floor(random() * Math.min(4, moving.length - i))]
      s.dip = 0.25 + random() * 0.5
    }
  }
}
