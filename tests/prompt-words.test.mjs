import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, compile, duration, validate } from '../src/engine.ts'
import { initialRecipe } from '../src/recipes.ts'
import { parseGlidePrompt, glidePromptDraft } from '../src/glidePrompt.ts'
import { parseUltraPrompt, ultraPromptDraft } from '../src/ultraPrompt.ts'
import { readPlan } from '../src/sync.ts'
import { patterns, paces } from '../src/promptWords.ts'
import { valveWindows } from '../src/glide.ts'

const limits = { ...defaults, speed: 100, low: 0, high: 100 }
const parse = (text, model = 'ultra', l = limits) =>
  model === 'ultra'
    ? parseUltraPrompt(text, initialRecipe(model, 30), l)
    : parseGlidePrompt(text, initialRecipe(model, 30), l.speed)
const example = '5 minute edging routine, no breaks, min speed 50%'

test('screenshot request generates four connected builds and slowdowns in five minutes', () => {
  const spec = parse(example)
  assert.equal(spec.recipe.style, 'Edging')
  assert.equal(spec.recipe.breaks, false)
  assert.equal(spec.rules.minSpeed, 50)
  assert.equal(spec.rules.maxSpeed, 100)
  for (let seed = 0; seed < 100; seed++) {
    const p = ultraPromptDraft(spec, limits, seed)
    assert.equal(duration(p), 300000)
    assert.deepEqual(
      p.phases.map((s) => s.shape),
      Array(4).fill(['Rise', 'Fall']).flat(),
    )
    const { actions } = compile(p, limits, 'ultra')
    assert.equal(actions.at(-1).at, 300000)
    for (let i = 1; i < actions.length; i++) {
      const dt = actions[i].at - actions[i - 1].at
      const rate = (Math.abs(actions[i].pos - actions[i - 1].pos) * 250) / dt
      assert.ok(dt >= 70)
      assert.ok(rate >= 50 && rate <= 100)
    }
  }
  const p = ultraPromptDraft(spec, limits, 1)
  const q = readPlan('roundtrip.pulse.json', JSON.stringify(p))
  assert.deepEqual(compile(p, limits, 'ultra'), compile(q, limits, 'ultra'))
  assert.throws(() => validate({ ...p, ultraRules: { fitFloor: true } }))
  assert.throws(() => parse(example, 'ultra', defaults), /minimum speed/)
})

test('short and changing travel cannot exceed a speed ceiling or leave the allowed positions', () => {
  for (const width of [10, 15, 20, 25, 33, 50, 65, 80, 100]) {
    for (const speed of [15, 33, 60, 80, 100]) {
      const l = { ...limits, speed, low: 0, high: width }
      const p = ultraPromptDraft(
        parse('1 minute edging workout, 6 phases, min speed 10%, no pauses', 'ultra', l),
        l,
        106,
      )
      const { actions } = compile(p, l, 'ultra')
      assert.equal(actions.at(-1).at, 60000)
      actions.slice(1).forEach((a, i) => {
        const dt = a.at - actions[i].at
        assert.ok(dt >= 70 && a.pos >= 0 && a.pos <= width)
        assert.ok(Math.abs(a.pos - actions[i].pos) * 250 <= speed * dt)
      })
    }
  }
})

for (const model of ['glide', 'ultra']) {
  test(model + ' vocabulary is composable and keeps numerical settings', () => {
    for (const entry of patterns) {
      for (const word of entry.phrases) {
        const spec = parse(
          'Please create a five-minute ' +
            word +
            ' routine, no stops, min speed 30%, max speed 70%'.replace(
              'min speed 30%',
              'min speed ' + (entry.style === 'Steady' ? 70 : 30) + '%',
            ),
          model,
        )
        assert.equal(spec.recipe.style, entry.style, word)
        assert.equal(spec.recipe.minutes, 5, word)
        assert.equal(spec.recipe.breaks, false, word)
        assert.equal(spec.rules.maxSpeed, 70, word)
      }
    }
    for (const entry of paces) {
      for (const word of entry.phrases) {
        const spec = parse('Make me a ' + word + ' edging workout with no breaks', model)
        assert.equal(spec.recipe.peak, entry.peak, word)
        assert.equal(spec.recipe.style, 'Edging', word)
      }
    }
    assert.equal(parse('fast edging, 30% of limit', model).recipe.peak, 30)
    assert.equal(
      parse('slow edging with a minimum speed of fifty percent', model).rules.minSpeed,
      50,
    )
    for (const phrase of [
      "Could you make me a 5-minute edging session without any pauses, don't go below 50%?",
      'I would like a five minute edge training workout with no stops & a minimum speed of fifty percent',
      'Please generate a smooth edging routine for 5 mins w/o breaks, speed floor 50%',
      'a five-minute build and back off sequence, 50% minimum, keep it moving',
    ]) {
      const spec = parse(phrase, model)
      assert.equal(spec.recipe.style, 'Edging')
      assert.equal(spec.rules.minSpeed, 50)
      assert.equal(spec.recipe.breaks, false)
      assert.equal(spec.recipe.minutes, 5)
    }
  })
  test(model + ' rejects unbound limits and conflicting commands', () => {
    for (const text of [
      'edging, with rests and no breaks',
      'fast and very slow edging',
      'no edging',
      'do not use max speed',
      'edging speed 60%',
      'roller coaster, 2 phases',
      'routine',
      'edging never more than 7 unknown',
      'edging min speed 60% max speed 20%',
      '5 minute mystery setting',
      '5 minute no speed 50%',
    ]) {
      assert.throws(
        () => {
          const spec = parse(text, model)
          if (model === 'ultra') ultraPromptDraft(spec, limits, 1)
          else glidePromptDraft(spec, limits, 1)
        },
        undefined,
        text,
      )
    }
  })
}
test('Glide patterns change motor speed independently of pulse rules', () => {
  const motor = glidePromptDraft(parse(example, 'glide'), limits, 2)
  assert.equal(valveWindows(motor).length, 0)
  const p = glidePromptDraft(
    parse(example + ', alternate max suction and stroke+ x2, no more than 3 in a row', 'glide'),
    limits,
    2,
  )
  assert.equal(p.glideRules.plusRun, 3)
  assert.ok(valveWindows(p).some((w) => w.side === 'plus'))
  assert.equal(p.phases[0].shape, 'Rise')
  assert.equal(p.phases[1].shape, 'Fall')
})
