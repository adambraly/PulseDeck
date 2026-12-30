import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Controller } from '../desktop/controller.ts'
import { defaults } from '../src/engine.ts'
import { pulses } from '../src/glide.ts'

const drive = { low: 15, high: 85, speed: 20, seconds: 0 }
async function remote(t, intercept = () => {}) {
  const state = {
    operationalMode: 'ONLINE_CONNECTED',
    strokePlusValve: false,
    strokeMinusValve: false,
  }
  const writes = [],
    events = []
  const controller = new Controller(
    'glide',
    'mock-only',
    (...args) => events.push(args),
    async (url, init) => {
      const route = new URL(url).pathname.split('/vacuglide/')[1]
      const info = {
        connected: true,
        deviceType: 'vacuglide',
        cluster: 'us-east-1.autoblowapi.com',
      }
      if (['info', 'connected'].includes(route)) return Response.json(info)
      const body = init.body ? JSON.parse(init.body) : undefined
      if (init.method === 'PUT') writes.push([route, body])
      const override = await intercept(route, body, state)
      if (override) return override
      if (route === 'target-speed')
        Object.assign(state, {
          targetSpeed: body.targetSpeed,
          operationalMode: 'TARGET_SPEED_PLAYING',
        })
      else if (route === 'target-speed/stop') state.operationalMode = 'TARGET_SPEED_PAUSED'
      else if (route === 'valve/stroke-plus') state.strokePlusValve = body.valveState
      else if (route === 'valve/stroke-minus') state.strokeMinusValve = body.valveState
      else assert.equal(route, 'state')
      return Response.json(state)
    },
  )
  t.after(() => controller.close())
  await controller.connect()
  return { controller, state, writes, events }
}
const tick = () => new Promise((resolve) => setImmediate(resolve))

