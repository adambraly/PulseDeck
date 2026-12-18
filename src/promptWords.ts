import { check, type Phase } from './engine.ts'
import type { Recipe } from './recipes.ts'

// This is both the vocabulary and the source of the in-app reference. A
// pattern only describes motor speed. Valve commands and travel are separate.
export const patterns = [
  {
    style: 'Edging',
    phrases: [
      'edging',
      'edge',
      'edge play',
      'keep me on edge',
      'keep me on the edge',
      'build up then back off',
      'build up and ease off',
      'build then ease off',
      'build up then ease off',
      'edging cycles',
      'build and back off',
      'build up and back off',
      'build and ease off',
      'build and retreat',
      'push and pull',
      'repeated builds',
      'edge training',
      'edge control',
      'brink',
      'on the edge',
      'edging style',
      'edging mode',
      'denial',
      'tease and denial',
      'edging training',
      'edger',
      'edging practice',
    ],
    meaning:
      'Repeat a build and a slowdown across pairs of moving phases. Slowdowns keep moving. Ask for breaks to add stops.',
  },
  {
    style: 'Pyramid',
    phrases: [
      'roller coaster',
      'rollercoaster',
      'pyramid',
      'climb and descend',
      'build then fade',
      'one long build',
      'rise and fall',
      'ramp up then down',
      'build up then slow down',
    ],
    meaning: 'Climb toward one peak around the middle, then ease back down in steps.',
  },
  {
    style: 'Tease',
    phrases: [
      'tease',
      'teasing',
      'tease me',
      'keep backing off',
      'back off sooner each time',
      'back off earlier each time',
      'ease off sooner each time',
      'repeated buildups',
      'repeated build ups',
      'shorter builds',
      'shorter buildups',
      'build up and back off sooner each time',
      'build and back off sooner each time',
      'build up then back off sooner',
      'pull back earlier each time',
    ],
    meaning:
      'Repeat builds and slowdowns. Each build reaches its peak earlier, leaving more time to ease back.',
  },
  {
    style: 'Plateau',
    phrases: [
      'plateau',
      'build and maintain',
      'build up and maintain',
      'build and hold',
      'build up and hold',
      'ramp up and hold',
      'ramp up then hold',
      'build then hold',
      'hold the pace',
      'hold that pace',
      'sustain',
      'sustained',
      'sustain the pace',
      'maintain the pace',
      'build up and hold the pace',
      'build up then hold',
      'build and stay there',
      'speed up and stay there',
      'build up and stay there',
      'ramp up and stay there',
      'build and maintain speed',
    ],
    meaning: 'Build speed once, maintain the peak through the middle and ease off at the end.',
  },
  {
    style: 'Heartbeat',
    phrases: [
      'heartbeat',
      'heart beat',
      'heartbeat rhythm',
      'like a heartbeat',
      'heartbeat pattern',
      'double pulse',
      'double pulses',
      'double beat',
      'double beats',
      'double tap',
      '2 quick pulses',
      '2 beats',
      'double time pulses',
      'paired pulses',
      'paired beats',
      'double-pulse',
      'double-beat',
      '2 quick beats',
      '2 fast pulses',
    ],
    meaning: 'Repeat two quick speed pulses followed by slower motion.',
  },
  {
    style: 'Drift',
    phrases: [
      'drift',
      'drifting',
      'gradual changes',
      'smooth gradual changes',
      'gradual speed changes',
      'slowly vary',
      'slowly vary speed',
      'slowly vary the speed',
      'vary speed slowly',
      'smooth variations',
      'smooth speed changes',
      'slow changes',
      'smooth and unpredictable',
      'unpredictable but smooth',
      'smooth but unpredictable',
      'change speed slowly',
      'gentle variations',
      'smooth random changes',
      'vary gradually',
      'let it drift',
    ],
    meaning: 'Vary speed in long, smooth waves with a changing rhythm.',
  },
  {
    style: 'Smooth',
    phrases: [
      'smooth',
      'gentle',
      'waves',
      'wave',
      'wavy',
      'flowing',
      'fluid',
      'rolling',
      'sensual',
      'tantalizing',
      'tantalising',
      'playful',
      'relaxing',
      'soothing',
      'sinusoidal',
      'sine wave',
      'ebb and flow',
      'undulating',
      'swell',
      'smoothly',
      'soft',
      'silky',
      'hypnotic',
      'flow',
      'rolling waves',
      'gooning',
      'goon',
      'relaxation',
    ],
    meaning: 'Use smooth speed waves between the opening build and final slowdown.',
  },
  {
    style: 'Intervals',
    phrases: [
      'intervals',
      'interval',
      'bursts',
      'burst',
      'in bursts',
      'pulsing',
      'pulsating',
      'pulsed',
      'surges',
      'surging',
      'sprints',
      'fast and slow',
      'slow and fast',
      'speed intervals',
      'speed pulses',
      'switch speeds',
      'alternating speeds',
      'rhythmic',
      'rhythm',
      'staccato',
    ],
    meaning:
      'Switch between faster and slower motion within the middle phases. This changes speed only.',
  },
  {
    style: 'Mixed',
    phrases: [
      'mixed',
      'mix it up',
      'variety',
      'unpredictable',
      'surprises',
      'chaotic',
      'varied speed',
      'varied speeds',
      'random speeds',
      'random speed',
      'random pattern',
      'randomized speed',
      'shuffle speed',
      'freestyle',
      'spontaneous',
      'different speeds',
      'random mix',
      'mix up the speed',
      'change it up',
      'vary the speed',
    ],
    meaning: 'Mix waves, pulses, builds and steady movement. Generate a variation for another mix.',
  },
  {
    style: 'Steady',
    phrases: [
      'steady',
      'constant',
      'consistent',
      'even pace',
      'uniform',
      'fixed pace',
      'cruise',
      'cruising',
      'same speed',
      'constant pace',
      'steady pace',
      'steady speed',
      'endurance',
      'marathon',
      'stamina',
      'constant speed',
      'locked speed',
      'even speed',
      'unchanging',
    ],
    meaning: 'Keep one speed during movement. Add “no breaks” for uninterrupted motion.',
  },
  {
    style: 'Rise',
    phrases: [
      'staircase',
      'steps',
      'speed staircase',
      'step by step',
      'build up gradually',
      'gradually build up',
      'get faster over time',
      'speed up over time',
      'slowly increase speed',
      'stair step',
      'stair steps',
      'step it up',
      'step up',
      'step up the speed',
      'gradually increase',
      'progressively faster',
      'get progressively faster',
      'gradually get faster',
      'go faster in steps',
      'faster and faster',
      'keep getting faster',
      'speed up in steps',
      'increase speed in steps',
      'increase speed step by step',
      'ramp up',
      'gradual acceleration',
      'build up',
      'slow burn',
      'slow build',
      'warm up',
      'warmup',
      'gradual build',
      'progressive',
      'crescendo',
      'accelerate',
      'rise',
      'speed up gradually',
      'gradually speed up',
      'start slow and build up',
      'build speed',
      'get faster',
      'gradually increase speed',
      'increase speed gradually',
      'start slow and get faster',
      'slow to fast',
    ],
    meaning: 'Start lower and raise the speed target in steps across moving phases.',
  },
  {
    style: 'Fall',
    phrases: [
      'slow down',
      'ramp down',
      'cool down',
      'cooldown',
      'wind down',
      'decelerate',
      'fall',
      'fade out',
      'taper off',
      'ease out',
      'recovery',
      'ease down',
      'gradually slow down',
      'slow down gradually',
      'gradually reduce speed',
      'decrease speed gradually',
      'get slower',
      'fast to slow',
    ],
    meaning: 'Start higher and lower the speed target in steps across moving phases.',
  },
] as const

