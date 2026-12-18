import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { Controller } from '../desktop/controller.ts'
import { PairController } from '../desktop/pair.ts'
import { defaults } from '../src/engine.ts'
import { pairLimits, pairCommands, initialPair } from '../src/paired.ts'
import { generatePair, planPair, pairPrompts } from '../src/pairProject.ts'

const limits = pairLimits({ limits: defaults, glideLimits: { ...defaults, speed: 30 } })
const initial = initialPair(limits)
function fake(t) {
  const log = [],
    states = [],
    feeds = {},
    fail = new Set(),
    defer = {}
  let pair
  const member = (name) => {
    const ultra = name === 'ultra'
    const state = {
      operationalMode: 'ONLINE_CONNECTED',
      ...(ultra ? {} : { strokePlusValve: false, strokeMinusValve: false }),
    }
    const token = 'fake-' + name
    states[name] = state
    const client = new Controller(
      name,
      token,
      () => pair?.changed(),
      async (url, options) => {
        const u = new URL(url)
        if (u.pathname === '/events/stream') {
          assert.equal(u.searchParams.get('deviceToken'), token)
          return new Response(
            new ReadableStream({
              start(c) {
                feeds[name] = c
                options.signal.addEventListener('abort', () => {
                  try {
                    c.close()
                  } catch {}
                })
              },
            }),
          )
        }
        assert.equal(options.headers['x-device-token'], token)
        const prefix = ultra ? '/autoblow/' : '/vacuglide/'
        assert.ok(u.pathname.startsWith(prefix))
        const route = u.pathname.slice(prefix.length)
        const key = name + '/' + route
        const body = options.body ? JSON.parse(options.body) : undefined
        log.push(key)
        if (fail.has(key)) return new Response(null, { status: 502 })
        if (defer[key]) await defer[key]
        if (['connected', 'info'].includes(route))
          return Response.json({
            connected: true,
            cluster: 'us-east-1.autoblowapi.com',
            deviceType: ultra ? 'autoblow-ultra' : 'vacuglide',
            firmwareVersion: 'fake',
          })
        if (route === 'oscillate')
          Object.assign(state, {
            operationalMode: 'OSCILLATOR_PLAYING',
            oscillatorTargetSpeed: body.speed,
            oscillatorLowPoint: body.minY,
            oscillatorHighPoint: body.maxY,
          })
        else if (route === 'target-speed')
          Object.assign(state, {
            operationalMode: 'TARGET_SPEED_PLAYING',
            targetSpeed: body.targetSpeed,
          })
        else if (route.endsWith('/stop'))
          state.operationalMode = ultra ? 'OSCILLATOR_PAUSED' : 'TARGET_SPEED_PAUSED'
        else if (route === 'valve/stroke-minus') state.strokeMinusValve = body.valveState
        else if (route === 'valve/stroke-plus') state.strokePlusValve = body.valveState
        else assert.equal(route, 'state')
        return Response.json(state)
      },
    )
    return client
  }
  pair = new PairController(member('ultra'), member('glide'), () => {})
  t.after(() => pair.close())
  async function connect() {
    await Promise.all([pair.ultra.connect(), pair.glide.connect()])
    pair.ultra.watch()
    pair.glide.watch()
    await wait(12)
  }
  function button(name) {
    feeds[name].enqueue(new TextEncoder().encode('event: pause-button-pressed\r\ndata: {}\r\n\r\n'))
  }
  return { pair, connect, button, log, states, fail, defer, feeds }
}