test('reject idle, invalid or overlapping holds and never change the speed from a stroke', async (t) => {
  const { controller: c, state, writes } = await remote(t)
  await assert.rejects(c.stroke('plus'))
  await assert.rejects(c.drive({ ...drive, speed: 0 }, defaults))
  assert.deepEqual(writes, [])
  state.strokePlusValve = true
  await assert.rejects(c.drive(drive, defaults), /closed/)
  state.strokePlusValve = false
  await c.drive({ ...drive, speed: 1 }, defaults)
  await assert.rejects(c.stroke('other'))
  await assert.rejects(c.stroke('minus', 'invalid'))
  for (const side of ['plus', 'minus']) {
    const running = c.stroke(side)
    await tick()
    assert.equal(c.device[side === 'minus' ? 'strokeMinusValve' : 'strokePlusValve'], true)
    await assert.rejects(c.stroke('plus'))
    await assert.rejects(c.stroke('minus'))
    await assert.rejects(c.drive(drive))
    await c.stroke(null)
    await running
    await c.stroke(null)
    assert.deepEqual(writes.slice(-2), [
      ['valve/stroke-' + side, { valveState: true }],
      ['valve/stroke-' + side, { valveState: false }],
    ])
    assert.equal(c.device.strokeMinusValve, false)
    assert.equal(c.device.strokePlusValve, false)
    assert.equal(state.targetSpeed, 1)
    assert.ok(c.active)
  }
  await c.drive(drive)
  await c.stop()
  assert.equal(state.operationalMode, 'TARGET_SPEED_PAUSED')
})
test('release overtaking a delayed open closes immediately and once again after delivery', async (t) => {
  const gate = Promise.withResolvers()
  const {
    controller: c,
    state,
    writes,
  } = await remote(t, (_, body) => (body?.valveState ? gate.promise : undefined))
  await c.drive(drive, defaults)
  const pending = c.stroke('minus')
  const release = c.stroke(null)
  await tick()
  assert.deepEqual(writes.at(-1), ['valve/stroke-minus', { valveState: false }])
  gate.resolve()
  await Promise.all([pending, release])
  assert.equal(state.strokeMinusValve, false)
  assert.equal(writes.filter(([_, b]) => b?.valveState === false).length, 2)
  await c.stop()
})
test('stop and handoff wait for valve closure even when the open was in flight', async (t) => {
  const gate = Promise.withResolvers()
  const {
    controller: c,
    writes,
    state,
    events,
  } = await remote(t, (_, body) => (body?.valveState ? gate.promise : undefined))
  await c.drive(drive, defaults)
  const running = c.stroke('plus', 'high')
  const stopping = c.stop('switch', true)
  await tick()
  assert.equal(state.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.ok(!events.some((e) => e[0] === 'handoff'))
  await assert.rejects(c.drive(drive, defaults))
  gate.resolve()
  await Promise.all([running, stopping])
  assert.deepEqual(writes.at(-1), ['valve/stroke-plus', { valveState: false }])
  assert.equal(state.strokePlusValve, false)
  assert.equal(events.at(-1)[0], 'handoff')
})
test('an unconfirmed close stops the motor and blocks new runs until verified', async (t) => {
  let stuck = true
  const {
    controller: c,
    state,
    events,
  } = await remote(t, (_, body, s) =>
    stuck && body?.valveState === false ? Response.json(s) : undefined,
  )
  await c.drive(drive, defaults)
  const running = c.stroke('plus')
  await tick()
  const failure = assert.rejects(running, /unconfirmed/)
  await assert.rejects(c.stroke(null))
  await failure
  assert.equal(c.uncertain, true)
  assert.equal(state.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.equal(events.at(-1)[0], 'warning')
  await assert.rejects(c.drive(drive, defaults))
  stuck = false
  await c.stop()
  assert.equal(c.uncertain, false)
  assert.equal(c.device.strokePlusValve, false)
})
test('missing manual hold renewals automatically close the valve without repeat opens', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { controller: c, state, writes } = await remote(t)
  await c.drive(drive, defaults)
  const running = c.stroke('minus')
  await tick()
  t.mock.timers.tick(900)
  c.strokeHeld()
  t.mock.timers.tick(900)
  assert.equal(state.strokeMinusValve, true)
  t.mock.timers.tick(301)
  await running
  assert.equal(state.strokeMinusValve, false)
  assert.equal(writes.length, 3)
  await c.stop()
})
test('both pulse directions close on schedule in the main process without renderer help', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { controller: c, state } = await remote(t)
  await c.drive(drive, defaults)
  for (const side of ['minus', 'plus'])
    for (const [level, { width }] of Object.entries(pulses)) {
      const running = c.stroke(side, level)
      await tick()
      t.mock.timers.tick(width - 1)
      c.strokeHeld()
      assert.equal(side === 'minus' ? state.strokeMinusValve : state.strokePlusValve, true)
      t.mock.timers.tick(1)
      await running
      assert.equal(state.strokeMinusValve, false)
      assert.equal(state.strokePlusValve, false)
      assert.ok(c.active)
    }
  await c.stop()
})