export const paces = [
  { peak: 20, phrases: ['very slow', 'extra slow', 'super slow', 'very gentle', 'very light'] },
  {
    peak: 35,
    phrases: [
      'slow',
      'slow speed',
      'slow pace',
      'slowly',
      'leisurely',
      'relaxed',
      'easy',
      'light',
      'mellow',
      'low intensity',
      'slow paced',
    ],
  },
  {
    peak: 60,
    phrases: [
      'moderate',
      'medium',
      'medium speed',
      'normal speed',
      'medium intensity',
      'moderately paced',
      'moderately',
      'balanced',
    ],
  },
  {
    peak: 85,
    phrases: [
      'fast',
      'fast speed',
      'fast pace',
      'quick',
      'brisk',
      'intense',
      'intensive',
      'vigorous',
      'high intensity',
      'fast paced',
      'energetic',
    ],
  },
  {
    peak: 95,
    phrases: ['very fast', 'extra fast', 'very intense', 'super fast', 'rapid', 'rapidly'],
  },
] as const

export const continuousWords = [
  'no breaks',
  'no rests',
  'no pauses',
  'continuous',
  'nonstop',
  'non-stop',
  'without pauses',
  'without stopping',
  'without any breaks',
  'no stopping',
  'no stops',
  'uninterrupted',
  'keep going',
  'keep it up',
  'keep the motor running',
  'without a break',
  'without a pause',
  'no rest periods',
  "don't let up",
  'dont let up',
  'do not let up',
  'never let up',
  'minimal recovery',
  'no recovery',
  'without breaks',
  'without rests',
  'no rest',
  'no pause',
  'without any pauses',
  'no rest breaks',
  'no stopping at all',
  'keep moving',
  'keep it going',
  'keep it moving',
  'do not stop',
  "don't stop",
  'never stop',
  'no interruptions',
  'non stop',
  'continuously',
  'zero breaks',
  'no downtime',
]
export const restWords = [
  'with breaks',
  'with rests',
  'with pauses',
  'include breaks',
  'take breaks',
  'allow breaks',
  'with recovery breaks',
  'with rest periods',
  'with rest stops',
  'with occasional breaks',
]
type Style = (typeof patterns)[number]['style']
const words = new Map<string, Style | number>()
for (const p of patterns) for (const phrase of p.phrases) words.set(phrase, p.style)
for (const p of paces) for (const phrase of p.phrases) words.set(phrase, p.peak)
export const matchList = (values: string[]) =>
  new RegExp(
    '\\b(?:' +
      values
        .slice()
        .sort((a, b) => b.length - a.length)
        .join('|') +
      ')\\b',
    'g',
  )
