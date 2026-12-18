import { test } from 'node:test'
import assert from 'node:assert/strict'
import { compile, defaults, duration, phase, validate } from '../src/engine.ts'
import { valveWindows, pulseCount, strokeBudget } from '../src/glide.ts'
import { initialRecipe } from '../src/recipes.ts'
import { parseGlidePrompt, glidePromptDraft } from '../src/glidePrompt.ts'
import { readPlan } from '../src/sync.ts'

const example =
  '5 minutes alternating from full minus suction to a couple of stroke+  (no more than 3) because it will slide off. Min speed 50%, high speed 100%. Tantilzing'
const limits = { ...defaults, speed: 100 }
const parse = (raw, cap = 100) => parseGlidePrompt(raw, initialRecipe('glide', 30), cap)
const draft = (raw, seed = 10, cap = 100) =>
  glidePromptDraft(parse(raw, cap), { ...limits, speed: cap }, seed)
const count = (plan, side) => valveWindows(plan).filter((w) => w.side === side).length
const speeds = (plan, cap = 100) => {
  const { actions } = compile(plan, { ...limits, speed: cap }, 'glide')
  assert.equal(actions.at(-1).at, duration(plan))
  return actions.slice(1).map(({ at, pos }, i) => {
    assert.ok(Number.isInteger(pos) && pos >= 0 && pos <= 100)
    assert.ok(at > actions[i].at)
    return (Math.abs(pos - actions[i].pos) * 1000) / (6 * (at - actions[i].at))
  })
}

