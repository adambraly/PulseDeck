import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { Controller } from '../desktop/controller.ts'
import { compile, defaults, phase, factory, validate, sample } from '../src/engine.ts'
import { compatible, peakSpeed } from '../src/profiles.ts'
import { valveWindows, pulseTiming, pulseStatus } from '../src/glide.ts'
import { readPlan, compilePlayback } from '../src/sync.ts'

const timing = { side: 'minus', delaySecs: 0, openMs: 300, closedSecs: 1 }
const plan = (...phases) => ({ id: 'studio', theme: 0, title: 'Studio check', phases })
const steady = { ...phase('Steady', 5, 20, 'Steady'), fixedSpeed: true }
const timed = plan({ ...steady, valve: timing })
const ultra = plan({ ...steady, travel: { low: 25, high: 70 } })

test('legacy levels still scale with the limit, edited speeds stay fixed and obey the limit', () => {
  const legacy = phase('Steady', 5, 50, 'Steady')
  assert.equal(peakSpeed(legacy, 40), 20)
  assert.equal(peakSpeed(steady, 70), 20)
  for (const model of ['ultra', 'glide']) {
    assert.deepEqual(compile(plan(legacy), defaults, model), compile(plan(steady), defaults, model))
    assert.deepEqual(
      compile(plan(steady), defaults, model),
      compile(plan(steady), { ...defaults, speed: 90 }, model),
    )
    assert.throws(() => compile(plan(steady), { ...defaults, speed: 10 }, model), /speed limit/)
  }
  assert.ok(Math.abs(sample(compile(timed, defaults, 'glide').actions, 0).velocity / 6 - 20) < 0.1)
  assert.ok(factory.slice(0, -1).every((p) => !valveWindows(p).length))
})
test('Ultra custom ranges keep position steps inside the speed cap during a range change', () => {
  const { actions } = compile(ultra, defaults, 'ultra')
  assert.ok(actions.every((p) => p.pos >= 25 && p.pos <= 70))
  const changing = plan(
    { ...steady, travel: { low: 15, high: 30 } },
    { ...steady, travel: { low: 65, high: 85 } },
  )
  const moved = compile(changing, defaults, 'ultra').actions
  for (let i = 1; i < moved.length; i++) {
    const dt = moved[i].at - moved[i - 1].at
    assert.ok(dt >= 70)
    assert.ok(Math.abs(moved[i].pos - moved[i - 1].pos) * 1000 <= dt * 80)
  }
  assert.throws(() => compile(ultra, { ...defaults, high: 60 }, 'ultra'), /exceeds/)
  assert.throws(() => validate(plan({ ...steady, travel: { low: 40, high: 44 } })))
})
test('device-specific projects round trip and cannot silently drop controls on another model', () => {
  for (const [p, target] of [
    [timed, 'glide'],
    [ultra, 'ultra'],
    [factory.at(-1), 'pump'],
  ]) {
    const restored = readPlan('example.pulse.json', JSON.stringify(p))
    assert.deepEqual(restored.phases, p.phases)
    for (const model of ['glide', 'ultra', 'pump']) {
      assert.equal(compatible(restored, model), model === target)
      if (model !== target) assert.throws(() => compilePlayback(restored, defaults, model, 5000))
    }
  }
  assert.throws(() => validate(plan({ ...steady, valve: timing, travel: { low: 30, high: 60 } })))
  assert.throws(() => validate(plan({ ...steady, shape: 'Break', valve: timing })))
  for (const invalid of [
    { openMs: 0 },
    { delaySecs: 5 },
    { openMs: 5100 },
    { side: 'both' },
    { closedSecs: -1 },
    { closedSecs: 0.5 },
  ]) {
    assert.throws(() => validate(plan({ ...steady, valve: { ...timing, ...invalid } })))
  }
})
test('only complete pulses fit inside their phase and zero closed time gives a single opening', () => {
  const p = plan(...timed.phases, phase('Rest', 2, 0, 'Break'), {
    ...steady,
    valve: { ...timing, side: 'plus', delaySecs: 2, closedSecs: 0 },
  })
  assert.deepEqual(
    valveWindows(p).map((w) => [w.side, w.start, w.end]),
    [
      ['minus', 0, 300],
      ['minus', 1300, 1600],
      ['minus', 2600, 2900],
      ['minus', 3900, 4200],
      ['plus', 9000, 9300],
    ],
  )
  assert.deepEqual(
    compile(p, defaults, 'glide'),
    compile(plan(steady, phase('Rest', 2, 0, 'Break'), steady), defaults, 'glide'),
  )
})

