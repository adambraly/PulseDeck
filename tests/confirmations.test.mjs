import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as delay } from 'node:timers/promises'
import { LiveConfirmations, boundsFor } from '../desktop/confirmations.ts'
import { Controller } from '../desktop/controller.ts'
import { defaults, factory, phase } from '../src/engine.ts'
const plan = factory[0]
const standard = (limits = {}, p = plan) =>
  boundsFor('ultra', { ...defaults, ...limits }, { plan: p, original: false })
test('Confirmation grants last only for the connection and require a successful start', () => {
  const live = new LiveConfirmations()
  const scope = standard()
  assert.ok(live.needs(scope))
  assert.ok(live.needs(scope))
  live.started(scope)
  assert.ok(!live.needs(standard({}, factory[1])))
  assert.ok(!live.needs(standard({ low: 18, high: 70, speed: 30, minutes: 5 })))
  for (const limits of [{ low: 10 }, { high: 90 }, { speed: 50 }, { minutes: 60 }])
    assert.ok(live.needs(standard(limits)))
  live.started(standard({ speed: 55, low: 30 }))
  assert.ok(live.needs(standard({ speed: 55 })))
  live.endRun()
  assert.ok(!live.needs(scope))
  live.reset()
  assert.ok(live.needs(scope))
  live.everyStart = true
  live.started(scope)
  assert.ok(live.needs(scope))
  live.everyStart = false
  assert.ok(live.needs(scope))
})
test('Original playback, manual timer removal and vacuum increases each need approval', () => {
  const live = new LiveConfirmations()
  const full = { ...defaults, speed: 100, low: 0, high: 100 }
  const source = {
    ...plan,
    points: [
      { at: 0, pos: 0 },
      { at: 500, pos: 100 },
    ],
  }
  const original = boundsFor('ultra', full, { plan: source, videoMs: 500, original: true })
  const limited = boundsFor('ultra', full, { plan: source, videoMs: 500, original: false })
  live.started(limited)
  assert.ok(live.needs(original))
  live.started(original)
  assert.ok(!live.needs(original))
  assert.ok(live.needs(standard()))
  const hold = (vacuum, seconds) =>
    boundsFor('pump', { ...defaults, vacuum }, { drive: { targetInHg: 1, seconds } })
  live.started(hold(10, 30))
  assert.ok(!live.needs(hold(10, 20)))
  assert.ok(live.needs(hold(10, 60)))
  assert.ok(live.needs(hold(10, 0)))
  assert.ok(live.needs(hold(12, 30)))
})
test('Valve timing, direction and automation preset changes require approval', () => {
  const live = new LiveConfirmations()
  const draft = (valve) =>
    boundsFor('glide', defaults, {
      plan: { ...plan, phases: [{ ...phase('Motor', 20, 25, 'Steady'), valve }] },
      original: false,
    })
  const minus = { side: 'minus', openMs: 300, closedSecs: 5, delaySecs: 0 }
  live.started(draft())
  assert.ok(live.needs(draft(minus)))
  live.started(draft(minus))
  assert.ok(!live.needs(draft({ ...minus })))
  for (const change of [
    { openMs: 500 },
    { side: 'plus' },
    { closedSecs: 4 },
    { delaySecs: 1 },
    { maxPulses: 1 },
  ]) {
    assert.ok(live.needs(draft({ ...minus, ...change })))
  }
  const p = { side: 'minus', level: 'medium' }
  assert.ok(live.needsPreset(p))
  assert.equal(live.permitsPulse(p), false)
  live.selectPreset(p)
  assert.ok(live.permitsPulse(p))
  assert.ok(live.needsPreset({ ...p, side: 'plus' }))
  assert.ok(live.needsPreset({ ...p, level: 'high' }))
  live.endRun()
  assert.ok(!live.permitsPulse(p))
  assert.ok(!live.needsPreset(p))
  live.reset()
  assert.ok(live.needsPreset(p))
  assert.throws(() => live.needsPreset({ ...p, level: 'bad' }))
})

async function ultra(t) {
  const calls = [],
    notices = []
  const source = { operationalMode: 'ONLINE_CONNECTED', syncScriptLoop: false }
  let feed
  const c = new Controller(
    'ultra',
    'simulation-only',
    (name) => notices.push(name),
    async (url, options) => {
      const route = new URL(url).pathname.split('/').at(-1)
      if (route === 'stream')
        return new Response(
          new ReadableStream({
            start(controller) {
              feed = controller
              options.signal.addEventListener('abort', () => controller.close())
            },
          }),
        )
      calls.push(route)
      if (route === 'connected' || route === 'info')
        return Response.json({
          connected: true,
          cluster: 'us-east-1.autoblowapi.com',
          deviceType: 'autoblow-ultra',
          firmwareVersion: 'mock',
        })
      if (route === 'upload-funscript')
        Object.assign(source, { syncScriptToken: 'sample', operationalMode: 'SYNC_SCRIPT_PAUSED' })
      if (route === 'start') source.operationalMode = 'SYNC_SCRIPT_PLAYING'
      if (route === 'stop') source.operationalMode = 'SYNC_SCRIPT_PAUSED'
      return Response.json(source)
    },
  )
  t.after(() => c.close())
  await c.connect()
  c.watch()
  const press = async (name = 'pause') => {
    const bytes = new TextEncoder().encode('event: ' + name + '-button-pressed\r\ndata: {}\r\n\r\n')
    feed.enqueue(bytes.slice(0, 9))
    feed.enqueue(bytes.slice(9))
    await delay(20)
  }
  await delay(10)
  return { c, source, calls, notices, press }
}
test('Hardware pause stops independently and only a confirmed paused script may resume', async (t) => {
  const { c, source, calls, notices, press } = await ultra(t)
  await press()
  assert.equal(notices.includes('button-resume'), false)
  await c.start(plan, defaults, 0)
  await press()
  assert.ok(!c.active && c.canResumeFromButton)
  assert.ok(notices.includes('button-pausing'))
  await press()
  assert.ok(!notices.includes('button-resume'))
  await delay(355)
  await press()
  assert.equal(notices.at(-1), 'button-resume')
  assert.ok(!c.active)
  await c.start(plan, defaults, 1700, undefined, false, true)
  assert.equal(calls.filter((x) => x === 'upload-funscript').length, 1)
  await press()
  source.syncScriptToken = 'externally-changed'
  await assert.rejects(c.start(plan, defaults, 2000, undefined, false, true), /script changed/)
  assert.equal(calls.filter((x) => x === 'start').length, 2)
  assert.equal(calls.filter((x) => x === 'upload-funscript').length, 1)
})
test('Stop, mode, speed down and replacing the paused draft cannot trigger hardware playback', async (t) => {
  const { c, notices, calls, press } = await ultra(t)
  for (const name of ['mode', 'speed-down']) {
    await c.start(plan, defaults, 0)
    await press(name)
    await press()
    assert.ok(!c.active && !c.canResumeFromButton)
  }
  await c.start(plan, defaults, 0)
  await c.stop('Pause', false, true)
  await assert.rejects(c.start(factory[1], defaults, 200, undefined, false, true), /script changed/)
  await c.stop()
  await press()
  assert.ok(!notices.includes('button-resume'))
  assert.equal(calls.filter((x) => x === 'start').length, 3)
})
