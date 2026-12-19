import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  StrokeBalance,
  allowance,
  defaultValveLimits,
  unitMs,
  programKey,
} from '../src/strokeBalance.ts'
import {
  fitPilot,
  withGlide,
  pilotView,
  newCourse,
  choices,
  pilotProgram,
} from '../src/autopilot.ts'
import { defaults, validateDrive } from '../src/engine.ts'
import { LiveConfirmations, boundsFor } from '../desktop/confirmations.ts'

function charge(ledger, side, ms = 300, t = 100000) {
  const request = ledger.begin(side, ms, false, t)
  assert.ok(request)
  request.finish(ms, true, t + ms)
}
test('each opposite opening offsets one count and only its own duration, across saved runs', () => {
  const ledger = new StrokeBalance()
  for (let i = 0; i < 3; i++) charge(ledger, 'plus')
  assert.equal(ledger.begin('plus', 1), undefined)
  const next = new StrokeBalance(JSON.parse(JSON.stringify(ledger.state)))
  charge(next, 'minus', 100)
  assert.equal(next.state.count, 2)
  assert.equal(next.state.ms, 800)
  assert.equal(allowance(next.state, 'plus').room, 100)
  assert.equal(next.begin('plus', 300), undefined)
  charge(next, 'plus', 100)
  assert.equal(next.state.count, 3)
  assert.equal(next.state.ms, 900)
  charge(next, 'minus', 600)
  assert.equal(next.state.ms, 300)
  assert.equal(next.state.count, 2)
  charge(next, 'plus', 100)
  assert.equal(next.begin('plus', 100), undefined)
})
test('hold renewal cannot extend the time allowance and a zero direction stays disabled', () => {
  const l = new StrokeBalance()
  l.configure({ ...defaultValveLimits, minus: 2, plus: 0 })
  const h = l.begin('minus', 1200, true)
  assert.equal(h.cap, 2 * unitMs)
  assert.equal(l.begin('plus', 1), undefined)
  assert.throws(() => l.configure(defaultValveLimits, true))
  h.finish(600, true)
  h.finish(600, true)
  assert.equal(l.state.count, -1)
  assert.equal(l.begin('minus', 30), undefined)
  assert.equal(l.begin('plus', 30), undefined)
  l.configure({ ...defaultValveLimits, minus: 1 })
  assert.equal(l.state.ms, -600)
  assert.equal(l.begin('minus', 30), undefined)
})
test('uncertainty, interrupted requests and malformed limits fail closed until reset', () => {
  const l = new StrokeBalance()
  charge(l, 'plus')
  const h = l.begin('minus', 300)
  const interrupted = new StrokeBalance(l.state)
  h.finish(300, false)
  for (const x of [interrupted, l]) {
    assert.equal(x.state.count, 1)
    assert.equal(x.state.ms, 300)
    assert.equal(x.begin('plus', 300), undefined)
    assert.equal(x.begin('minus', 300), undefined)
    x.configure(defaultValveLimits, true)
    assert.equal(x.state.count, 0)
    assert.equal(x.state.uncertain, false)
  }
  for (const invalid of [-1, 0.5, Infinity, NaN, 51])
    assert.throws(() => l.configure({ ...defaultValveLimits, plus: invalid }))
})
test('hold, gap and rolling minute caps remain independent even after offsetting and resetting', () => {
  const l = new StrokeBalance()
  l.configure({ ...defaultValveLimits, maxMs: 400, gapMs: 500, perMinute: 2 })
  assert.equal(l.begin('minus', 500), undefined)
  charge(l, 'minus', 300, 100000)
  assert.equal(l.begin('plus', 300, false, 100799), undefined)
  charge(l, 'plus', 300, 100800)
  l.configure(l.state.limits, true)
  assert.equal(l.begin('minus', 300, false, 101600), undefined)
  assert.equal(l.begin('minus', 900, true, 160000).cap, 400)
})
test('all paired coordination modes stay within both motor limits, with no pulses during finisher', () => {
  const c = newCourse(443)
  for (const coordination of choices.coordination) {
    const p = fitPilot(
      {
        glideMin: 15,
        glideMax: 28,
        coordination,
        cadence: 'Frequent',
        direction: 'Both',
        width: 300,
      },
      defaults,
      24,
    )
    const compute = (course, t) =>
      withGlide(pilotView(p, defaults, course, t), 'paired', p, course, t, 100000)
    const a = compute(c, 0)
    assert.ok(a.block.steps.every((s) => s.glideSpeed >= 15 && s.glideSpeed <= 24))
    assert.equal(a.target.glideSpeed, a.block.steps[0].glideSpeed)
    assert.deepEqual(
      a.cues.slice(0, 2).map((c) => c.side),
      ['minus', 'plus'],
    )
    const f = compute({ ...c, overrideAt: 500 }, 8500)
    assert.equal(f.target.glideSpeed, 24)
    assert.equal(f.target.speed, defaults.speed)
    assert.equal(f.cues.length, 0)
  }
})
test('Glide Autopilot needs separate approval for direction, length and cadence', () => {
  const preset = pilotProgram(fitPilot({ cadence: 'Regular' }, defaults))
  const cmd = { speed: 22, seconds: 600, low: 0, high: 100, glidePilot: preset }
  validateDrive(cmd, defaults, 'glide')
  assert.throws(() => validateDrive(cmd, defaults, 'ultra'))
  assert.throws(() => programKey({ ...preset, width: 1001 }))
  const checks = new LiveConfirmations()
  const scope = (changes) =>
    boundsFor('glide', defaults, { drive: { ...cmd, glidePilot: { ...preset, ...changes } } })
  checks.started(scope({}))
  assert.equal(checks.needs(scope({})), false)
  for (const change of [{ width: 350 }, { cadence: 'Frequent' }, { direction: 'Plus only' }])
    assert.ok(checks.needs(scope(change)))
})
