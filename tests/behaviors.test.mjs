import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, compile, intensity, validate, duration } from '../src/engine.ts'
import { readPlan } from '../src/sync.ts'
import { patterns, paces, continuousWords, restWords } from '../src/promptWords.ts'
import { endings, modifiers } from '../src/behaviors.ts'
import { initialRecipe } from '../src/recipes.ts'
import { parseUltraPrompt, ultraPromptDraft } from '../src/ultraPrompt.ts'
import { parseGlidePrompt, glidePromptDraft } from '../src/glidePrompt.ts'
import { pulseCount, valveWindows } from '../src/glide.ts'

const full = { ...defaults, speed: 100, low: 0, high: 100 }
function generate(text, model = 'ultra', limits = full, seed = 394) {
  const recipe = initialRecipe(model, 30)
  return model === 'ultra'
    ? ultraPromptDraft(parseUltraPrompt(text, recipe, limits), limits, seed)
    : glidePromptDraft(parseGlidePrompt(text, recipe, limits.speed), limits, seed)
}

for (const model of ['ultra', 'glide']) {
  test(
    model +
      ' equivalent phrases generate identical phases and compiled actions for the same variation',
    () => {
      const groups = [
        ...patterns,
        ...paces,
        ...modifiers,
        { phrases: endings },
        { phrases: continuousWords },
        { phrases: restWords },
      ]
      for (const group of groups) {
        const plan = generate(group.phrases[0], model)
        const expected = compile(plan, full, model)
        for (const phrase of group.phrases.slice(1)) {
          const actual = generate(phrase, model)
          assert.deepEqual(actual.phases, plan.phases, phrase)
          assert.deepEqual(compile(actual, full, model), expected, phrase)
        }
      }
    },
  )
  test(
    model + ' countdown, dips, ending and pace are composable and survive a project round trip',
    () => {
      const text =
        '8 minute heartbeat routine, decreasing recovery, random slowdowns, no breaks, 30–80% speed, finish strong'
      const p = generate(text, model)
      assert.equal(duration(p), 480000)
      assert.ok(!p.phases.some((s) => s.shape === 'Break'))
      const main = p.phases.slice(0, -1)
      assert.equal(main[0].recovery, 0.4)
      assert.equal(main.at(-1).recovery, 0.1)
      assert.ok(main.some((s) => s.dip > 0))
      assert.ok(
        main.every((s, i) => s.shape === 'Heartbeat' && (!i || s.recovery < main[i - 1].recovery)),
      )
      const end = p.phases.at(-1)
      assert.equal(end.name, 'Finisher')
      assert.equal(end.level, 80)
      assert.equal(end.secs, 48)
      assert.equal(end.shape, 'Steady')
      assert.ok(!end.dip && !end.recovery && !end.valve)
      if (model === 'glide') assert.deepEqual(valveWindows(p), [])
      for (const s of p.phases) {
        for (let i = 0; i <= 300; i++) {
          const speed = intensity(s, i / 300, 30)
          assert.ok(speed >= 30 && speed <= 80)
        }
      }
      const q = readPlan('saved.pulse.json', JSON.stringify(p))
      const output = compile(q, full, model)
      assert.deepEqual(output, compile(p, full, model))
      assert.equal(output.actions.at(-1).at, 480000)
      for (const bad of [
        { dip: 0 },
        { dip: '0.5' },
        { recovery: 1 },
        { recovery: NaN },
        { shape: 'Break', dip: 0.4 },
      ]) {
        assert.throws(() => validate({ ...q, phases: [{ ...main[0], ...bad }] }))
      }
    },
  )
  test(model + ' shortens requested stops and keeps a continuous countdown moving', () => {
    const p = generate('10 minutes, countdown with breaks and a 45 second finisher', model)
    const breaks = p.phases.filter((s) => s.shape === 'Break')
    assert.ok(breaks.length > 1)
    assert.ok(breaks.every((s, i) => !i || s.secs < breaks[i - 1].secs))
    assert.equal(duration(p), 600000)
    const continuous = generate('10 minutes, progressively shorter breaks, never let up', model)
    assert.ok(continuous.phases.every((s) => s.shape !== 'Break' && s.recovery > 0))
    assert.equal(duration(continuous), 600000)
  })
  test(model + ' rejects unclear or conflicting instructions without dropping constraints', () => {
    for (const text of [
      'no finisher',
      "don't finish strong",
      '5 minutes, 6 minute finale',
      '1 min 15 phases, 40s finisher',
      'finisher for 10 seconds, finale for 15 seconds',
      'no random slowdowns',
      'never use max speed',
      'heartbeat, speed 55%',
      'plateau, 2 phases',
      'tease, 2 phases',
      'heartbeat with mystery speed',
      'speed 30%, unexpected slowdowns',
      'double beat, no breaks, with rests',
      'countdown, 3 phases with breaks',
    ]) {
      assert.throws(() => generate(text, model), undefined, text)
    }
  })
}
test('Ultra finisher stays inside both settings and prompt limits, with no extra time', () => {
  const l = { ...full, speed: 80, low: 10, high: 90 }
  for (const ending of [
    '45 second finisher',
    '45-second finale',
    'finish strong for 45s',
    'end with a 45 second grand finale',
    'finish with 45 seconds at full speed',
    'max speed for the last 45 seconds',
    'go all out at the end for 45 seconds',
  ]) {
    const p = generate(
      '10 minutes, progressively faster with occasional random slowdowns and a ' + ending,
      'ultra',
      l,
    )
    assert.equal(p.phases.at(-1).secs, 45, ending)
    assert.equal(p.phases.at(-1).level, 80)
    assert.deepEqual(p.phases.at(-1).travel, { low: 10, high: 90 })
    assert.equal(compile(p, l, 'ultra').actions.at(-1).at, 600000)
  }
  const original = generate('5 minute edging routine, no breaks, min speed 50%, finish strong')
  assert.equal(original.phases.at(-1).level, 100)
  assert.deepEqual(original.phases.at(-1).travel, { low: 0, high: 100 })
  const p = generate(
    '5 minutes, staircase, travel 25–65%, max speed 60%, 1 minute finisher',
    'ultra',
    l,
  )
  assert.equal(p.phases.at(-1).secs, 60)
  assert.equal(p.phases.at(-1).level, 60)
  assert.ok(p.phases.every((s) => s.travel.low === 25 && s.travel.high === 65))
  assert.equal(duration(p), 300000)
  const q = generate('5 min, step it up to max speed with a finisher, 25-65% travel', 'ultra', l)
  assert.equal(q.phases.at(-1).level, 80)
  assert.equal(generate('slow, finale', 'ultra', l).phases.at(-1).level, 28)
  assert.equal(generate('50%, finale', 'ultra', l).phases.at(-1).level, 40)
  assert.equal(generate('high travel, finale', 'ultra', l).phases.at(-1).travel.low, 50)
  assert.throws(() => compile(p, { ...l, speed: 55 }, 'ultra'))
  const h = generate('6 min, 6 phases, 10 s holds every 2 phases, 30s finale')
  assert.deepEqual(
    h.phases.map((s) => s.secs),
    [52, 51, 10, 52, 52, 10, 51, 52, 30],
  )
  assert.throws(() => generate('5 minutes, 10 s holds, decreasing recovery'))
})