test('Autopilot manual presses work with 122 ms of automatic time left and Off selected', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { controller: c, state, writes } = await remote(t)
  const plan = { cadence: 'Frequent', direction: 'Minus only', width: 1000 }
  assert.throws(() => c.updatePilotValves(plan))
  c.device.events = true
  for (const ms of [300, 300, 300, 478]) c.balance.begin('minus', ms).finish(ms, true)
  await c.drive({ ...drive, glidePilot: plan }, defaults)
  assert.equal(await c.pilotPulse('minus', false), false)
  assert.match(
    c.balance.state.message,
    /1000 ms requested · 122 ms left in the automatic allowance/,
  )
  const off = { ...plan, cadence: 'Off' }
  c.updatePilotValves(off)
  assert.throws(() => c.updatePilotValves({ ...plan, width: 1001 }))
  assert.equal(await c.pilotPulse('minus', false), false)
  for (const side of ['minus', 'plus']) {
    const opening = c.pilotPulse(side, true)
    await tick()
    c.releaseManualHold()
    t.mock.timers.tick(999)
    assert.equal(side === 'minus' ? state.strokeMinusValve : state.strokePlusValve, true)
    t.mock.timers.tick(1)
    assert.equal(await opening, true)
    assert.equal(state.strokePlusValve || state.strokeMinusValve, false)
  }
  assert.equal(c.balance.state.count, -4)
  assert.equal(c.balance.state.ms, -1378)
  assert.equal(writes.filter(([r]) => r === 'target-speed').length, 1)
  await c.stop()
})
test('live edits and focus changes preserve the deadline of a pulse in progress', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const { controller: c, state } = await remote(t)
  c.device.events = true
  const program = { cadence: 'Regular', direction: 'Both', width: 300 }
  await c.drive({ ...drive, glidePilot: program }, defaults)
  const first = c.pilotPulse('minus', false)
  await tick()
  t.mock.timers.tick(100)
  c.releaseManualHold()
  c.updatePilotValves({ cadence: 'Off', direction: 'Plus only', width: 750 })
  t.mock.timers.tick(199)
  assert.equal(state.strokeMinusValve, true)
  t.mock.timers.tick(1)
  assert.equal(await first, true)
  assert.equal(state.strokeMinusValve, false)
  assert.equal(await c.pilotPulse('plus', false), false)
  const second = c.pilotPulse('plus', true)
  await tick()
  t.mock.timers.tick(749)
  assert.equal(state.strokePlusValve, true)
  t.mock.timers.tick(1)
  assert.equal(await second, true)
  assert.equal(state.strokePlusValve, false)
  assert.equal(c.balance.state.count, -1)
  await c.stop()
})

test('a motor change outside the app is stopped instead of overwritten', async (t) => {
  const { controller: c, state, writes } = await remote(t)
  await c.drive(drive, defaults)
  state.targetSpeed = 90
  await assert.rejects(c.drive({ ...drive, speed: 21 }), /outside PulseDeck/)
  assert.equal(state.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.equal(writes.filter(([path]) => path === 'target-speed').length, 1)
})

test('a valve request failure disables motion and no automatic retry opens the valve', async (t) => {
  const {
    controller: c,
    state,
    writes,
  } = await remote(t, (_, body) => {
    if (body?.valveState === true) throw Error('Connection lost')
  })
  await c.drive(drive, defaults)
  await assert.rejects(c.stroke('plus', 'medium'), /unconfirmed/)
  assert.equal(state.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.equal(c.active, false)
  assert.equal(state.strokePlusValve, false)
  assert.equal(writes.filter(([_, b]) => b?.valveState === true).length, 1)
  await assert.rejects(c.stroke('plus', 'medium'))
})

test('Manual Drive holds and pulses work beyond a saved solo limit without changing it', async (t) => {
  const { controller: c, writes, state } = await remote(t)
  c.balance.configure({ ...c.balance.state.limits, plus: 1 })
  c.balance.begin('plus', 300).finish(300, true)
  await c.drive(drive, defaults)
  const held = c.stroke('plus')
  const keepAlive = setInterval(() => c.strokeHeld(), 70)
  try {
    await new Promise((resolve) => setTimeout(resolve, 415))
    assert.equal(state.strokePlusValve, true)
  } finally {
    clearInterval(keepAlive)
    await c.stroke(null)
    await held
  }
  assert.equal(c.balance.state.count, 1)
  assert.equal(c.balance.state.ms, 300)
  assert.equal(state.strokePlusValve, false)
  await c.stop()
  await c.drive(drive, defaults)
  await c.stroke('plus', 'high')
  assert.equal(writes.filter(([r, b]) => r === 'valve/stroke-plus' && b.valveState).length, 2)
  await c.stroke('minus', 'high')
  assert.equal(c.balance.state.count, 1)
  assert.equal(c.balance.state.ms, 300)
  await c.stop()
})
