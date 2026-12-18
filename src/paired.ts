import {
  check,
  validateDrive,
  type Device,
  type Limits,
  type MotorDrive,
  type Saved,
} from './engine.ts'
import type { Stroke } from './glide.ts'

export type PairModel = 'ultra' | 'glide'
export const pairModels = ['ultra', 'glide'] as const
export type PairLimits = Record<PairModel, Limits>
export type PairTokens = Record<PairModel, string>
export type PairValues = {
  ultra: number
  glide: number
  low: number
  high: number
  seconds: number
}
export type PairPhase = 'idle' | 'starting' | 'running' | 'stopping' | 'fault'
export type PairState = {
  phase: PairPhase
  ultra: Device
  glide: Device
  message: string
  faults: PairModel[]
  values?: PairValues
  since: number
  sequence: number
}
export function pairLimits(data: Saved): PairLimits {
  return { ultra: data.limits, glide: data.glideLimits ?? data.limits }
}
export function initialPair(l: PairLimits): PairValues {
  return {
    ultra: Math.min(20, l.ultra.speed),
    glide: Math.min(20, l.glide.speed),
    low: l.ultra.low,
    high: l.ultra.high,
    seconds: 0,
  }
}
export function pairCommands(v: PairValues, l: PairLimits): Record<PairModel, MotorDrive> {
  check(
    !!v && Object.keys(v).every((k) => ['ultra', 'glide', 'low', 'high', 'seconds'].includes(k)),
    'Invalid paired controls.',
  )
  const ultra = { speed: v.ultra, low: v.low, high: v.high, seconds: v.seconds }
  const glide = { speed: v.glide, low: 0, high: 100, seconds: v.seconds }
  validateDrive(ultra, l.ultra, 'ultra')
  validateDrive(glide, l.glide, 'glide')
  return { ultra, glide }
}
export const pairMaxSeconds = (l: PairLimits) =>
  Math.min(300, l.ultra.minutes * 60, l.glide.minutes * 60)
export const offline = (d: Device) =>
  d.mode === 'UNREACHABLE' || d.mode === 'POWERED_OFF' || d.mode.startsWith('ERROR')
export const motorMoving = (d: Device) => /PLAYING|GO_TO|^MANUAL$/.test(d.mode)

export type Cue = { edge: 'upper' | 'lower' | 'base'; side: Stroke }
export const pairExample =
  'Ultra speed 50%, travel 80–100%, increase suction at the top, decrease suction at the bottom'

// A preview is deliberately separate from PairValues. Cue text is never
// serialized into the paired manual command channel.
export function previewPair(raw: string, limits: PairLimits) {
  check(raw.length > 0 && raw.length <= 600, 'Enter a short description of the two tracks.')
  let text = raw.toLowerCase().replace(/[–—]/g, '-').replace(/\s+/g, ' ').trim()
  const cues: Cue[] = []
  let speed: number | undefined,
    glide: number | undefined,
    low: number | undefined,
    high: number | undefined
  function range(a: number, b: number) {
    check(
      low === undefined && a >= 0 && b <= 100 && b - a >= 10,
      'Choose one travel range at least 10 points wide.',
    )
    low = a
    high = b
  }
  function add(position: string, action: string) {
    const edge = /base/.test(position) ? 'base' : /top|upper/.test(position) ? 'upper' : 'lower'
    check(!cues.some((c) => c.edge === edge), 'Choose one valve action per endpoint.')
    cues.push({ edge, side: /more|increase|minus|−|-$/.test(action) ? 'minus' : 'plus' })
  }
  const position = '(?:top|bottom|base|upper end|lower end)'
  const action = '(?:(?:more|less|increase|decrease) suction|stroke ?(?:minus|plus|[+−-]))'
  const when = '(?:when (?:it is |it.s )?)?at (?:the )?'
  text = text
    .replace(
      new RegExp('\\b(' + action + ') ' + when + '(' + position + ')\\b', 'g'),
      (_, a, p) => {
        add(p, a)
        return ' ; '
      },
    )
    .replace(
      new RegExp('\\b' + when + '(' + position + ')[ ,]+(' + action + ')', 'g'),
      (_, p, a) => {
        add(p, a)
        return ' ; '
      },
    )
    .replace(/\b(?:vacuglide(?: 2)?|glide)(?: motor)?(?: speed)?(?: at)? (\d+)\s*%/g, (_, v) => {
      check(glide === undefined, 'Choose one VacuGlide speed.')
      glide = Number(v)
      return ' ; '
    })
    .replace(
      /\b(?:travel|range|from)(?: range)?(?: from)?\s+(\d+)\s*%?\s*(?:-|to)\s*(\d+)\s*%?/g,
      (_, a, b) => {
        range(+a, +b)
        return ' ; '
      },
    )
    .replace(
      /\b(?:top end|upper band|upper end|low end|lower band|bottom end|full range)\b/g,
      (label) => {
        if (label === 'full range') range(limits.ultra.low, limits.ultra.high)
        else if (/top|upper/.test(label)) range(80, 100)
        else range(0, 20)
        return ' ; '
      },
    )
    .replace(/\b(?:ultra(?: motor)? )?(?:speed |at )?(\d+)\s*%(?: speed)?/g, (_, v) => {
      check(speed === undefined, 'Label the VacuGlide speed separately.')
      speed = +v
      return ' ; '
    })
    .replace(/\b(?:ultra|and|then|with|the|of|range|travel|please)\b|[.,;:]/g, ' ')
    .trim()
  check(!text, 'Clarify “' + text.slice(0, 60) + '”. Use the example wording for this preview.')
  check(speed !== undefined && speed > 0 && speed <= 100, 'Set Ultra speed between 1% and 100%.')
  check(
    glide === undefined || (glide >= 1 && glide <= 100),
    'Set VacuGlide speed between 1% and 100%.',
  )
  check(low !== undefined && high !== undefined, 'Specify travel, for example “travel 20–80%”.')
  const min = low!,
    max = high!,
    rate = speed!
  const leg = Math.max(70, Math.ceil((1000 * (max - min)) / (4 * rate)))
  const issues: string[] = []
  if (min < limits.ultra.low || max > limits.ultra.high || rate > limits.ultra.speed)
    issues.push(
      'Outside Ultra limits of ' +
        limits.ultra.speed +
        '% speed and ' +
        limits.ultra.low +
        '–' +
        limits.ultra.high +
        '% travel.',
    )
  if (glide !== undefined && glide > limits.glide.speed)
    issues.push('Above the VacuGlide limit of ' + limits.glide.speed + '%.')
  if (cues.some((c) => c.edge === 'base') && min !== 0)
    issues.push(
      'This range never reaches the absolute base (0%). The lower turning point is ' + min + '%.',
    )
  const upper = cues.find((c) => c.edge === 'upper')
  const lower = cues.find((c) => c.edge === 'lower' || (min === 0 && c.edge === 'base'))
  if (min === 0 && cues.some((c) => c.edge === 'base') && cues.some((c) => c.edge === 'lower'))
    issues.push('Base and bottom are the same point. Choose one cue.')
  const spacing = leg * (lower && upper ? 1 : 2)
  if ((lower || upper) && spacing <= 300)
    issues.push(
      'A 300 ms pulse leaves no closure gap before the next cue at ' +
        spacing +
        ' ms. Try a slower move or wider range.',
    )
  if (glide === undefined)
    issues.push('VacuGlide speed is unspecified. Add “Glide speed 15%” to set it independently.')
  return { min, max, speed: rate, glide, leg, lower, upper, issues }
}
