import { test } from 'node:test'
import assert from 'node:assert/strict'
import { Controller } from '../desktop/controller.ts'
import { defaults, factory, validateDrive } from '../src/engine.ts'
import { manualCeiling, fromInches } from '../src/pressure.ts'

const limits = { ...defaults, vacuum: fromInches(5) }
const hold = { targetInHg: 2, seconds: 0 }
async function pump(t, options = {}) {
  const log = [],
    notices = []
  const state = { operationalMode: 'IDLE', targetVacuumKpa: 0, currentVacuumKpa: 0 }
  const reply = () => Response.json(state)
  const transport = async (url, init) => {
    assert.equal(init.headers['x-device-token'], 'mock-token')
    const route = new URL(url).pathname.split('/vacupump/')[1]
    const target = init.body ? JSON.parse(init.body).targetVacuumKpa : undefined
    log.push(target === undefined ? route : target)
    if (options.before) await options.before(route, target, state)
    if (route === 'connected')
      return Response.json({
        deviceType: 'vacupump',
        cluster: 'us-east-1.autoblowapi.com',
        connected: true,
      })
    if (route === 'info')
      return Response.json({
        deviceType: 'vacupump',
        capabilities: options.sync ? [{ key: 'sync_script', value: '1' }] : [],
      })
    if (route === 'state') return reply()
    assert.equal(init.method, 'PUT')
    if (route === 'manual/target') {
      state.targetVacuumKpa = target
      if (state.operationalMode === 'MANUAL' && !(options.slow && target === 0))
        state.currentVacuumKpa = target
    } else if (route === 'manual/start') {
      state.operationalMode = 'MANUAL'
      state.currentVacuumKpa = state.targetVacuumKpa
    } else if (route === 'manual/stop') {
      // As on hardware, this alone does not vent vacuum.
      state.operationalMode = 'IDLE'
    } else throw Error('Unexpected command ' + route)
    return options.ackOnly ? Response.json({ success: true }) : reply()
  }
  const c = new Controller('pump', 'mock-token', (...args) => notices.push(args), transport)
  t.after(() => c.close())
  await c.connect()
  return { c, state, log, notices }
}
test('native hold without sync support needs no script, upload or timer and zero precedes stop', async (t) => {
  const { c, state, log } = await pump(t, { ackOnly: true })
  assert.equal(c.device.pumpSync, false)
  await assert.rejects(c.start(factory.at(-1), limits, 0), /sync-capable/)
  await c.drive(hold, limits)
  assert.equal(c.device.mode, 'MANUAL')
  assert.equal(c.deadline, Infinity)
  assert.equal(c.timer, undefined)
  await c.drive({ ...hold, targetInHg: 5 })
  assert.equal(c.device.pressureTarget, -16.931945)
  await c.poll()
  assert.equal(c.active, true)
  await c.stop()
  assert.deepEqual(
    log.filter((x) => !['connected', 'info', 'state'].includes(x)),
    [-6.772778, 'manual/start', -16.931945, 0, 'manual/stop'],
  )
  assert.equal(state.currentVacuumKpa, 0)
  assert.equal(c.device.mode, 'IDLE')
  await assert.rejects(c.drive(hold))
})
test('limit stays fixed for a run, a legacy limit rounds down, and targets are half steps', async (t) => {
  const { c, log } = await pump(t)
  assert.equal(manualCeiling(5), 1)
  assert.equal(manualCeiling(1), 0)
  for (let i = 0; i <= 34; i++) assert.equal(manualCeiling(fromInches(i / 2)), i / 2)
  for (const value of [undefined, 0, NaN, -1, 1.75, 5.5, 17.5, '1']) {
    await assert.rejects(c.drive({ targetInHg: value, seconds: 0 }, limits))
  }
  assert.throws(() => validateDrive(hold, limits, 'ultra'))
  await assert.rejects(c.drive({ speed: 30, seconds: 0 }, limits))
  await assert.rejects(c.drive(hold, defaults))
  assert.equal(log.length, 3)
  const saved = { ...limits }
  await c.drive(hold, saved)
  saved.vacuum = fromInches(10)
  await assert.rejects(c.drive({ ...hold, targetInHg: 7 }))
  await assert.rejects(c.drive({ ...hold, seconds: 15 }))
  assert.equal(log.filter((n) => typeof n === 'number').length, 1)
  await c.stop()
})
test('refuse a manual hold when the pump is already under vacuum', async (t) => {
  const { c, state, log } = await pump(t)
  state.currentVacuumKpa = -4
  await assert.rejects(c.drive(hold, limits), /Release/)
  assert.ok(!log.includes('manual/start'))
  assert.ok(!log.includes(-fromInches(2)))
})
test('a slow release waits for the sensor before closing the valves on handoff', async (t) => {
  let checks = 0
  const { c, notices } = await pump(t, {
    slow: true,
    before(route, target, s) {
      if (
        route === 'state' &&
        s.operationalMode === 'MANUAL' &&
        !s.targetVacuumKpa &&
        ++checks === 2
      )
        s.currentVacuumKpa = -0.2
      if (route === 'manual/stop') assert.equal(s.currentVacuumKpa, -0.2)
    },
  })
  await c.drive(hold, limits)
  await c.stop('Changed mode', true)
  assert.ok(checks >= 2)
  assert.equal(notices.at(-1)[0], 'handoff')
})
test('a failed release keeps a warning latched and blocks new runs until verified', async (t) => {
  const options = {}
  const { c, state, log, notices } = await pump(t, options)
  await c.drive(hold, limits)
  options.before = async (route, target) => {
    if (target === 0) throw Error('offline')
  }
  await assert.rejects(c.stop(), /physical emergency release/)
  assert.equal(c.uncertain, true)
  assert.equal(notices.at(-1)[0], 'warning')
  assert.ok(log.includes('manual/stop'))
  assert.ok(state.currentVacuumKpa < 0)
  await assert.rejects(c.drive(hold, limits))
  state.currentVacuumKpa = 0
  delete options.before
  await c.stop()
  assert.equal(c.uncertain, false)
  assert.equal(log.filter((x) => x === 'manual/start').length, 1)
})
for (const phase of ['target', 'start', 'update']) {
  test(
    'Stop cancels a late pump ' + phase + ' and clears any pending positive target',
    async (t) => {
      const entered = Promise.withResolvers(),
        go = Promise.withResolvers()
      const { c, log, state } = await pump(t, {
        before: async (route, target) => {
          if (
            (phase === 'target' && target === -fromInches(2)) ||
            (phase === 'start' && route === 'manual/start') ||
            (phase === 'update' && target === -fromInches(3))
          ) {
            entered.resolve()
            await go.promise
          }
        },
      })
      if (phase === 'update') await c.drive(hold, limits)
      const op = phase === 'update' ? c.drive({ ...hold, targetInHg: 3 }) : c.drive(hold, limits)
      await entered.promise
      const stop = c.stop()
      go.resolve()
      await assert.rejects(op, /cancelled/)
      await stop
      assert.equal(state.targetVacuumKpa, 0)
      assert.equal(state.currentVacuumKpa, 0)
      assert.equal(c.active, false)
      assert.equal(log.filter((x) => x === 'manual/start').length, phase === 'target' ? 0 : 1)
    },
  )
}
test('external changes to an active target end the hold without reapplying it', async (t) => {
  const { c, state, log } = await pump(t)
  await c.drive(hold, limits)
  state.targetVacuumKpa = -3
  await c.poll()
  assert.equal(c.active, false)
  assert.equal(state.currentVacuumKpa, 0)
  assert.equal(log.filter((x) => x === 'manual/start').length, 1)
})
test('optional timer cannot be extended by a pressure change and requests release', async (t) => {
  const { c, state } = await pump(t)
  await c.drive({ ...hold, seconds: 1 }, limits)
  const end = c.deadline
  await c.drive({ targetInHg: 2.5, seconds: 1 })
  assert.equal(c.deadline, end)
  await new Promise((resolve) => setTimeout(resolve, 1200))
  assert.equal(c.active, false)
  assert.equal(state.currentVacuumKpa, 0)
  assert.equal(state.operationalMode, 'IDLE')
})
