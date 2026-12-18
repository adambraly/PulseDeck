import { modifiers, endings } from './behaviors.ts'
import { patterns, paces, continuousWords, restWords } from './promptWords.ts'
import type { Limits } from './engine.ts'
export type GuideEntry = {
  topic: string
  prompt: string
  meaning: string
  shortcut?: string
  aliases?: string
}
export function promptGuide(model: 'ultra' | 'glide', limits: Limits): GuideEntry[] {
  const glide = model === 'glide'
  const { speed, low, high } = limits
  const upper = Math.max(5, Math.min(35, speed))
  const lower = Math.min(20, Math.max(5, Math.floor(upper * 0.6)))
  const band = lower < upper ? lower + '–' + upper + '% speed' : 'speed ' + upper + '%'
  const range = high - low >= 30 ? low + 5 + '–' + (high - 5) + '%' : low + '–' + high + '%'
  const examples: GuideEntry[] = glide
    ? [
        {
          topic: 'Examples',
          prompt: '4 min, smooth, motor only, no breaks',
          meaning: 'Vary the motor speed with both valves closed.',
        },
        {
          topic: 'Examples',
          prompt: '5 min, smooth, alternate Stroke − ×5 and Stroke + ×2, no more than 3 in a row',
          meaning:
            'Alternate five minus pulses with two plus pulses. Cap consecutive plus pulses at three.',
          shortcut: 'Alternating groups',
        },
        {
          topic: 'Examples',
          prompt: '4 min, ' + band + ', intervals, motor only, no breaks',
          meaning: 'Switch between slower and faster motion with both valves closed.',
          shortcut: 'Speed range',
        },
      ]
    : [
        {
          topic: 'Examples',
          prompt: '5 min, 6 phases, smooth, alternate low and high, 60%, no breaks',
          meaning: 'Switch between the lower and upper parts of your travel range.',
          shortcut: 'Alternate travel',
        },
        {
          topic: 'Examples',
          prompt: '4 min, ' + band + ', travel ' + range + ', smooth',
          meaning: 'Set speed and travel independently. Both use percentages.',
          shortcut: 'Custom range',
        },
        {
          topic: 'Examples',
          prompt: '6 min, 6 phases, middle, 10 s breaks every 2 phases',
          meaning:
            'Insert two ten-second holds between six moving phases. The holds count toward the six minutes.',
          shortcut: 'Timed holds',
        },
      ]
  const common: GuideEntry[] = [
    {
      topic: 'Timing',
      prompt: '5 minutes, 8 phases',
      meaning:
        'Choose a duration in whole minutes and a phase count. Leave out the count for an automatic split.',
      aliases: '5 min, 8 parts, 8 blocks',
    },
    {
      topic: 'Timing',
      prompt: 'with breaks',
      meaning: glide
        ? 'Allow motor rests with both valves closed.'
        : 'Allow holds at the last position.',
      aliases: restWords.slice(1).join(', '),
    },
    {
      topic: 'Timing',
      prompt: 'no breaks',
      meaning: 'Keep the moving phases together without scheduled rests.',
      aliases: continuousWords.slice(1).join(', '),
    },
    {
      topic: 'Speed',
      prompt: '60%',
      meaning:
        'Use up to 60% of your ' +
        speed +
        '% speed limit, or ' +
        Number((speed * 0.6).toFixed(2)) +
        '% of full speed.',
      aliases: '60% of limit',
    },
    {
      topic: 'Speed',
      prompt: 'speed ' + upper + '%',
      meaning:
        'Set a fixed target as a percentage of full script speed. It stays fixed if your limit changes.',
    },
    {
      topic: 'Speed',
      prompt: 'Max speed',
      meaning: 'Use your current ' + speed + '% speed limit. The prompt cannot raise that limit.',
      aliases: 'full speed, fastest',
      shortcut: 'Max speed',
    },
    {
      topic: 'Speed',
      prompt: 'min speed 20%, max speed 35%',
      meaning:
        'Set the low and high speed targets for motion. A draft over your limit stays in preview.',
      aliases: '20–35% speed',
    },
    ...patterns.map(({ phrases, meaning }) => ({
      topic: 'Patterns',
      prompt: phrases[0],
      meaning,
      aliases: phrases.slice(1).join(', '),
    })),
    ...modifiers.map(({ phrases, meaning }) => ({
      topic: 'Modifiers',
      prompt: phrases[0],
      meaning,
      aliases: phrases.slice(1).join(', '),
    })),
    {
      topic: 'Ending',
      prompt: endings[0],
      aliases: endings.slice(1).join(', '),
      meaning:
        'Use the last 10% at your speed limit or a lower requested target. ' +
        (glide
          ? 'Both valves stay closed for the finish.'
          : 'Use full permitted travel unless you select a narrower range.') +
        ' Try “30 second finisher” for a specific duration.',
    },
    ...paces.map(({ phrases, peak }) => ({
      topic: 'Pace',
      prompt: phrases[0],
      meaning:
        'Use up to ' +
        peak +
        '% of your speed limit (' +
        Number(((speed * peak) / 100).toFixed(2)) +
        '% at your current limit). Explicit speed numbers take priority.',
      aliases: phrases.slice(1).join(', '),
    })),
  ]
  const specific: GuideEntry[] = glide
    ? [
        {
          topic: 'Valves',
          prompt: 'motor only',
          meaning: 'Keep both valves closed.',
          aliases: 'speed only, valves off, no suction',
        },
        {
          topic: 'Valves',
          prompt: 'Stroke − ×3',
          meaning: 'Request one group of three minus pulses. A count on one direction runs once.',
          aliases: 'stroke minus three times',
        },
        {
          topic: 'Valves',
          prompt: 'Stroke + ×2',
          meaning: 'Request two plus pulses.',
          aliases: 'a couple of stroke plus',
        },
        {
          topic: 'Valves',
          prompt: 'more suction',
          meaning: 'Use the Stroke − valve.',
          aliases: 'increase suction',
        },
        {
          topic: 'Valves',
          prompt: 'less suction',
          meaning: 'Use the Stroke + valve.',
          aliases: 'reduce suction',
        },
        {
          topic: 'Valves',
          prompt: 'Max suction',
          meaning: 'Request five Stroke − pulses. VacuGlide does not report pressure.',
          aliases: 'full minus suction',
          shortcut: 'Max suction',
        },
        {
          topic: 'Valves',
          prompt: 'alternating',
          meaning:
            'Use both directions and motor-only phases. Name both counts to alternate exact groups.',
        },
        {
          topic: 'Timing',
          prompt: 'stroke minus, 300 ms every 5 seconds',
          meaning:
            'Start pulses five seconds apart where they fit. Each pulse opens for 0.3 seconds and closes for 4.7 seconds.',
        },
        {
          topic: 'Timing',
          prompt: 'stroke plus twice, 300 ms, 3 s closed',
          meaning:
            'Wait three seconds after the valve closes. The second opening starts at 3.3 seconds.',
        },
        {
          topic: 'Limits',
          prompt: 'alternate Stroke − ×3 and Stroke + ×2, no more than 3 in a row',
          meaning: 'Limit consecutive plus pulses. A rest alone does not reset the count.',
        },
        {
          topic: 'Limits',
          prompt: '3 min, alternating, Stroke + no more than 3 total',
          meaning: 'Allow at most three plus pulses across the entire session.',
          shortcut: 'Session cap',
        },
      ]
    : [
        { topic: 'Travel', prompt: 'low', meaning: 'Use the lower part of your allowed travel.' },
        {
          topic: 'Travel',
          prompt: 'middle',
          meaning: 'Center movement within your allowed travel.',
        },
        { topic: 'Travel', prompt: 'high', meaning: 'Use the upper part of your allowed travel.' },
        {
          topic: 'Travel',
          prompt: 'full travel',
          meaning: 'Use the entire allowed range, currently ' + low + '–' + high + '%.',
          aliases: 'full range',
        },
        {
          topic: 'Travel',
          prompt: 'travel ' + range,
          meaning:
            'Set two position boundaries at least ten points apart, within your allowed range.',
        },
        {
          topic: 'Travel',
          prompt: 'alternate low and high',
          meaning: 'Switch region after each moving phase. Reverse the words to start high.',
        },
        {
          topic: 'Travel',
          prompt: 'vary travel',
          meaning: 'Cycle through middle, low, full, high and full travel.',
        },
        {
          topic: 'Travel',
          prompt: 'random travel',
          meaning: 'Shuffle the region choices for each new variation.',
          shortcut: 'Random travel',
        },
        {
          topic: 'Timing',
          prompt: '6 phases, 5 s breaks every 2 phases',
          meaning: 'Add a five-second hold after every two moves, except at the end.',
        },
      ]
  const edging = {
    topic: 'Examples',
    prompt:
      '5 minute edging routine, no breaks' +
      (speed > 5 ? ', min speed ' + Math.floor(speed / 2) + '%' : ''),
    meaning: 'Build speed, ease back and repeat for five minutes without scheduled stops.',
    shortcut: 'Edging',
  }
  const combined = {
    topic: 'Examples',
    prompt: '5 minutes, heartbeat with shorter recoveries, no breaks, 30 second finisher',
    meaning:
      'Pair speed pulses, shorten the slower intervals and reserve the last 30 seconds for a steady finish.',
  }
  return [edging, ...examples, combined, ...common, ...specific]
}
