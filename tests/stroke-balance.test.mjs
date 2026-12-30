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
  const request = ledger.begin(side, ms, 'solo', t)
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
  assert.equal(
    next.state.message,
    'Stroke + skipped · 300 ms requested · 100 ms left in the automatic allowance',
  )
  charge(next, 'plus', 100)
  assert.equal(next.state.count, 3)
  assert.equal(next.state.ms, 900)
  charge(next, 'minus', 600)
  assert.equal(next.state.ms, 300)
  assert.equal(next.state.count, 2)
  charge(next, 'plus', 100)
  assert.equal(next.begin('plus', 100), undefined)
})
test('holds and paired or Manual Drive pulses leave the solo count and time unchanged', () => {
  const l = new StrokeBalance()
  for (let i = 0; i < 5; i++) charge(l, 'minus', i === 0 ? 298 : 300)
  assert.equal(l.begin('minus', 1), undefined)
  assert.equal(l.state.blockedBy, 'minus')
  assert.equal(l.state.ms, -1498)
  for (const action of ['hold', 'manual-pulse', 'paired']) {
    for (const side of ['minus', 'plus']) {
      const h = l.begin(side, 1200, action)
      assert.equal(h.cap, Infinity)
      assert.equal(l.begin('plus', 1, action), undefined)
      assert.throws(() => l.configure(defaultValveLimits, true))
      h.finish(1200, true)
      assert.equal(l.state.count, -5)
      assert.equal(l.state.ms, -1498)
      assert.equal(l.state.pending, undefined)
    }
  }
  const saved = new StrokeBalance(l.state)
  assert.equal(saved.begin('minus', 1), undefined)
  charge(saved, 'plus', 10)
  assert.equal(allowance(saved.state, 'minus').room, 12)
  assert.equal(saved.begin('minus', 20), undefined)
  assert.ok(saved.begin('minus', 20, 'paired'))
})
test('disabled directions, per-opening caps, gaps and rate limits still apply everywhere', () => {
  const l = new StrokeBalance()
  l.configure({ ...defaultValveLimits, plus: 0, maxMs: 400, gapMs: 100, perMinute: 2 })
  for (const action of ['solo', 'hold', 'paired', 'manual-pulse'])
    assert.equal(l.begin('plus', 1, action), undefined)
  assert.equal(l.begin('minus', 401, 'paired'), undefined)
  assert.equal(l.state.blockedBy, 'maxMs')
  assert.match(l.state.message, /401 ms requested · Max open is 400 ms/)
  const h = l.begin('minus', 1200, 'hold', 1000)
  assert.equal(h.cap, 400)
  h.finish(400, true, 1400)
  assert.equal(l.begin('minus', 150, 'paired', 1499), undefined)
  l.begin('minus', 200, 'manual-pulse', 1500).finish(200, true, 1700)
  assert.equal(l.begin('minus', 300, 'solo', 1800), undefined)
  assert.equal(l.state.blockedBy, 'perMinute')
})
test('uncertainty, interrupted requests and malformed limits fail closed until reset', () => {
  const l = new StrokeBalance()
  charge(l, 'plus')
  const h = l.begin('minus', 300, 'hold')
  const interrupted = new StrokeBalance(l.state)
  h.finish(300, false)
  for (const x of [interrupted, l]) {
    assert.equal(x.state.count, 1)
    assert.equal(x.state.ms, 300)
    assert.equal(x.begin('plus', 300), undefined)
    assert.equal(x.begin('minus', 300), undefined)
    for (const action of ['hold', 'manual-pulse', 'paired']) {
      assert.equal(x.begin('plus', 300, action), undefined)
      assert.equal(x.begin('minus', 300, action), undefined)
    }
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
  assert.equal(l.begin('plus', 300, 'solo', 100799), undefined)
  charge(l, 'plus', 300, 100800)
  l.configure(l.state.limits, true)
  assert.equal(l.begin('minus', 300, 'solo', 101600), undefined)
  assert.equal(l.begin('minus', 900, 'hold', 160000).cap, 400)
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
test('a live frequency change starts one interval from the edit and preserves alternating cues', () => {
  const c = { ...newCourse(442), pulseOrigin: 5650 }
  const p = fitPilot(
    { cadence: 'Frequent', direction: 'Both', width: 400, opening: 'Gradual build' },
    defaults,
  )
  const view = withGlide(pilotView(p, defaults, c, 5650), 'glide', p, c, 5650, 30000)
  assert.deepEqual(view.cues.slice(0, 2), [
    { at: 11650, side: 'minus' },
    { at: 17650, side: 'plus' },
  ])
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
