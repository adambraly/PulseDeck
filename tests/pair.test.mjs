import { test } from 'node:test'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { PairLogs } from '../desktop/timingLog.ts'
import assert from 'node:assert/strict'
import { setTimeout as wait } from 'node:timers/promises'
import { Controller } from '../desktop/controller.ts'
import { PairController, clockDelay, clockEstimate } from '../desktop/pair.ts'
import { defaults } from '../src/engine.ts'
import { readPlan } from '../src/sync.ts'
import { savedRating, matchPair, pairLimits, pairCommands, initialPair } from '../src/paired.ts'
import { compilePair, generatePair, planPair, pairPrompts } from '../src/pairProject.ts'

const limits = pairLimits({ limits: defaults, glideLimits: { ...defaults, speed: 30 } })
const initial = initialPair(limits)
function fake(t, clockReply, logs) {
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
        if (clockReply && route === 'state' && state.operationalMode === 'SYNC_SCRIPT_PLAYING')
          return clockReply(name, { ...state }, options.signal)
        return Response.json(state)
      },
    )
    return client
  }
  pair = new PairController(member('ultra'), member('glide'), () => {}, undefined, logs)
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

test('paired Studio honors its project cap independently of an exhausted solo balance', async (t) => {
  const { pair, connect, log } = fake(t)
  await connect()
  const ledger = pair.glide.balance
  ledger.configure({ ...ledger.state.limits, minus: 1 })
  ledger.begin('minus', 300).finish(300, true)
  const p = program()
  p.events = []
  p.caps = { minusTotal: 1 }
  await pair.playStudio(p, 0, false, permit)
  assert.equal(pair.glide.pairPulse('minus', 100), true)
  await wait(180)
  assert.equal(pair.glide.pairPulse('minus', 100), false)
  assert.equal(ledger.state.count, -1)
  assert.equal(ledger.state.ms, -300)
  assert.equal(log.filter((k) => k === 'glide/valve/stroke-minus').length, 2)
  await pair.stop()
})

const movie = () => readPlan('test.csv', '0,10\n2000,50\n10000,20\n')
const startMovie = (pair, at = 0) => pair.playMedia(movie(), defaults, at, 10000, false, permit)
test('Paired video uploads and seeks only Ultra. Manual speed, holds and Glide stop leave video running', async (t) => {
  const { logs, files, read } = await logsFixture()
  await logs.configure(true)
  const { pair, connect, log, states, starts, uploads } = fake(t, undefined, logs)
  await connect()
  await assert.rejects(pair.mediaGlide('start', 15, limits.glide))
  await startMovie(pair, 100)
  assert.deepEqual(Object.keys(uploads), ['ultra'])
  assert.equal(pair.snapshot().media.glide, 0)
  await assert.rejects(pair.start(initial, limits))
  await assert.rejects(pair.playStudio(program(), 0, false, permit))
  await assert.rejects(pair.stroke('minus'))
  await assert.rejects(pair.mediaGlide('edit', 12, limits.glide))
  assert.ok(pair.videoRunning)
  await pair.mediaGlide('start', 17, limits.glide)
  const hold = pair.stroke('plus')
  await wait(30)
  assert.equal(states.glide.strokePlusValve, true)
  await pair.stroke(null)
  await hold
  await pair.mediaGlide('edit', 28, limits.glide)
  await pair.seekMedia(3500)
  assert.deepEqual(starts, [
    ['ultra', 100],
    ['ultra', 3500],
  ])
  assert.equal(states.glide.targetSpeed, 28)
  assert.equal(states.glide.strokePlusValve, false)
  await pair.mediaGlide('stop', 0)
  assert.ok(pair.videoRunning)
  assert.equal(pair.snapshot().media.glide, 0)
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.ok(!log.some((x) => x.startsWith('glide/sync-script') || x.includes('oscillate')))
  await pair.stop()
  const rows = await read((await files())[0])
  assert.equal(rows[0].mode, 'media')
  assert.equal(rows.at(-1).event, 'end')
  assert.equal(pair.snapshot().media, undefined)
  await startMovie(pair, 3500)
  assert.equal(pair.snapshot().media.glide, 0)
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  await pair.stop()
})
test('Paired movie stop cancels a pending Glide start and blocks a stale speed edit', async (t) => {
  const { pair, connect, states, defer, log } = fake(t)
  await connect()
  await startMovie(pair)
  let release
  defer['glide/target-speed'] = new Promise((resolve) => {
    release = resolve
  })
  const start = pair.mediaGlide('start', 20, limits.glide)
  await wait(25)
  assert.ok(log.includes('glide/target-speed'))
  const stopped = pair.stop()
  release()
  await Promise.all([assert.rejects(start), stopped])
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.ok(pair.idle)
  await assert.rejects(pair.mediaGlide('edit', 23, limits.glide))
})
test('Hardware stop, timer and a failed paired video seek stop both, including any held valve', async (t) => {
  const { pair, connect, states, button, fail } = fake(t)
  await connect()
  await startMovie(pair)
  await pair.mediaGlide('start', 17, limits.glide)
  const held = pair.stroke('minus')
  await wait(25)
  button('glide')
  await held
  await wait(50)
  assert.ok(pair.idle)
  assert.equal(states.glide.strokeMinusValve, false)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  await startMovie(pair, 9800)
  await pair.mediaGlide('start', 17, limits.glide)
  await wait(300)
  assert.ok(pair.idle)
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
  await startMovie(pair)
  await pair.mediaGlide('start', 18, limits.glide)
  fail.add('ultra/sync-script/start')
  await assert.rejects(pair.seekMedia(1000))
  assert.ok(pair.idle)
  assert.equal(states.glide.operationalMode, 'TARGET_SPEED_PAUSED')
})
test('Unconfirmed Glide stop during media interrupts Ultra and preserves the paired interlock', async (t) => {
  const { pair, connect, states, fail } = fake(t)
  await connect()
  await startMovie(pair)
  await pair.mediaGlide('start', 18, limits.glide)
  fail.add('glide/target-speed/stop')
  await assert.rejects(pair.mediaGlide('stop', 0))
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.deepEqual(pair.snapshot().faults, ['glide'])
  await assert.rejects(startMovie(pair))
  fail.clear()
  await pair.stop()
  assert.ok(pair.idle)
})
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
// Snapshot the state when the request starts. Deliberately let replies
// arrive out of order even if the HTTP transport received an abort.
function delayedClocks(t, delays, mutate = () => {}) {
  const requests = { ultra: [], glide: [] }
  const fixture = fake(t, async (name, state, signal) => {
    const i = requests[name].push(signal) - 1
    const ms = delays[name][i] ?? 0
    state.syncScriptCurrentTime += Math.round(ms / 2)
    state.motorTemperature = 20 + i
    mutate(name, i, state)
    if (ms) await wait(ms)
    return Response.json(state)
  })
  return { ...fixture, requests }
}