test('Plateau, step, heartbeat, drift and earlier peaks produce distinct motion', () => {
  const shape = (phrase) => generate('5 minutes, 8 phases, ' + phrase).phases
  assert.deepEqual(
    shape('build and maintain').map((s) => s.shape),
    ['Rise', ...Array(6).fill('Steady'), 'Fall'],
  )
  const staircase = shape('step it up')
  assert.ok(staircase.every((s, i) => !i || s.level > staircase[i - 1].level))
  const beat = shape('double beat')[0]
  const period = 1 / Math.max(1, Math.round((beat.secs * 0.6) / 4))
  const values = [0, 0.15, 0.3, 0.45, 0.6, 0.9].map((f) => Math.round(intensity(beat, f * period)))
  assert.deepEqual(values, [26, 65, 26, 65, 26, 26])
  const drift = shape('unpredictable but smooth')[0]
  const samples = Array.from({ length: 501 }, (_, i) => intensity(drift, i / 500))
  assert.ok(Math.max(...samples) - Math.min(...samples) > 30)
  assert.ok(samples.every((v, i) => !i || Math.abs(v - samples[i - 1]) < 2))
  const rises = shape('back off sooner each time').filter((s) => s.shape === 'Rise')
  assert.equal(rises.length, 4)
  assert.ok(rises.every((s, i) => !i || s.secs < rises[i - 1].secs))
  const shifts = (seed) =>
    generate('plateau with random slowdowns', 'ultra', full, seed).phases.map((s) => s.dip)
  assert.notDeepEqual(shifts(5), shifts(83294))
})

test('Glide time allocation fits whole valve groups before the motor-only finish', () => {
  const p = generate(
    '5 min, tease, alternate max suction and stroke+ x2, no more than 3 in a row, 30s finisher',
    'glide',
  )
  assert.equal(duration(p), 300000)
  assert.ok(!p.phases.at(-1).valve)
  assert.equal(p.glideRules.plusRun, 3)
  for (const [i, s] of p.phases.slice(0, -1).entries()) {
    assert.equal(pulseCount(s.secs, s.valve), i % 2 ? 2 : 5)
  }
  assert.throws(() =>
    generate('1 min, 6 phases, alternate stroke- x5 and stroke+ x3, 30s finisher', 'glide'),
  )
})