test('Studio explains the actual phase schedule and distinguishes the last closed interval', () => {
  const v = { ...timing, side: 'plus', closedSecs: 3, maxPulses: 2 }
  assert.deepEqual(pulseTiming(25, v), {
    count: 2,
    explanation:
      'Opens immediately and again at 3.3 s for 0.3 s each. Both valves stay closed for the last 21.4 s.',
  })
  assert.match(pulseStatus(25, v, 0), /Open · pulse 1 of 2/)
  assert.match(pulseStatus(25, v, 300), /Closed · pulse 2 of 2 in 3 s/)
  assert.match(pulseStatus(25, v, 3300), /Open · pulse 2 of 2/)
  assert.match(pulseStatus(25, v, 3600), /Closed · 2 pulses complete/)
  const unlimited = pulseTiming(25, { ...v, maxPulses: undefined })
  assert.equal(unlimited.count, 8)
  assert.match(unlimited.explanation, /every 3.3 s from 0 s to 23.1 s/)
  assert.match(unlimited.explanation, /last 1.6 s/)
  assert.equal(pulseTiming(25, { ...v, closedSecs: 0 }).count, 1)
  assert.equal(
    pulseTiming(25, { ...v, delaySecs: 24, openMs: 1000 }).explanation,
    'Opens at 24 s for 1 s.',
  )
  assert.equal(pulseTiming(25, { ...v, delaySecs: 24, openMs: 1001 }), undefined)
  assert.equal(pulseTiming(25, { ...v, maxPulses: 0 }), undefined)
  assert.equal(pulseTiming(25, { ...v, closedSecs: 0.5 }), undefined)
})
test('Editor counts and states match every scheduled window with delays, fractional gaps and caps', () => {
  for (const gap of [0, 1, 1.525, 3, 12]) {
    for (const cap of [1, 2, 5, undefined]) {
      const valve = { ...timing, closedSecs: gap, delaySecs: 2, openMs: 275, maxPulses: cap }
      const windows = valveWindows(plan({ ...steady, secs: 55, valve }))
      assert.equal(pulseTiming(55, valve).count, windows.length)
      assert.match(pulseStatus(55, valve, 0), /in 2 s/)
      windows.forEach(({ start, end }, i) => {
        assert.equal(
          pulseStatus(55, valve, start),
          'Open · pulse ' + (i + 1) + ' of ' + windows.length,
        )
        assert.match(pulseStatus(55, valve, end - 1), /^Open/)
        assert.match(pulseStatus(55, valve, end), /^Closed/)
      })
    }
  }
})
async function fixture(t, intercept = () => {}) {
  const state = {
    operationalMode: 'ONLINE_CONNECTED',
    strokePlusValve: false,
    strokeMinusValve: false,
  }
  const writes = []
  const events = []
  const c = new Controller(
    'glide',
    'mock-test',
    (...args) => events.push(args),
    async (url, opts) => {
      const path = new URL(url).pathname.split('/vacuglide/')[1]
      if (path === 'connected' || path === 'info')
        return Response.json({
          deviceType: 'vacuglide',
          connected: true,
          cluster: 'us-east-1.autoblowapi.com',
          firmwareVersion: 'mock',
        })
      if (path === 'state') return Response.json(state)
      assert.equal(opts.method, 'PUT')
      const body =
        opts.body instanceof FormData
          ? JSON.parse(await opts.body.get('file').text())
          : opts.body
            ? JSON.parse(opts.body)
            : null
      writes.push([path, body])
      const reply = await intercept(path, body, state)
      if (reply) return reply
      if (path === 'sync-script/upload-funscript')
        Object.assign(state, {
          operationalMode: 'SYNC_SCRIPT_PAUSED',
          syncScriptToken: 'mock-script',
        })
      else if (path === 'sync-script/loop') state.syncScriptLoop = body.loop
      else if (path === 'sync-script/offset') state.syncScriptOffsetTime = body.offsetTimeMs
      else if (path === 'sync-script/start')
        Object.assign(state, {
          operationalMode: 'SYNC_SCRIPT_PLAYING',
          syncScriptCurrentTime: body.startTimeMs,
          strokePlusValve: false,
          strokeMinusValve: false,
        })
      else if (path === 'sync-script/stop') state.operationalMode = 'SYNC_SCRIPT_PAUSED'
      else if (path === 'valve/stroke-minus') state.strokeMinusValve = body.valveState
      else if (path === 'valve/stroke-plus') state.strokePlusValve = body.valveState
      else throw Error('Unexpected ' + path)
      return Response.json(state)
    },
  )
  await c.connect()
  t.after(async () => {
    if (c.active) await c.stop().catch(() => {})
    c.close()
  })
  return { c, writes, state, events }
}
async function until(predicate) {
  for (let i = 0; i < 150; i++) {
    if (predicate()) return
    await wait(10)
  }
  assert.fail('Missing expected simulated device event')
}
test('scheduled valves follow confirmed sync playback, preserve speed upload and cancel after pause', async (t) => {
  const { c, state, writes } = await fixture(t)
  await c.start(timed, defaults, 0)
  await until(() => state.strokeMinusValve)
  assert.deepEqual(Object.keys(writes[0][1]), ['actions'])
  assert.equal(writes.at(-2)[0], 'sync-script/start')
  await assert.rejects(c.stroke('plus'))
  await until(() => !state.strokeMinusValve)
  assert.ok(c.active)
  await c.stop()
  assert.equal(state.operationalMode, 'SYNC_SCRIPT_PAUSED')
  const count = writes.length
  await wait(1100)
  assert.equal(writes.length, count)
})
test('switching modes closes an active opening and confirms both valves before handoff', async (t) => {
  const { c, state, events } = await fixture(t)
  await c.start(timed, defaults, 0)
  await until(() => state.strokeMinusValve)
  await c.stop('switch', true)
  assert.equal(state.strokeMinusValve, false)
  assert.equal(state.strokePlusValve, false)
  assert.equal(events.at(-1)[0], 'handoff')
})
test('video seeking closes a pending valve and schedules from the new time with the device offset', async (t) => {
  const { c, state, writes } = await fixture(t)
  await c.start(timed, { ...defaults, offset: 100 }, 1200, 5000)
  await until(() => state.strokeMinusValve)
  await c.seek(2450)
  assert.equal(state.strokeMinusValve, false)
  await until(() => state.strokeMinusValve)
  await c.seek(4650)
  await wait(90)
  assert.equal(state.strokeMinusValve, false)
  assert.equal(writes.filter(([p, b]) => p.startsWith('valve/') && b.valveState).length, 2)
  await c.stop()
})
test('seeking past the opposite valve cannot reset a run, and resuming cannot reset a total', async (t) => {
  const { c, state, writes } = await fixture(t)
  const side = (name) => ({ ...steady, valve: { ...timing, closedSecs: 0, side: name } })
  const p = {
    ...plan(side('plus'), side('minus'), side('plus')),
    forModel: 'glide',
    glideRules: { plusRun: 1, plusTotal: 2 },
  }
  const sent = () =>
    writes.filter(([path, body]) => path === 'valve/stroke-plus' && body.valveState).length
  await c.start(p, defaults, 0, 15000)
  await until(() => state.strokePlusValve)
  await c.seek(10000)
  await wait(90)
  assert.equal(sent(), 1)
  await c.seek(5000)
  await until(() => state.strokeMinusValve)
  await c.seek(10000)
  await until(() => sent() === 2)
  await c.stop()
  await c.start(p, defaults, 5000, 15000)
  await until(() => state.strokeMinusValve)
  await c.seek(0)
  await wait(90)
  assert.equal(sent(), 2)
  await c.stop()
  await c.start(p, defaults, 0, 15000)
  await until(() => sent() === 3)
  await c.stop()
})
test('resume inside an earlier pulse skips it and an unconfirmed closure blocks a second start', async (t) => {
  const { c, state } = await fixture(t, (path, b, s) =>
    path.startsWith('valve/') && !b.valveState ? Response.json(s) : undefined,
  )
  await c.start(timed, defaults, 100)
  await wait(65)
  assert.equal(state.strokeMinusValve, false)
  await c.stop()
  await c.start(timed, defaults, 1300)
  await until(() => state.strokeMinusValve)
  await until(() => c.uncertain)
  assert.equal(state.operationalMode, 'SYNC_SCRIPT_PAUSED')
  await assert.rejects(c.start(timed, defaults, 0))
})