test('the five-minute example keeps the requested speed band, alternating counts and a separate maximum', () => {
  for (let seed = 0; seed < 40; seed++) {
    const p = draft(example, seed)
    assert.equal(duration(p), 300000)
    assert.equal(p.phases.length, 13)
    assert.equal(parse(example).recipe.style, 'Smooth')
    assert.deepEqual(p.glideRules, { minSpeed: 50, maxSpeed: 100, minusRun: 5, plusRun: 3 })
    assert.equal(count(p, 'minus'), 35)
    assert.equal(count(p, 'plus'), 12)
    p.phases.forEach(({ secs, valve }, i) => {
      assert.equal(valve.side, i % 2 ? 'plus' : 'minus')
      assert.equal(valve.openMs, 300)
      assert.equal(valve.closedSecs, 3)
      assert.equal(pulseCount(secs, valve), i % 2 ? 2 : 5)
    })
    const actual = speeds(p)
    assert.equal(Math.min(...actual), 50)
    assert.equal(Math.max(...actual), 100)
  }
})
test('max speed resolves against the cap, absolute speed never scales it and a bare percent retains the relative option', () => {
  for (const cap of [5, 20, 31, 40, 50, 72, 97, 100]) {
    const p = draft('max speed', 1, cap)
    assert.equal(p.glideRules.maxSpeed, cap)
    assert.equal(valveWindows(p).length, 0)
    assert.ok(speeds(p, cap).every((speed) => speed <= cap && speed > cap - 1.5))
  }
  const absolute = draft('min speed fifty percent, high speed one hundred percent', 1, 40)
  assert.equal(absolute.glideRules.maxSpeed, 100)
  assert.throws(() => compile(absolute, defaults, 'glide'), /40% speed limit/)
  assert.equal(parse('4 min, alternating, 60%, breaks', 40).recipe.peak, 60)
  for (const raw of [
    'speed 20–35%',
    'between 20% and 35% speed',
    '20% min speed, 35% max speed',
    'min speed 20, peak speed 35',
  ]) {
    const actual = speeds(draft(raw), 40)
    assert.ok(actual.every((v) => v >= 20 && v <= 35))
  }
  assert.ok(speeds(draft('100% speed, with breaks')).includes(0))
})
test('max suction alone requests one finite minus group and reversing the directions changes the first group', () => {
  for (const text of [
    'max suction',
    'full minus suction',
    'maximum vacuum',
    'stroke minus times five',
    'Stroke − ×5',
    '5 stroke-',
  ]) {
    const p = draft(text)
    assert.equal(count(p, 'minus'), 5)
    assert.equal(count(p, 'plus'), 0)
    assert.equal(p.glideRules.minusTotal, 5)
  }
  const p = draft('Five minutes, alternate less suction twice and more suction five times')
  assert.equal(p.phases[0].valve.side, 'plus')
  assert.equal(p.phases[1].valve.side, 'minus')
  assert.equal(count(draft('max speed, no suction'), 'minus'), 0)
  assert.equal(count(draft('max speed plus max suction'), 'plus'), 0)
  assert.equal(count(draft('stroke+ x3 max speed'), 'plus'), 3)
  assert.equal(parse('fastest', 31).rules.maxSpeed, 31)
})
test('spoken caps, count words, alternative notation and total limits retain their scope', () => {
  for (const raw of [
    'no more than you know, stroke plus times three at any given time',
    'at most 3 consecutive stroke+',
    'stroke plus no more than three times in a row',
    'cap stroke plus at three',
    'stroke+ x3 max',
    'stroke+ 3x',
    'no more than 3x stroke+ at a time',
    'up to three times stroke plus per group',
  ]) {
    const p = draft('max suction, ' + raw)
    assert.equal(p.glideRules.plusRun, 3, raw)
    assert.ok(count(p, 'plus') > 3, raw)
    assert.ok(p.phases.every((s) => s.valve?.side !== 'plus' || pulseCount(s.secs, s.valve) <= 3))
  }
  for (const raw of [
    'no more than three Stroke + total',
    'max 3 stroke plus for the whole session',
    'stroke+ x2, no more than 3 total',
  ]) {
    const p = draft('5 min, alternating, max suction, ' + raw)
    assert.equal(p.glideRules.plusTotal, 3, raw)
    assert.equal(count(p, 'plus'), 3)
  }
  const p = draft('alternating from max suction to a couple of Stroke+ pulses up to 3 at a time')
  assert.equal(p.phases[1].valve.maxPulses, 2)
  assert.equal(p.glideRules.plusRun, 3)
})
test('timed openings use whole pulses and never extend beyond the requested phase', () => {
  const p = draft('2 minutes, 4 phases, no rests, stroke minus 300 ms every 5 seconds')
  assert.deepEqual(
    valveWindows(p).map((w) => w.start),
    Array.from({ length: 24 }, (_, i) => i * 5000),
  )
  for (const s of p.phases) {
    assert.equal(s.valve.openMs, 300)
    assert.equal(s.valve.closedSecs, 4.7)
  }
  const q = draft('3 min, stroke plus twice, 400 ms openings, 5 seconds closed')
  assert.deepEqual(
    valveWindows(q).map((w) => [w.start, w.end]),
    [
      [0, 400],
      [5400, 5800],
    ],
  )
  assert.equal(count(draft('one minute, alternating max suction and stroke+ x2'), 'minus'), 10)
})
test('refuse conflicts, unresolved clauses, excessive widths and groups that do not fit', () => {
  for (const raw of [
    'stroke+ x4 (no more than 3)',
    'min speed 50%, max speed 30%',
    'speed 150%',
    'no stroke plus and stroke+ x2',
    'motor only and max suction',
    'max suction and no more than 3 stroke minus',
    'stroke plus 4000ms',
    '1 min, 20 phases, max suction',
    'speed 30%, no more than 2',
    '3 min, never exceed 10 inHg',
    'max speed, absolutely no more than 7 unknown',
    '1 min, no breaks and with breaks',
    'alternating with no stroke plus',
    'max speed, stroke plus x0',
    'speed 20%, hold suction indefinitely',
    'stroke plus x2.5',
    '3 min no more than 3.5 stroke plus',
    '3 min, max suction, 20 second hold',
  ]) {
    assert.throws(() => draft(raw), undefined, raw)
  }
})
test('save, reimport, reordering and rest insertion preserve the guards', () => {
  const p = draft(example)
  const q = readPlan('glide.pulse.json', JSON.stringify(p))
  assert.deepEqual(q.glideRules, p.glideRules)
  assert.deepEqual(valveWindows(q), valveWindows(p))
  assert.ok(!JSON.stringify(q).includes('slide off'))
  const plus = q.phases[1]
  q.phases = [plus, phase('Rest', 5, 0, 'Break'), plus]
  assert.throws(() => validate(q), /exceeds the prompt limit/)
  q.phases = [plus, p.phases[0], plus]
  validate(q)
  q.phases[0] = { ...plus, level: 45 }
  assert.throws(() => validate(q), /prompt speed/)
  for (const rules of [
    false,
    null,
    { plusRun: -1 },
    { plusRun: 1.5 },
    { plusRun: '4' },
    { plusRuns: 3 },
    { minSpeed: 60, maxSpeed: 10 },
  ]) {
    assert.throws(() => validate({ ...p, glideRules: rules }))
  }
  assert.throws(() => validate({ ...p, forModel: 'ultra' }))
})
test('only confirmed opposite openings replenish the per-run allowance, never the total', () => {
  const b = strokeBudget({ plusRun: 2, plusTotal: 3 })
  assert.ok(b.reserve('plus', 2))
  assert.ok(b.reserve('minus'))
  assert.equal(b.reserve('plus'), false)
  b.confirm('minus')
  assert.ok(b.reserve('plus'))
  b.confirm('minus')
  assert.equal(b.reserve('plus'), false)
})
