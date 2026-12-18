import { test } from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { Controller } from '../desktop/controller.ts'
import { PairController, clockDelay } from '../desktop/pair.ts'
import { defaults } from '../src/engine.ts'
import { savedRating, matchPair, pairLimits, pairCommands, initialPair } from '../src/paired.ts'
import { compilePair, generatePair, planPair, pairPrompts } from '../src/pairProject.ts'

const limits = pairLimits({ limits: defaults, glideLimits: { ...defaults, speed: 30 } })
const initial = initialPair(limits)
function fake(t) {
  const log = [],
    states = [],
    feeds = {},
    fail = new Set(),
    defer = {},
    uploads = {},
    starts = [],
    skew = {}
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
        const body =
          options.body instanceof FormData
            ? JSON.parse(await options.body.get('file').text())
            : options.body
              ? JSON.parse(options.body)
              : undefined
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
        if (route === 'sync-script/upload-funscript') {
          uploads[name] = body
          Object.assign(state, {
            operationalMode: 'SYNC_SCRIPT_PAUSED',
            syncScriptToken: 'mock-script-' + name,
            syncScriptLoop: true,
            syncScriptCurrentTime: 0,
          })
        } else if (route === 'sync-script/offset') state.syncScriptOffsetTime = body.offsetTimeMs
        else if (route === 'sync-script/loop') state.syncScriptLoop = body.loop
        else if (route === 'sync-script/start') {
          starts.push([name, body.startTimeMs])
          state.operationalMode = 'SYNC_SCRIPT_PLAYING'
          state.base = performance.now() - body.startTimeMs
        } else if (route === 'sync-script/stop') state.operationalMode = 'SYNC_SCRIPT_PAUSED'
        else if (route === 'oscillate')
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
        if (state.operationalMode === 'SYNC_SCRIPT_PLAYING')
          state.syncScriptCurrentTime =
            Math.round(performance.now() - state.base) + (skew[name] ?? 0)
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
  return { pair, connect, button, log, states, fail, defer, feeds, uploads, starts, skew }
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
  const result = previewPair(
    'Ultra speed 50%, travel 80–100%, increase suction at the top, decrease suction at the bottom, Glide speed 15%',
    limits,
  )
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
  const last = pair.snapshot()
  assert.equal(last.lastManual.ultra, 25)
  assert.equal(last.holds.minus.count, 1)
  assert.equal(last.holds.minus.confirmed, 1)
  assert.ok(last.holds.minus.lastMs >= 10)
  assert.equal(last.holds.minus.totalMs, last.holds.minus.lastMs)
  assert.equal(states.glide.strokeMinusValve, false)
  assert.equal(states.ultra.operationalMode, 'OSCILLATOR_PAUSED')
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  await assert.rejects(pair.edit(initial))
})
test('Pairing ratings store only scored settings and hold summaries, with no device credentials', () => {
  const row = {
    ultra: 39,
    glide: 49,
    low: 50,
    high: 100,
    score: 7,
    resistance: 'yes',
    valve: 'closed',
    holds: { last: 'minus', minus: { lastMs: 140, totalMs: 360, count: 2, confirmed: 1 } },
  }
  const saved = savedRating({ ...row, ignored: 'extra', holds: { ...row.holds, ignored: 'extra' } })
  assert.deepEqual(saved, row)
  assert.equal(matchPair(saved, row), 0)
  assert.equal(matchPair(saved, { ...row, glide: 54 }), 1)
  assert.equal(matchPair(saved, { ...row, low: 0 }), 2)
  assert.equal(matchPair(saved, { ...row, glide: 100 }), 2)
  assert.equal(matchPair(saved, { ...row, glide: 50, low: 0 }), 3)
  assert.throws(() => savedRating({ ...row, score: 11 }))
  assert.throws(() =>
    savedRating({ ...row, holds: { minus: { ...row.holds.minus, confirmed: 3 } } }),
  )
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

const program = () =>
  compilePair(
    generatePair(
      '2 min, Ultra speed 15%, travel 20–80%, Glide speed 15%, more suction at the top, less suction at the bottom',
      limits,
    ).project,
    limits,
  )
const permit = () => true
test('Studio verifies both paused tracks before starting, uses two files, and coordinates pause and seek', async (t) => {
  const { pair, connect, log, states, starts, uploads } = fake(t)
  await connect()
  const p = program()
  await pair.playStudio(p, 0, false, permit)
  assert.equal(pair.snapshot().phase, 'running')
  for (const m of ['ultra', 'glide']) {
    assert.deepEqual(Object.keys(uploads[m]), ['actions'])
    assert.equal(uploads[m].actions.at(-1).at, p.end)
    assert.equal(states[m].syncScriptLoop, false)
    assert.equal(states[m].syncScriptOffsetTime, 0)
    assert.ok(log.indexOf(m + '/sync-script/offset') < log.indexOf('ultra/sync-script/start'))
  }
  assert.notDeepEqual(uploads.ultra, uploads.glide)
  await assert.rejects(pair.edit(initial))
  await assert.rejects(pair.stroke('minus'))
  await pair.pauseStudio()
  assert.ok(pair.paused)
  assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
  await assert.rejects(pair.start(initial, limits))
  await assert.rejects(pair.playStudio({ ...p, identity: 'changed' }, 1000, true, permit))
  await pair.playStudio(p, 5200, true, permit)
  assert.deepEqual(starts.slice(-2), [
    ['ultra', 5200],
    ['glide', 5200],
  ])
  assert.equal(log.filter((k) => k.endsWith('upload-funscript')).length, 2)
  await wait(60)
  assert.equal(states.glide.strokeMinusValve, false)
  await pair.stop()
  assert.equal(pair.snapshot().studio, undefined)
})
test('a delayed second upload cannot start motion after Stop', async (t) => {
  const { pair, connect, defer, starts } = fake(t)
  await connect()
  let unblock
  defer['glide/sync-script/upload-funscript'] = new Promise((r) => (unblock = r))
  const pending = pair.playStudio(program(), 0, false, permit)
  await wait(20)
  await pair.stop()
  unblock()
  await assert.rejects(pending)
  assert.deepEqual(starts, [])
})
test('failed upload never starts either motor, failed launch stops both', async (t) => {
  const { pair, connect, fail, starts, states, log } = fake(t)
  await connect()
  fail.add('glide/sync-script/upload-funscript')
  await assert.rejects(pair.playStudio(program(), 0, false, permit))
  assert.equal(starts.length, 0)
  fail.clear()
  fail.add('ultra/sync-script/start')
  await assert.rejects(pair.playStudio(program(), 0, false, permit))
  assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.ok(log.includes('ultra/sync-script/stop') && log.includes('glide/sync-script/stop'))
})
test('Studio closes an in-flight valve on pause and does not replay that cue on rewind', async (t) => {
  const { pair, connect, states, log } = fake(t)
  await connect()
  const p = program()
  await pair.playStudio(p, 850, false, permit)
  await wait(225)
  assert.equal(states.glide.strokeMinusValve, true)
  await pair.pauseStudio()
  assert.equal(states.glide.strokeMinusValve, false)
  const count = log.filter((k) => k.startsWith('glide/valve')).length
  await pair.playStudio(p, 850, true, permit)
  await wait(235)
  assert.equal(log.filter((k) => k.startsWith('glide/valve')).length, count)
  assert.equal(pair.snapshot().studio.skipped, 1)
  await pair.stop()
})
test('Clock checks avoid nearby open and close requests without delaying the next read', () => {
  const events = [
    { start: 1500, end: 1700 },
    { start: 2400, end: 2950 },
  ]
  assert.equal(clockDelay(events, 0, 0), 1350)
  assert.equal(clockDelay(events, 1, 1500), 1300)
  assert.equal(clockDelay(events, 2, 3000), 1500)
})
test('Idle timing reuses status requests and sends no control commands', async (t) => {
  const { pair, connect, log } = fake(t)
  await connect()
  await Promise.all([pair.ultra.pairPreflight(), pair.glide.pairPreflight()])
  for (const device of ['ultra', 'glide']) {
    assert.equal(pair.snapshot().idleReplies[device].length, 1)
    assert.equal(log.filter((k) => k === device + '/state').length, 2)
  }
  assert.ok(log.every((k) => /\/(info|state|connected)$/.test(k)))
})
test('A slow reply records the device, measured round trip and failed check after both stops', async (t) => {
  const { pair, connect, states } = fake(t)
  await connect()
  await pair.playStudio(program(), 0, false, permit)
  const original = pair.glide.trackClock.bind(pair.glide)
  pair.glide.trackClock = async () => ({ ...(await original()), latency: 551 })
  await wait(1780)
  assert.ok(pair.idle)
  const state = pair.snapshot()
  assert.match(state.message, /VacuGlide 2 reply took 1102 ms/)
  assert.equal(state.studio, undefined)
  assert.equal(state.readings.length, 2)
  const last = state.readings.at(-1)
  assert.ok(last.at >= 1200)
  assert.equal(last.glide, 1102)
  assert.equal(last.difference, undefined)
  assert.ok(last.problem)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.equal(states.glide.strokeMinusValve, false)
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /1102 ms/)
  assert.equal(pair.snapshot().readings.length, 1)
})
test('starting with clock skew stops both without opening a valve', async (t) => {
  const { pair, connect, skew, states, log } = fake(t)
  await connect()
  skew.glide = 420
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /clocks differ/)
  assert.ok(pair.idle)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.ok(!log.some((k) => k.startsWith('glide/valve')))
})
test('mid-run clock drift cancels future cues and closes both valves', async (t) => {
  const { pair, connect, skew, states } = fake(t)
  await connect()
  await pair.playStudio(program(), 0, false, permit)
  skew.ultra = 530
  await wait(1780)
  assert.ok(pair.idle)
  assert.match(pair.snapshot().message, /clocks differ/)
  assert.ok(pair.snapshot().readings.at(-1).difference > 250)
  assert.ok(pair.snapshot().readings.at(-1).problem)
  assert.equal(states.glide.strokeMinusValve, false)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
})
test('changed script after pause prevents a restart', async (t) => {
  const { pair, connect, states, starts } = fake(t)
  await connect()
  const p = program()
  await pair.playStudio(p, 0, false, permit)
  await pair.pauseStudio()
  states.ultra.syncScriptToken = 'different-script'
  await assert.rejects(pair.playStudio(p, 2500, true, permit), /paused script changed/)
  assert.equal(starts.length, 2)
  assert.ok(pair.idle)
})
test('button and failed stop interrupt an active script, neither can resume implicitly', async (t) => {
  const { pair, connect, button, fail, starts, states } = fake(t)
  await connect()
  await pair.playStudio(program(), 0, false, permit)
  fail.add('glide/sync-script/stop')
  button('ultra')
  await wait(60)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.deepEqual(pair.snapshot().faults, ['glide'])
  await assert.rejects(pair.playStudio(program(), 0, false, permit))
  fail.clear()
  await pair.stop()
  assert.equal(starts.length, 2)
  assert.ok(pair.idle)
})