test('independent model limits, numeric validation and shared timer', () => {
  assert.equal(pairCommands(initial, limits).glide.speed, 20)
  for (const bad of [
    { ultra: 41 },
    { glide: 31 },
    { glide: 0 },
    { low: 0 },
    { high: 95 },
    { seconds: 301 },
    { glide: NaN },
    { low: 80, high: 85 },
    { seconds: -1 },
    { automation: { level: 'low' } },
  ])
    assert.throws(() => pairCommands({ ...initial, ...bad }, limits))
})
test('paired preview distinguishes physical base, top band, speed and timing conflicts', () => {
  const previewPair = (text, limits) => planPair(generatePair(text, limits).project, limits)
  const result = previewPair(pairPrompts[1][1], limits)
  assert.equal(result.spans[0].step.low, 80)
  assert.equal(result.spans[0].step.high, 100)
  assert.equal(result.motion[1].at, 100)
  assert.equal(result.events[0].side, 'minus')
  assert.equal(result.events[1].side, 'plus')
  assert.equal(result.spans[0].step.glide, 15)
  assert.match(result.issues.join(' '), /no closure gap/)
  assert.deepEqual(
    previewPair(
      '50% speed top end of the range, when at the top increase suction and when at the bottom decrease suction',
      limits,
    ).events,
    result.events,
  )
  assert.match(
    previewPair('Ultra speed 30%, top end, less suction at the base', limits).issues.join(' '),
    /never reaches/,
  )
  const wide = previewPair(pairPrompts[0][1], limits)
  assert.equal(wide.motion[1].at, 1000)
  assert.deepEqual(wide.issues, [])
  for (const input of [
    '50% speed upper band never open valves',
    '50% speed, top end, full range',
    '50% speed upper band 3 commands',
    'Ultra speed 30%, travel 20–40%, more suction at the top, less suction at the top',
  ])
    assert.throws(() => previewPair(input, limits))
})
test('pair checks both devices before motion, updates only the changed motor, and closes a held valve', async (t) => {
  const { pair, connect, log, states } = fake(t)
  await connect()
  assert.ok(!log.includes('ultra/oscillate'))
  states.glide.strokePlusValve = true
  await assert.rejects(pair.start(initial, limits), /valves/)
  assert.ok(!log.includes('ultra/oscillate'))
  states.glide.strokePlusValve = false
  await pair.start(initial, limits)
  assert.equal(pair.snapshot().phase, 'running')
  await pair.edit({ ...initial, ultra: 25 })
  assert.equal(log.filter((x) => x === 'glide/target-speed').length, 1)
  assert.equal(states.ultra.oscillatorTargetSpeed, 25)
  const hold = pair.stroke('minus')
  await wait(20)
  assert.equal(states.glide.strokeMinusValve, true)
  await pair.stop()
  await hold
  assert.ok(pair.idle)
  assert.equal(states.glide.strokeMinusValve, false)
  assert.equal(states.ultra.operationalMode, 'OSCILLATOR_PAUSED')
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  await assert.rejects(pair.edit(initial))
})
test('a failed start halts the other motor without waiting for the failed controller', async (t) => {
  const { pair, connect, log, fail } = fake(t)
  await connect()
  fail.add('glide/target-speed')
  await assert.rejects(pair.start(initial, limits))
  assert.ok(log.includes('ultra/oscillate/stop') && log.includes('glide/target-speed/stop'))
  assert.ok(pair.idle)
})
test('a stop during preflight cancels pending starts', async (t) => {
  const { pair, connect, log, defer } = fake(t)
  await connect()
  let unblock
  defer['glide/state'] = new Promise((resolve) => {
    unblock = resolve
  })
  const start = pair.start(initial, limits)
  await wait(15)
  await pair.stop()
  unblock()
  await assert.rejects(start)
  assert.ok(!log.includes('ultra/oscillate') && !log.includes('glide/target-speed'))
})
test('one failed stop keeps that model flagged and requires a verified retry', async (t) => {
  const { pair, connect, states, fail } = fake(t)
  await connect()
  await pair.start(initial, limits)
  fail.add('ultra/oscillate/stop')
  await assert.rejects(pair.stop(), /AI Ultra/)
  assert.deepEqual(pair.snapshot().faults, ['ultra'])
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  await assert.rejects(pair.start(initial, limits))
  fail.clear()
  await pair.stop()
  assert.ok(pair.idle)
})
for (const name of ['ultra', 'glide'])
  test(name + ' button and feed loss stop the pair, never resume', async (t) => {
    const { pair, connect, button, feeds } = fake(t)
    await connect()
    await pair.start(initial, limits)
    button(name)
    await wait(45)
    assert.ok(pair.idle)
    button(name)
    await wait(45)
    assert.ok(pair.idle)
    await pair.start(initial, limits)
    feeds[name].close()
    await wait(45)
    assert.ok(pair.idle)
    await assert.rejects(pair.start(initial, limits), /feed/)
  })
test('shared timer is not extended by slider edits', async (t) => {
  const { pair, connect } = fake(t)
  await connect()
  await pair.start({ ...initial, seconds: 1 }, limits)
  await wait(400)
  await pair.edit({ ...initial, glide: 25, seconds: 1 })
  await wait(780)
  assert.ok(pair.idle)
})