const pattern = matchList([...words.keys()])
const continuous = matchList(continuousWords)
const rests = matchList(restWords)

export function conversational(text: string) {
  return text
    .replace(/[’‘]/g, "'")
    .replace(/\bw\/o\b/g, 'without')
    .replace(/\bw\//g, 'with ')
    .replace(/&/g, ' and ')
    .replace(/\b(?:that's|that is|which is)\b/g, ' ')
    .replace(
      /\b(?:all the way through|from start to finish|the whole time|the entire time)\b/g,
      ' ',
    )
    .replace(/\s+/g, ' ')
    .replace(
      /\b(?:can|could|would|will) you(?: please)?\b|\b(?:i would like|i'd like|i want|i need|i'm looking for|i am looking for|let's do|let us do)\b/g,
      ' ',
    )
    .replace(
      /\b(?:create|generate|design|build me|give me|set up|put together|make me|make it|give us|make a|make an|aim for|give it)\b/g,
      ' ',
    )
    .replace(/\b(?:a|an) (?=\d+[- ](?:minute|min)s?\b)/g, ' ')
    .replace(
      /\b(?:a|an|the|this|my|that) (?:routine|workout|sequence|program|session|plan|script) (?:that |which )?(?:is |lasts |lasting |of |for )/g,
      ' ',
    )
    .replace(
      /\b(?:routine|workout|sequence|program|plan|script|session|experience|mode|pattern|style) (?:that |which )?(?:lasts|lasting)(?: for)?\b/g,
      ' ',
    )
    .replace(/\b(?:heart-beat|count-down|stair-step|build-ups?)\b/g, (word) =>
      word.replace('-', ' '),
    )
    .replace(continuous, 'no breaks')
    .replace(
      /\b(?:without|with no|no|skip|zero|0) (?:any |scheduled |motor )?(?:breaks?|rests?|pauses?|stops?|interruptions?)\b/g,
      'no breaks',
    )
    .replace(rests, 'with breaks')
    .replace(
      /\b(?:dont|do not|don't|never) (?:go |drop |dip |fall )?(?:below|under)\b|\b(?:no lower than|not below|not under|never below|at a minimum of)\b/g,
      'min speed',
    )
    .replace(
      /\b(?:dont|do not|don't|never) (?:go )?(?:over|above|exceed)\b|\b(?:no higher than|not above|not over)\b/g,
      'max speed',
    )
    .replace(/\b(?:keep |set )?(?:the )?speed (?:at least|above|no lower than)\b/g, 'min speed')
    .replace(/\b(?:min(?:imum)? pace|speed floor|min(?:imum)? motor speed)\b/g, 'min speed')
    .replace(
      /\b(?:max(?:imum)? pace|speed ceiling|speed cap|max(?:imum)? motor speed)\b/g,
      'max speed',
    )
    .replace(/\b(?:pace|intensity) (?=(?:of |at )?\d+\s*%)/g, 'speed ')
    .replace(/\b(\d+)\s*%\s*(min(?:imum)?|max(?:imum)?)\b(?! speed)/g, '$2 speed $1%')
    .replace(/\b(\d+)[ -](?:minutes?|mins?)(?:[ -]long)?\b/g, '$1 minutes')
    .replace(/\b(\d+) (?:segments?|sections?|stages?)\b/g, '$1 phases')
    .replace(
      /\b(?:warm-up|cool-down|fast-paced|slow-paced|roller-coaster|edge-play|high-intensity|low-intensity|build-up)\b/g,
      (w) => w.replace('-', ' '),
    )
    .replace(/\s+/g, ' ')
    .trim()
}

// Only remove known conversational fillers after extracting numbers, limits,
// directions and timing. Negations and unbound quantities must remain errors.
export function omitFiller(text: string) {
  return text.replace(
    /\b(?:an|a|the|i|please|me|my|for|of|it|that|is|this|and|with|to|some|just|really|routine|routines|session|workout|sequence|program|programme|script|plan|pattern|mode|style|experience|version|thanks|thank you|lasting|long|something|called|can you|make|give|run|using|use|include|keep|throughout|entire|whole|during|minutes long)\b/g,
    ' ',
  )
}

export function readStyle(text: string) {
  let style: Style | undefined,
    pace: number | undefined,
    paceWord = '',
    styleWord = ''
  const remaining = text
    .replace(/\b(?:tantal[ia]z\w*|tant[ai]l[ia]?z\w*)\b/g, 'tantalizing')
    .replace(/\b(?:edgin|edgeing)\b/g, 'edging')
    .replace(pattern, (word) => {
      const match = words.get(word)!
      if (typeof match === 'number') {
        check(!pace || pace === match, 'Choose one pace or give a numeric speed range.')
        pace = match
        paceWord = word
      } else {
        // A descriptive word like "smooth" can accompany a more precise
        // pattern. Two different main patterns still need clarification.
        const descriptive = ['Edging', 'Drift', 'Tease', 'Heartbeat', 'Plateau']
        if (style && descriptive.includes(style) && match === 'Smooth') return ' ; '
        check(
          !style || style === match || (style === 'Smooth' && descriptive.includes(match)),
          'Choose one pattern, or pair it with a pace such as “slow edging”.',
        )
        style = match
        styleWord = word
      }
      return ' ; '
    })
  return { remaining, style, pace, paceWord, styleWord }
}

export const variablePattern = (style: string) =>
  ['Edging', 'Rise', 'Fall', 'Pyramid', 'Plateau', 'Heartbeat', 'Drift', 'Tease'].includes(style)

export function shapePattern(moving: Phase[], recipe: Recipe, low?: number, high?: number) {
  const style = recipe.style
  if (!variablePattern(style)) return
  const count = moving.length
  check(count > 1, 'Choose at least two moving phases for this pattern.')
  check(
    !['Pyramid', 'Plateau'].includes(style) || count >= 3,
    'Choose at least three moving phases for a plateau or roller coaster.',
  )
  const top = high ?? recipe.peak
  const floor = low ?? Math.max(1, Math.round(top * 0.35))
  moving.forEach((s, i) => {
    if (style === 'Heartbeat' || style === 'Drift') {
      s.shape = style
      s.level = top
    } else if (style === 'Plateau') {
      s.shape = i === 0 ? 'Rise' : i === count - 1 ? 'Fall' : 'Steady'
      s.level = top
    } else if (style === 'Edging' || style === 'Tease') {
      // A shared peak keeps each rise and fall connected. For an odd count,
      // finish the final unpaired phase with low, steady movement.
      const tail = i === count - 1 && i % 2 === 0
      s.shape = tail ? 'Steady' : i % 2 ? 'Fall' : 'Rise'
      s.level = tail ? floor : top
    } else {
      const f = i / (count - 1)
      const apex = Math.floor(count / 2)
      const fraction =
        style === 'Pyramid'
          ? i <= apex
            ? i / apex
            : (count - 1 - i) / (count - 1 - apex)
          : style === 'Rise'
            ? f
            : 1 - f
      s.shape = 'Steady'
      s.level = Math.round(floor + (top - floor) * fraction)
    }
  })
}
