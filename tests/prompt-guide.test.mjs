import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, compile, duration, validate, sample } from '../src/engine.ts'
import { readPlan } from '../src/sync.ts'
import { initialRecipe } from '../src/recipes.ts'
import { parseGlidePrompt, glidePromptDraft } from '../src/glidePrompt.ts'
import { parseUltraPrompt, ultraPromptDraft } from '../src/ultraPrompt.ts'
import { promptGuide } from '../src/promptGuide.ts'

const draft = (text, limits = defaults, seed = 7) =>
  ultraPromptDraft(
    parseUltraPrompt(text, initialRecipe('ultra', limits.minutes), limits),
    limits,
    seed,
  )

for (const model of ['ultra', 'glide'])
  test(model + ' guide phrases and alternate wordings all generate valid projects', () => {
    const entries = promptGuide(model, defaults)
    assert.ok(entries.length >= 20)
    assert.equal(new Set(entries.map((e) => e.prompt)).size, entries.length)
    for (const entry of entries) {
      for (const phrase of [entry.prompt, ...(entry.aliases ?? '').split(', ').filter(Boolean)]) {
        const plan =
          model === 'ultra'
            ? draft(phrase)
            : glidePromptDraft(
                parseGlidePrompt(phrase, initialRecipe('glide', 30), 40),
                defaults,
                10,
              )
        assert.equal(plan.forModel, model, phrase)
        assert.equal(
          plan.phases.some((s) => (model === 'ultra' ? s.valve : s.travel)),
          false,
          phrase,
        )
        const { actions } = compile(plan, defaults, model)
        assert.equal(actions.at(-1).at, duration(plan), phrase)
      }
    }
  })

test('Ultra preserves legacy input, separates named speed from travel, and honors the user cap', () => {
  const legacy = draft('8 min, 5 phases, smooth, 50% with breaks')
  assert.equal(legacy.phases.length, 5)
  assert.equal(duration(legacy), 480000)
  assert.ok(legacy.phases.some((s) => s.shape === 'Break'))
  assert.ok(legacy.phases.every((s) => s.level <= 50 && !s.fixedSpeed))
  const max = draft('full travel, max speed, 4 minutes')
  assert.ok(
    max.phases.every(
      (s) => s.fixedSpeed && s.level === 40 && s.travel.low === 15 && s.travel.high === 85,
    ),
  )
  const high = draft('high travel, min speed 20%, high speed 35%, smooth')
  assert.ok(high.phases.every((s) => s.travel.low === 50 && s.travel.high === 85 && s.level === 35))
  assert.throws(() => compile(draft('speed 41%'), defaults, 'ultra'), /speed limit/)
  assert.throws(() => compile(high, { ...defaults, high: 80 }, 'ultra'), /Travel/)
})

test('Ultra timed holds preserve the clock, last position, and alternating regions across variations', () => {
  const raw =
    'six minutes, 6 phases, speed 20–35%, alternate low and high, 10 second breaks every two phases'
  for (let seed = 0; seed < 20; seed++) {
    const p = draft(raw, defaults, seed)
    assert.equal(duration(p), 360000)
    assert.deepEqual(
      p.phases.map((s) => s.travel?.low ?? null),
      [15, 50, null, 15, 50, null, 15, 50],
    )
    const { actions } = compile(p, defaults, 'ultra')
    let cursor = 0
    for (const s of p.phases) {
      if (s.shape === 'Break') {
        assert.equal(s.secs, 10)
        assert.equal(sample(actions, cursor).pos, sample(actions, cursor + 10000).pos)
      }
      cursor += s.secs * 1000
    }
    actions.slice(1).forEach(({ at, pos }, i) => {
      const dt = at - actions[i].at
      assert.ok(dt >= 70)
      assert.ok(pos >= 15 && pos <= 85)
      assert.ok(Math.abs(pos - actions[i].pos) * 1000 <= dt * 4 * 35)
    })
  }
})

test('Ultra custom bounds and speed rules survive Studio, save, import and incompatible model checks', () => {
  const p = draft('travel 25% to 65%, 15–35% speed, intervals')
  const project = readPlan('test.pulse.json', JSON.stringify(p))
  assert.deepEqual(project.ultraRules, { low: 25, high: 65, minSpeed: 15, maxSpeed: 35 })
  const { actions } = compile(project, defaults, 'ultra')
  assert.ok(actions.every((a) => a.pos >= 25 && a.pos <= 65))
  assert.throws(() => compile(project, defaults, 'glide'))
  assert.throws(() => validate({ ...project, ultraRules: { low: 25 } }))
  assert.throws(() => validate({ ...project, ultraRules: { minSpeed: 35, maxSpeed: 15 } }))
  assert.throws(() => validate({ ...project, ultraRules: { plusRun: 3 } }))
  project.phases[0].level = 36
  assert.throws(() => validate(project), /prompt speed/)
  project.phases[0].level = 30
  project.phases[0].travel.low = 20
  assert.throws(() => validate(project), /prompt travel/)
})

test('Ultra ramps, reversed travel and random variations keep their requested order and endpoints', () => {
  const up = draft(
    'gradually increase speed from 15% to max speed, 6 phases, alternate high and low',
  )
  assert.deepEqual(
    up.phases.map((s) => s.level),
    [15, 20, 25, 30, 35, 40],
  )
  assert.equal(up.phases[0].travel.low, 50)
  const down = draft('slow down, 15–40% speed, 6 phases')
  assert.deepEqual(
    down.phases.map((s) => s.level),
    [40, 35, 30, 25, 20, 15],
  )
  const random = (seed) =>
    draft('random travel, 12 phases, no breaks', defaults, seed).phases.map((s) => s.travel)
  assert.deepEqual(random(4), random(4))
  assert.notDeepEqual(random(4), random(7912))
  assert.ok(random(4).every((t) => t.high <= 85 && t.low >= 15))
})

test('Ultra rejects unsafe or ambiguous phrases instead of partially applying them', () => {
  for (const raw of [
    'speed 25%, max suction',
    'speed 25%, stroke plus x3',
    'full, no more than 3',
    'speed 20%, travel 0-100%',
    'travel 25–30%',
    'travel 70–40%',
    'alternate low',
    'low and high',
    '2 phases, 10 s breaks every 3 phases',
    '1 min, 6 phases, 40 s breaks every 2 phases',
    '4 min, 10 s rests, no breaks',
    'min speed 50%, high speed 30%',
    'smooth, do not exceed 60 mm',
    'ramp up, steady',
    'speed 30%, 20%',
    '1 min, 4 phases, mystery',
  ]) {
    assert.throws(() => draft(raw), undefined, raw)
  }
})