for (const [delay, lead] of [
  [1151, 21],
  [1300, 218],
]) {
  test(
    'One fresh pair recovers an Ultra delay of ' + delay + ' ms without another start',
    async (t) => {
      const { pair, connect, requests, starts, skew, log } = delayedClocks(t, {
        ultra: [delay, 34],
        glide: [33, 33],
      })
      await connect()
      skew.glide = lead
      const p = program()
      await pair.playStudio({ ...p, events: [] }, 0, false, permit)
      const s = pair.snapshot()
      const check = s.readings[0]
      assert.equal(s.phase, 'running')
      assert.equal(check.retry.original.ultra, undefined)
      assert.ok(check.retry.original.glide < 500)
      assert.ok(check.retry.elapsed >= 490 && check.retry.elapsed < 1000)
      assert.equal(s.lastCounts.recovered, 1)
      assert.ok(Math.abs(check.difference + lead) < 25)
      assert.ok(requests.ultra[0].aborted)
      assert.equal(requests.ultra.length, 2)
      assert.equal(requests.glide.length, 2)
      await wait(delay - 420)
      const later = pair.snapshot()
      assert.equal(later.phase, 'running')
      assert.equal(later.ultra.temp, 21)
      assert.equal(later.glide.temp, 21)
      assert.deepEqual(later.readings, s.readings)
      assert.equal(starts.length, 2)
      assert.equal(log.filter((k) => k.includes('upload-funscript')).length, 2)
      assert.ok(!log.some((k) => k.includes('/valve/')))
      await pair.stop()
    },
  )
}
test('A 568 ms Ultra reply and 33 ms Glide reply cannot establish the apparent 262 ms lead', () => {
  const ultra = { ms: 10022, mid: 284, latency: 284 }
  const glide = { ms: 10017, mid: 17, latency: 16.5 }
  assert.deepEqual(clockEstimate(ultra, glide), { difference: -262, noisy: true })
  assert.deepEqual(clockEstimate(glide, ultra), { difference: 262, noisy: true })
  assert.equal(clockEstimate({ ...ultra, latency: 120 }, { ...glide, latency: 130 }).noisy, true)
  assert.equal(clockEstimate({ ...ultra, latency: 15 }, glide).noisy, false)
  const edge = { ms: 10251, mid: 17.5, latency: 16.5 }
  const reference = { ms: 10000, mid: 17, latency: 16.5 }
  assert.equal(clockEstimate(edge, reference).difference, 251)
  assert.equal(clockEstimate(reference, edge).difference, -251)
})
for (const side of ['ultra', 'glide']) {
  test(
    'A late ' + side + ' reading cannot beat a fresh pair or corrupt the next cue',
    async (t) => {
      const { pair, connect, requests, log, states } = delayedClocks(
        t,
        {
          ultra: [side === 'ultra' ? 568 : 33, 170],
          glide: [side === 'glide' ? 568 : 33, 48],
        },
        (m, i, state) => {
          if (i === 0 && m === side) state.syncScriptCurrentTime -= 262
        },
      )
      await connect()
      const p = program()
      p.events = [
        { side: 'minus', start: 610, end: 920 },
        { side: 'plus', start: 950, end: 1280 },
      ]
      await pair.playStudio(p, 0, false, permit)
      const s = pair.snapshot()
      const r = s.readings[0]
      assert.equal(s.phase, 'running')
      assert.ok(r.retry.original[side] >= 500)
      assert.ok(r.ultra < 300 && r.glide < 200)
      assert.ok(Math.abs(r.difference) < 35)
      assert.equal(s.ultra.temp, 21)
      assert.equal(s.glide.temp, 21)
      assert.equal(s.lastCounts.recovered, 1)
      assert.equal(s.lastCounts.uncertain, 1)
      assert.equal(requests.ultra.length, 2)
      assert.equal(requests.glide.length, 2)
      await wait(385)
      assert.ok(!log.includes('glide/valve/stroke-minus'))
      assert.ok(states.glide.strokePlusValve)
      await pair.stop()
    },
  )
}
test('The fresh pair must pass even if the original came back inside one second', async (t) => {
  const { pair, connect, requests, states } = delayedClocks(t, {
    ultra: [610, 850],
    glide: [33, 10],
  })
  await connect()
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /within 1000 ms/)
  const s = pair.snapshot()
  assert.equal(s.phase, 'idle')
  assert.ok(s.readings[0].retry.original.ultra >= 500)
  assert.equal(s.readings[0].ultra, undefined)
  assert.equal(s.readings[0].difference, undefined)
  assert.equal(s.lastCounts.recovered, 0)
  assert.equal(requests.ultra.length, 2)
  assert.ok(requests.ultra[1].aborted)
  assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
})
test('Two moderately delayed replies trigger one recheck even before the 500 ms timeout', async (t) => {
  const { pair, connect, requests } = delayedClocks(t, { ultra: [290, 25], glide: [280, 28] })
  await connect()
  await pair.playStudio({ ...program(), events: [] }, 0, false, permit)
  const s = pair.snapshot()
  assert.equal(s.lastCounts.recovered, 1)
  assert.ok(s.readings[0].retry.original.ultra < 500)
  assert.ok(s.readings[0].retry.original.glide < 500)
  assert.equal(requests.ultra.length, 2)
  await pair.stop()
})
test('Uncertain timing on both rounds stops without reporting false drift', async (t) => {
  const { pair, connect, requests, states } = delayedClocks(t, {
    ultra: [290, 290],
    glide: [270, 280],
  })
  await connect()
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /too slow to estimate/)
  const s = pair.snapshot()
  assert.equal(s.readings[0].noisy, true)
  assert.equal(s.readings[0].difference, undefined)
  assert.equal(s.lastCounts.recovered, 0)
  assert.equal(s.phase, 'idle')
  for (const m of ['ultra', 'glide']) {
    assert.equal(requests[m].length, 2)
    assert.equal(states[m].operationalMode, 'SYNC_SCRIPT_PAUSED')
  }
})
test('A misleading in-limit first estimate cannot hide a real gap on the fresh check', async (t) => {
  const { pair, connect, requests } = delayedClocks(
    t,
    { ultra: [521, 165], glide: [31, 42] },
    (m, i, state) => {
      if (m === 'glide') state.syncScriptCurrentTime += i === 0 ? 238 : 320
    },
  )
  await connect()
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /clocks differ/)
  const s = pair.snapshot()
  assert.equal(s.phase, 'idle')
  assert.equal(s.lastCounts.recovered, 0)
  assert.ok(s.readings[0].difference < -250)
  assert.equal(requests.ultra.length, 2)
})
test('Missing replies on opposite devices cannot be mixed across rounds or extend the deadline', async (t) => {
  const { pair, connect, requests, states } = delayedClocks(t, {
    ultra: [1300, 24],
    glide: [34, 840],
  })
  await connect()
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /within 1000 ms/)
  const s = pair.snapshot()
  assert.ok(pair.idle)
  assert.equal(s.readings[0].timedOut, true)
  assert.equal(s.readings[0].glide, undefined)
  assert.ok(s.readings[0].ultra < 500)
  assert.equal(s.readings[0].retry.original.ultra, undefined)
  assert.ok(s.readings[0].retry.original.glide < 500)
  assert.ok(s.readings[0].retry.elapsed >= 980 && s.readings[0].retry.elapsed < 1250)
  for (const m of ['glide', 'ultra']) {
    assert.equal(requests[m].length, 2)
    assert.ok(requests[m].every((signal) => signal.aborted))
    assert.equal(states[m].operationalMode, 'SYNC_SCRIPT_PAUSED')
  }
})
test('Clock disagreement on retry or a script change still stops both devices', async (t) => {
  for (const kind of ['drift', 'script']) {
    const { pair, connect, states, log } = delayedClocks(
      t,
      { ultra: [1200, 30], glide: [33, 35] },
      (m, i, s) => {
        if (m === 'glide' && i === 1) {
          if (kind === 'drift') s.syncScriptCurrentTime += 320
          else s.syncScriptToken = 'changed'
        }
      },
    )
    await connect()
    await assert.rejects(
      pair.playStudio(program(), 0, false, permit),
      kind === 'drift' ? /clocks differ/ : /changed script/,
    )
    assert.ok(pair.idle)
    assert.equal(pair.snapshot().lastCounts.recovered, 0)
    assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
    assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
    assert.ok(!log.some((k) => k.includes('/valve/')))
    pair.close()
  }
})
test('Stop during either round cancels outstanding requests and prevents stale playback', async (t) => {
  for (const elapsed of [125, 615]) {
    const { pair, connect, requests, starts } = delayedClocks(t, {
      ultra: [900, 350],
      glide: [32, 32],
    })
    await connect()
    const starting = assert.rejects(pair.playStudio(program(), 0, false, permit))
    await wait(elapsed)
    if (elapsed > 500) assert.ok(pair.snapshot().studio.retrying)
    await pair.stop()
    await starting
    await wait(950 - elapsed)
    assert.equal(requests.ultra.length, elapsed > 500 ? 2 : 1)
    assert.ok(requests.ultra.every((signal) => signal.aborted))
    assert.ok(pair.idle)
    assert.equal(starts.length, 2)
    assert.equal(pair.snapshot().readings.length, 0)
    pair.close()
  }
})
test('A mid-run retry closes an open pulse, skips missed cues and allows only future requests', async (t) => {
  const { pair, connect, log, states, requests } = delayedClocks(t, {
    ultra: [0, 1300, 315],
    glide: [0, 33, 30],
  })
  await connect()
  const p = program()
  p.events = [
    { side: 'minus', start: 1720, end: 2100 },
    { side: 'plus', start: 2200, end: 2390 },
    { side: 'minus', start: 2520, end: 2890 },
  ]
  await pair.playStudio(p, 0, false, permit)
  await wait(2060)
  assert.ok(pair.snapshot().studio.retrying)
  assert.equal(states.glide.strokeMinusValve, false)
  assert.equal(log.filter((k) => k === 'glide/valve/stroke-minus').length, 2)
  await wait(660)
  const s = pair.snapshot()
  assert.equal(s.phase, 'running')
  assert.equal(s.lastCounts.recovered, 1)
  assert.equal(s.lastCounts.uncertain, 1)
  assert.equal(s.lastCounts.sent, 2)
  assert.equal(requests.ultra.length, 3)
  assert.equal(requests.glide.length, 3)
  assert.ok(!log.includes('glide/valve/stroke-plus'))
  await pair.stop()
})
test('An explicit rate limit never triggers a second attempt', async (t) => {
  let reads = 0
  const { pair, connect, states } = fake(t, (name, state) => {
    reads++
    return name === 'ultra' ? new Response(null, { status: 429 }) : Response.json(state)
  })
  await connect()
  await assert.rejects(pair.playStudio(program(), 0, false, permit), /rate limit/)
  await wait(550)
  assert.equal(reads, 2)
  assert.equal(pair.snapshot().readings[0].retry, undefined)
  assert.equal(states.ultra.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.equal(states.glide.operationalMode, 'SYNC_SCRIPT_PAUSED')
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

async function logsFixture() {
  await mkdir('test-output', { recursive: true })
  const folder = await mkdtemp(join('test-output', 'timing-test-'))
  const logs = new PairLogs(folder, 'test')
  const files = async () => {
    await logs.flush()
    return (await readdir(logs.folder))
      .filter((name) => name.endsWith('.jsonl') && name.startsWith('paired-'))
      .sort()
  }
  const read = async (name) =>
    (await readFile(join(logs.folder, name), 'utf8'))
      .trimEnd()
      .split('\n')
      .map((line) => JSON.parse(line))
  return { folder, logs, files, read }
}
test('Timing files are opt-in, live-readable, private and retain the newest five runs', async () => {
  const { folder, logs, files, read } = await logsFixture()
  const baseline = { ultra: [10, 12], glide: [22, 24] }
  await logs.load()
  assert.equal(logs.start('manual', 0, baseline), undefined)
  assert.deepEqual(await readdir(folder), [])
  await logs.configure(true)
  const nextLaunch = new PairLogs(folder, 'test')
  await nextLaunch.load()
  assert.equal(nextLaunch.enabled, true)
  const other = join(logs.folder, 'notes.jsonl')
  await writeFile(other, 'unrelated')
  for (let i = 0; i < 7; i++) {
    const log = logs.start('studio', i, baseline)
    for (let j = 1; j <= 11; j++) {
      log.checking(j * 1000)
      log.reading({
        at: j * 1000,
        ultra: 31,
        glide: 45,
        difference: 1,
        secret: 'sensitive-sentinel',
      })
    }
    if (i === 0) {
      const rows = await read((await files())[0])
      assert.equal(rows.filter((x) => x.event === 'check').length, 11)
      assert.equal(rows.at(-1).atMs, 11000)
    }
    const reply = log.request('ultra', 'sensitive-sentinel', undefined, 'first')
    reply('ok', 200, {
      syncScriptCurrentTime: 11001,
      syncScriptToken: 'sensitive-sentinel',
      strokePlusValve: 'sensitive-sentinel',
    })
    log.finish('sensitive-sentinel', [])
    await logs.flush()
    await wait(2)
  }
  const names = await files()
  assert.equal(names.length, 5)
  assert.equal(await readFile(other, 'utf8'), 'unrelated')
  const runs = await Promise.all(names.map(read))
  assert.deepEqual(
    runs.map((rows) => rows[0].atMs),
    [2, 3, 4, 5, 6],
  )
  assert.ok(!JSON.stringify(runs).includes('sensitive-sentinel'))
  await logs.configure(false)
  await nextLaunch.load()
  assert.equal(nextLaunch.enabled, false)
  assert.equal(logs.start('studio', 0, baseline), undefined)
  assert.deepEqual(await files(), names)
})
test('Paired logging follows actual requests through pause, seek, resume, manual valves and stop', async (t) => {
  const { logs, files, read } = await logsFixture()
  await logs.configure(true)
  const { pair, connect, log } = fake(t, undefined, logs)
  await connect()
  assert.deepEqual(await files(), [])
  const p = program()
  const before = log.length
  await pair.playStudio(p, 850, false, permit)
  assert.equal(pair.snapshot().timingLog, 'recording')
  await wait(225)
  await pair.pauseStudio()
  await pair.playStudio(p, 5100, true, permit)
  await pair.stop('Stopped.')
  const list = await files()
  assert.equal(list.length, 1)
  const rows = await read(list[0])
  assert.equal(rows.filter((r) => r.event === 'check').length, 2)
  assert.equal(rows.filter((r) => r.event === 'pause').length, 1)
  assert.equal(rows.find((r) => r.event === 'resume').atMs, 5100)
  assert.equal(rows.at(-1).reason, 'user_stop')
  assert.equal(rows.at(-1).outstanding, 0)
  assert.equal(rows.at(-1).sent, 1)
  assert.equal(rows.find((r) => r.event === 'cue').result, 'sent')
  const requests = rows.filter((r) => r.event === 'request')
  assert.deepEqual(
    requests.map((r) => r.model + '/' + r.operation),
    log.slice(before),
  )
  for (const r of requests) {
    const response = rows.find((a) => a.event === 'reply' && a.id === r.id)
    assert.ok(response.tMs >= r.tMs && response.ms >= 0)
    assert.equal(response.status, 200)
  }
  assert.deepEqual(
    requests.filter((r) => r.operation.startsWith('valve/')).map((r) => r.open),
    [true, false],
  )
  assert.doesNotMatch(
    JSON.stringify(rows),
    /mock-script|fake-ultra|fake-glide|actions|session\.funscript|autoblowapi|x-device-token/i,
  )
  await pair.start(initial, limits)
  const held = pair.stroke('plus')
  await wait(28)
  await pair.stroke(null)
  await held
  await pair.stop('Stopped.')
  const manual = await read((await files()).at(-1))
  assert.equal(manual[0].mode, 'manual')
  assert.equal(manual.at(-1).checks, 0)
  assert.deepEqual(
    manual.filter((r) => r.operation === 'valve/stroke-plus').map((r) => r.open),
    [true, false],
  )
})
test('A timing log write failure never prevents playback or either stop', async (t) => {
  const { folder, logs } = await logsFixture()
  await writeFile(join(folder, 'Timing'), 'blocked folder')
  await writeFile(join(folder, 'paired-timing.enabled'), '')
  await logs.load()
  const { pair, connect, states } = fake(t, undefined, logs)
  await connect()
  await pair.playStudio(program(), 0, false, permit)
  await logs.flush()
  assert.equal(pair.snapshot().timingLog, 'error')
  assert.equal(pair.snapshot().phase, 'running')
  await pair.stop()
  for (const m of ['ultra', 'glide']) assert.equal(states[m].operationalMode, 'SYNC_SCRIPT_PAUSED')
})

test('paired valve edits take effect without restarting either motor or changing the timer', async (t) => {
  const { pair, connect, states, log } = fake(t)
  await connect()
  const pilot = { cadence: 'Off', direction: 'Both', width: 300 }
  assert.throws(() => pair.updatePilotValves(pilot))
  await pair.start({ ...initial, pilot }, limits)
  const before = pair.snapshot()
  const count = log.length
  const next = { cadence: 'Frequent', direction: 'Plus only', width: 100 }
  pair.updatePilotValves(next)
  assert.deepEqual(pair.snapshot().values.pilot, next)
  assert.equal(pair.snapshot().since, before.since)
  assert.equal(log.length, count)
  assert.equal(await pair.pilotPulse('minus', false), false)
  assert.equal(await pair.pilotPulse('plus', false), false)
  await pair.edit({ ...initial, pilot: next, glide: 21 })
  assert.equal(states.glide.targetSpeed, 21)
  assert.equal(await pair.pilotPulse('minus', true), true)
  assert.equal(states.glide.strokeMinusValve, false)
  await pair.stop()
  assert.throws(() => pair.updatePilotValves(next))
})

test('paired Autopilot and Manual Drive preserve an exhausted solo balance and respect cadence', async (t) => {
  const { pair, connect, log, states } = fake(t)
  await connect()
  const l = pair.glide.balance
  l.configure({ ...l.state.limits, plus: 1 })
  l.begin('plus', 300).finish(300, true)
  const pilot = { direction: 'Plus only', cadence: 'Frequent', width: 200 }
  await pair.start({ ...initial, pilot }, limits)
  await assert.rejects(pair.stroke('plus'))
  assert.equal(await pair.pilotPulse('minus', false), false)
  assert.equal(await pair.pilotPulse('plus', false), true)
  assert.equal(l.state.count, 1)
  assert.equal(l.state.ms, 300)
  assert.equal(await pair.pilotPulse('plus', true), true)
  assert.equal(await pair.pilotPulse('minus', true), true)
  assert.equal(l.state.count, 1)
  assert.equal(l.state.ms, 300)
  assert.equal(await pair.pilotPulse('plus', false), false)
  assert.equal(log.filter((x) => x === 'glide/valve/stroke-plus').length, 4)
  assert.equal(await pair.pilotPulse('plus', true), true)
  await pair.stop()
  assert.equal(states.glide.strokePlusValve, false)
  await pair.start(initial, limits)
  const before = log.length
  const hold = pair.stroke('plus')
  await wait(25)
  assert.equal(states.glide.strokePlusValve, true)
  await pair.stroke(null)
  await hold
  assert.equal(log.slice(before).filter((x) => x === 'glide/valve/stroke-plus').length, 2)
  assert.equal(l.state.count, 1)
  assert.equal(l.state.ms, 300)
  assert.equal(await pair.pilotPulse('minus', true), false)
  await pair.stop()
})
