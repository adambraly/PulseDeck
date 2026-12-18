import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, defaults, duration, phase, validate } from '../src/engine.ts'
import { compatible } from '../src/profiles.ts'
import { valveWindows } from '../src/glide.ts'
import { readPlan } from '../src/sync.ts'
import { fromInches } from '../src/pressure.ts'
import { starterPlans, initialRecipe, phaseCount, motorDraft, glideCopy } from '../src/recipes.ts'

const models = ['ultra', 'glide', 'pump']
test('each model has a distinct set of four compatible, editable starters', () => {
  const ids = new Set()
  const limits = { ...defaults, low: 25, high: 65, speed: 32, vacuum: fromInches(0.5) }
  for (const model of models) {
    const starters = starterPlans(model, limits)
    assert.equal(starters.length, 4)
    for (const p of starters) {
      ids.add(p.id)
      validate(p)
      assert.ok(duration(p) > 0)
      const loaded = readPlan('test.pulse.json', JSON.stringify(p))
      assert.deepEqual(loaded.phases, p.phases)
      assert.equal(loaded.forModel, model)
      for (const other of models) assert.equal(compatible(loaded, other), other === model)
      const data = compile(loaded, limits, model)
      if (model === 'pump') {
        assert.equal(data.exercises.at(-1).type, 'REST')
        assert.ok(
          data.exercises.every((x) => x.type === 'REST' || x.vacuumKpa === -fromInches(0.5)),
        )
        assert.throws(() => compile(loaded, defaults, 'pump'), /vacuum/)
      } else {
        assert.equal(data.actions.at(-1).at, duration(p))
        if (model === 'ultra') assert.ok(data.actions.every((a) => a.pos >= 25 && a.pos <= 65))
      }
    }
  }
  assert.equal(ids.size, 12)
})
test('Glide example separates timed movement, rests and closed-valve movement', () => {
  const [mix, minus, plus, motor] = starterPlans('glide', defaults)
  assert.equal(mix.title, 'Valve exchange')
  assert.equal(duration(mix), 180000)
  assert.equal(mix.phases.length, 8)
  assert.ok(mix.phases.every((s) => s.secs <= 30))
  assert.ok(mix.phases.some((s) => s.shape === 'Break' && !s.valve))
  assert.ok(mix.phases.some((s) => s.shape !== 'Break' && !s.valve))
  assert.deepEqual(new Set(valveWindows(mix).map((w) => w.side)), new Set(['minus', 'plus']))
  assert.deepEqual(new Set(valveWindows(minus).map((w) => w.side)), new Set(['minus']))
  assert.deepEqual(new Set(valveWindows(plus).map((w) => w.side)), new Set(['plus']))
  assert.deepEqual(valveWindows(motor), [])
})
test('draft defaults use travel changes on Ultra and short valve phases on Glide', () => {
  for (const model of ['ultra', 'glide']) {
    for (const minutes of [1, 4, 12, 30, 60, 120]) {
      for (const seed of [0, 1, 707]) {
        const recipe = { ...initialRecipe(model, 120), minutes, count: phaseCount(model, minutes) }
        const p = motorDraft(model, defaults, recipe, seed)
        assert.equal(duration(p), minutes * 60000)
        assert.equal(p.phases.length, recipe.count)
        assert.ok(p.phases.every((s) => s.level <= recipe.peak && s.secs >= 3))
        if (model === 'glide') {
          assert.ok(valveWindows(p).length >= 2)
          assert.ok(p.phases.every((s) => !s.travel && (s.shape !== 'Break' || !s.valve)))
          if (minutes <= 30) assert.ok(p.phases.every((s) => s.secs < 45))
        } else {
          assert.equal(valveWindows(p).length, 0)
          assert.ok(p.phases.some((s) => s.travel))
        }
      }
    }
  }
})
test('Glide conversion keeps Mirage intact, preserves rests and total time and fits full valve openings', () => {
  const original = {
    id: 'legacy',
    title: 'Mirage',
    theme: 2,
    phases: [
      phase('Warm up', 159, 57, 'Rise'),
      phase('Rest', 12, 0, 'Break'),
      phase('Cool down', 159, 40, 'Fall'),
    ],
  }
  const before = structuredClone(original)
  const copy = glideCopy(original)
  assert.deepEqual(original, before)
  assert.notEqual(copy.id, before.id)
  assert.equal(copy.title, 'Mirage · Glide')
  assert.equal(duration(copy), duration(original))
  const rest = copy.phases.findIndex((s) => s.shape === 'Break')
  assert.equal(
    copy.phases.slice(0, rest).reduce((n, s) => n + s.secs, 0),
    159,
  )
  assert.equal(copy.phases[rest].secs, 12)
  assert.ok(copy.phases.every((s) => s.secs <= 30))
  assert.ok(valveWindows(copy).every((w) => w.end <= 159000 || w.start >= 171000))
  assert.throws(() => glideCopy(copy))
  const crowded = {
    ...original,
    phases: Array.from({ length: 100 }, () => phase('Long', 90, 60, 'Steady')),
  }
  assert.equal(glideCopy(crowded).phases.length, 100)
})
test('generator respects manual speed-only selection, explicit directions, region and phase count', () => {
  for (const valve of ['closed', 'minus', 'plus']) {
    const opts = { ...initialRecipe('glide', 30), minutes: 12, count: 6, valve, gap: 10 }
    const p = motorDraft('glide', defaults, opts, 56)
    assert.equal(p.phases.length, 6)
    assert.equal(duration(p), 720000)
    assert.deepEqual(
      new Set(valveWindows(p).map((w) => w.side)),
      new Set(valve === 'closed' ? [] : [valve]),
    )
  }
  const ultra = motorDraft('ultra', defaults, { ...initialRecipe('ultra', 30), region: 'low' }, 7)
  assert.ok(
    ultra.phases.every((s) => s.shape === 'Break' || (s.travel.low === 15 && s.travel.high === 50)),
  )
})
