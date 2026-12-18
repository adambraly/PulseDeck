import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  compile,
  defaults,
  duration,
  generate,
  importMotion,
  factory,
  phase,
  locate,
  sample,
  validate,
} from '../src/engine.ts'
import {
  fromInches,
  inches,
  validVacuum,
  zone,
  pressureReading,
  STALE_AFTER_MS,
  vacuumLabel,
} from '../src/pressure.ts'
import { Controller } from '../desktop/controller.ts'
test('factory sessions and random sessions respect mechanical caps and precise timing', () => {
  let seed = 1
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (const p of [
    ...factory.slice(0, -1),
    ...Array.from({ length: 100 }, (_, i) =>
      generate(1 + (i % 30), 2 + (i % 11), 5 + (i % 96), 'Mixed', true, random),
    ),
  ]) {
    for (const model of ['ultra', 'glide']) {
      const speed = 1 + Math.floor(random() * 100)
      const { actions } = compile(p, { ...defaults, speed }, model)
      assert.equal(actions.at(-1).at, duration(p))
      for (let i = 1; i < actions.length; i++) {
        const dt = actions[i].at - actions[i - 1].at
        assert.ok(dt >= 70)
        assert.ok(
          Math.abs(actions[i].pos - actions[i - 1].pos) * 1000 <=
            dt * (model === 'ultra' ? 4 : 6) * speed + 0.00001,
        )
        if (model === 'ultra')
          assert.ok(actions[i].pos >= defaults.low && actions[i].pos <= defaults.high)
      }
    }
  }
})
test('timeline, seeks and breaks', () => {
  const p = factory[0],
    a = compile(p, defaults, 'ultra').actions
  assert.equal(locate(p, 360000).s.shape, 'Break')
  assert.equal(sample(a, 390000).velocity, 0)
  assert.equal(duration(p), 720000)
  assert.throws(() => compile(p, { ...defaults, minutes: 10 }, 'ultra'), /limit/)
  assert.throws(() => compile(p, { ...defaults, low: 85 }, 'ultra'))
})
test('import validates data, shapes and rate limits', () => {
  const p = importMotion('0,0\n100,100\n400,30\n', 'test.csv')
  assert.deepEqual(compile(p, defaults, 'ultra').actions.slice(0, 2), [
    { at: 0, pos: 15 },
    { at: 100, pos: 31 },
  ])
  const f = importMotion(JSON.stringify({ actions: p.points }), 'test.funscript')
  assert.deepEqual(p.points, f.points)
  assert.throws(() => validate({ ...p, phases: [{ shape: 'Bad', secs: 0.4, name: 'Bad' }] }))
  for (const s of [
    '0,50\n0,90',
    '0,2\n900,101',
    '0,-20\n999,20',
    '0,90\n-10,70',
    '0,\n10,0',
    '{}',
    '0,20\n2000,15\n1800,23',
  ])
    assert.throws(() => importMotion(s, 'file'))
})
test('pump requires deliberate limit and release ending, rejects motion files', () => {
  const p = factory.at(-1)
  assert.throws(() => compile(p, defaults, 'pump'), /vacuum/)
  assert.throws(() => compile(factory[0], defaults, 'pump'))
  assert.throws(
    () =>
      compile({ ...p, phases: [phase('Hold', 4, 1, 'Hold')] }, { ...defaults, vacuum: 1 }, 'pump'),
    /release/,
  )
  const { exercises } = compile(p, { ...defaults, vacuum: 1 }, 'pump')
  assert.equal(exercises.at(-1).type, 'REST')
  assert.equal(exercises[1].vacuumKpa, -1)
})
test('VacuPump dial conversions, zones, personal limit and retained release', () => {
  const template = factory.at(-1)
  assert.equal(fromInches(0), 0)
  assert.equal(fromInches(5), 16.931945)
  assert.equal(fromInches(17), 57.568613)
  assert.equal(defaults.vacuum, 0)
  for (let i = 1; i <= 34; i++) {
    const setting = i / 2
    const kpa = fromInches(setting)
    assert.equal(inches(kpa), setting)
    assert.equal(validVacuum(kpa), true)
    assert.equal(zone(setting), setting <= 6 ? 'green' : setting <= 10 ? 'yellow' : 'red')
    const plan = {
      ...template,
      phases: [phase('Hold', 5, kpa, 'Hold'), phase('Release', 5, 0, 'Break')],
    }
    const result = compile(plan, { ...defaults, vacuum: kpa }, 'pump')
    assert.equal(result.exercises[0].vacuumKpa, -kpa)
    assert.deepEqual(result.exercises[1], { type: 'REST', durationMs: 5000 })
    assert.throws(
      () => compile(plan, { ...defaults, vacuum: fromInches(setting - 0.5) }, 'pump'),
      /vacuum limit/,
    )
  }
  for (const value of [NaN, Infinity, -1, 0.1, 1.25, 17.5, 18, null, '5']) {
    assert.throws(() => fromInches(value))
  }
  for (const bad of [NaN, null, '5', Infinity, -10, 12, 60, 57.569]) {
    assert.throws(() => compile(template, { ...defaults, vacuum: bad }, 'pump'))
    assert.throws(() =>
      compile(
        { ...template, phases: [phase('x', 1, bad, 'Hold'), phase('r', 1, 0, 'Break')] },
        { ...defaults, vacuum: fromInches(17) },
        'pump',
      ),
    )
  }
})
test('legacy whole-kPa limits and projects keep exact pressure even after import and export', () => {
  for (let kpa = 1; kpa <= 10; kpa++) {
    const plan = {
      ...factory.at(-1),
      phases: [phase('Test', 2, kpa, 'Hold'), phase('End', 3, 0, 'Break')],
    }
    const read = readPlan('legacy.pulse.json', JSON.stringify(plan))
    const { exercises } = compile(read, { ...defaults, vacuum: kpa }, 'pump')
    assert.equal(exercises[0].vacuumKpa, -kpa)
  }
  assert.equal(vacuumLabel(5), '1.48 inHg')
  assert.equal(vacuumLabel(fromInches(5)), '5.0 inHg')
})
test('VacuPump sensor and target are distinct, signed and never replaced with a stale sample', () => {
  const device = {
    pressureAt: 1000,
    pressure: -3.386389,
    pressureTarget: -16.931945,
    mode: 'SYNC_PLAYING',
  }
  assert.deepEqual(pressureReading(device, 1100), {
    measured: '1.00 inHg',
    target: '5.00 inHg',
    fresh: true,
  })
  assert.equal(
    pressureReading({ ...device, pressure: 1 }, 1100).measured,
    '0.30 inHg above ambient',
  )
  assert.equal(
    pressureReading({ ...device, pressureTarget: undefined }, 1100).target,
    'Unavailable',
  )
  for (const [reading, now] of [
    [device, 1000 + STALE_AFTER_MS],
    [{ ...device, mode: 'UNREACHABLE' }, 1500],
    [{ ...device, pressureAt: undefined }, 1100],
    [{ ...device, pressure: NaN }, 1100],
  ]) {
    assert.equal(pressureReading(reading, now).measured, 'Unavailable')
    assert.equal(pressureReading(reading, now).fresh, false)
  }
})
function mock(model = 'ultra', override = {}) {
  const log = [],
    events = [],
    state = { operationalMode: model === 'pump' ? 'IDLE' : 'ONLINE_CONNECTED', currentVacuumKpa: 0 }
  if (model === 'glide') Object.assign(state, { strokePlusValve: false, strokeMinusValve: false })
  const type = { ultra: 'autoblow-ultra', glide: 'vacuglide', pump: 'vacupump' }[model]
  const cluster = 'us-east-1.autoblowapi.com'
  const paused = model === 'pump' ? 'SYNC_PAUSED' : 'SYNC_SCRIPT_PAUSED'
  const server = async (url, options) => {
    assert.equal(options.headers['x-device-token'], 'fake-credential')
    assert.equal(options.redirect, 'error')
    const path = new URL(url).pathname.split('/').at(-1)
    log.push(path)
    if (override[path]) return await override[path](state, options)
    if (!options.body) assert.equal(options.headers['Content-Type'], undefined)
    if (path === 'connected') return Response.json({ connected: true, cluster, deviceType: type })
    assert.equal(new URL(url).hostname, cluster)
    if (path === 'info')
      return Response.json({
        deviceType: type,
        firmwareVersion: '1.01',
        capabilities: [{ key: 'sync_script', value: '1' }],
      })
    if (path.startsWith('upload')) {
      if (model === 'pump') assert.equal(JSON.parse(options.body).exercises.at(-1).type, 'REST')
      else assert.ok(JSON.parse(await options.body.get('file').text()).actions.length > 1)
      state.operationalMode = paused
      state.syncScriptToken = 'fake-id'
    }
    if (path === 'loop') state.syncScriptLoop = JSON.parse(options.body).loop
    if (path === 'start')
      state.operationalMode = model === 'pump' ? 'SYNC_PLAYING' : 'SYNC_SCRIPT_PLAYING'
    if (path === 'stop') state.operationalMode = paused
    return Response.json(state)
  }
  const c = new Controller(model, 'fake-credential', (...args) => events.push(args), server)
  return { c, log, events, state }
}
for (const model of ['ultra', 'glide', 'pump'])
  test('read-only connect, upload, seek, stop and resume for ' + model, async (t) => {
    const { c, log, events } = mock(model)
    t.after(() => c.close())
    const p = model === 'pump' ? factory.at(-1) : factory[0],
      l = { ...defaults, vacuum: 1 }
    await c.connect()
    assert.deepEqual(log, ['connected', 'info', 'state'])
    await c.start(p, l, 0)
    assert.ok(c.active)
    await c.stop()
    assert.equal(events.at(-1)[0], 'stopped')
    await c.start(p, l, 500)
    await c.stop()
    assert.equal(log.filter((x) => x.startsWith('upload')).length, 1)
    assert.equal(log.filter((x) => x === 'start').length, 2)
  })
test('missing pressure can never be treated as a zero reading when connecting, starting or stopping', async (t) => {
  const { c, state, log } = mock('pump')
  t.after(() => c.close())
  state.currentVacuumKpa = null
  await assert.rejects(c.connect(), /Release/)
  state.currentVacuumKpa = 0
  await c.connect()
  const start = () => c.start(factory.at(-1), { ...defaults, vacuum: 1 }, 0)
  state.currentVacuumKpa = null
  await assert.rejects(start(), /Release/)
  assert.ok(!log.includes('start'))
  state.currentVacuumKpa = 0
  await start()
  state.currentVacuumKpa = null
  await assert.rejects(c.stop(), /Release unconfirmed/)
  assert.ok(c.uncertain)
  state.currentVacuumKpa = 0
  await c.stop()
  assert.equal(c.uncertain, false)
})
test('pump monitor updates readings and requests a stop if the measured pressure disappears', async (t) => {
  const { c, state, log } = mock('pump')
  t.after(() => c.close())
  await c.connect()
  await c.start(factory.at(-1), { ...defaults, vacuum: 1 }, 0)
  state.currentVacuumKpa = -0.9
  state.targetVacuumKpa = -1
  await c.poll()
  assert.equal(c.device.pressure, -0.9)
  assert.equal(c.device.pressureTarget, -1)
  assert.ok(c.device.pressureAt)
  state.currentVacuumKpa = null
  await c.poll()
  assert.equal(c.active, false)
  assert.ok(log.includes('stop'))
  assert.equal(c.uncertain, true)
})
test('unexpected hosts and model mismatch are blocked before sending credentials again', async () => {
  for (const [cluster, deviceType] of [
    ['evil.test', 'autoblow-ultra'],
    ['us-east-1.autoblowapi.com', 'vacuglide'],
  ]) {
    const { c, log } = mock('ultra', {
      connected: () => Response.json({ connected: true, cluster, deviceType }),
    })
    await assert.rejects(c.connect())
    assert.equal(log.length, 1)
  }
})
test('stop cancels an in-flight upload and never starts afterwards', async () => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers()
  const { c, log } = mock('ultra', {
    'upload-funscript': async () => {
      started.resolve()
      await gate.promise
      return Response.json({ syncScriptToken: 'x', operationalMode: 'SYNC_SCRIPT_PAUSED' })
    },
  })
  await c.connect()
  const pending = c.start(factory[0], defaults, 0)
  await started.promise
  await c.stop()
  gate.resolve()
  await assert.rejects(pending, /cancelled/)
  assert.ok(!log.includes('start'))
  c.close()
})
test('a late start is followed by another stop and confirmation', async () => {
  const gate = Promise.withResolvers(),
    started = Promise.withResolvers()
  const { c, log, state } = mock('ultra', {
    start: async (s) => {
      started.resolve()
      await gate.promise
      s.operationalMode = 'SYNC_SCRIPT_PLAYING'
      return Response.json(s)
    },
  })
  await c.connect()
  const pending = c.start(factory[0], defaults, 0)
  await started.promise
  const stop = c.stop()
  gate.resolve()
  await Promise.all([assert.rejects(pending, /cancelled/), stop])
  assert.equal(state.operationalMode, 'SYNC_SCRIPT_PAUSED')
  assert.equal(log.filter((x) => x === 'stop').length, 2)
  c.close()
})
test('unconfirmed stop latches a warning and blocks restart until verified', async (t) => {
  const override = { stop: () => new Response(null, { status: 429 }) }
  const { c, events } = mock('ultra', override)
  t.after(() => c.close())
  await c.connect()
  await c.start(factory[0], defaults, 0)
  await assert.rejects(c.stop(), /unconfirmed/)
  assert.equal(events.at(-1)[0], 'warning')
  await assert.rejects(c.start(factory[0], defaults, 0), /confirmed/)
  delete override.stop
  await c.stop()
  assert.ok(!c.uncertain)
})
import { checkLength, fitToVideo, matches, blockReason } from '../src/sync.ts'
test('both reported mismatches are blocked, bounded tolerance accepts small differences', () => {
  assert.throws(() => checkLength(146000, 371000), /mismatch/)
  assert.throws(() => checkLength(720000, 371000), /mismatch/)
  assert.equal(checkLength(366000, 371000), 371000)
  assert.throws(() => checkLength(365999, 371000))
  assert.equal(checkLength(10200, 10000), 10000)
  assert.throws(() => checkLength(10201, 10000))
  assert.throws(() => checkLength(1000, NaN))
  assert.match(blockReason({ name: 'test', ms: 10000 }, false), /No script/)
})
test('pairing uses the full filename stem and fit is non-destructive and bounded', () => {
  const long = 'a'.repeat(100)
  assert.ok(matches(long + '.mp4', long.toUpperCase() + '.funscript'))
  assert.ok(matches('A.mov', 'a.pulse.json'))
  assert.ok(!matches(long + '.mp4', long + ' edited.csv'))
  const a = importMotion('0,20\n1000,80\n2800,40', 'a.csv')
  const fit = fitToVideo(a, 3000)
  assert.equal(duration(a), 2800)
  assert.equal(duration(fit), 3000)
  assert.deepEqual(fit.points, a.points)
  assert.throws(() => fitToVideo(a, 7000))
  assert.equal(duration(fitToVideo(importMotion('0,0\n70,100\n1050,0', 'b.csv'), 1000)), 1000)
})
test('outro fitting keeps a delayed start, dense cues and the final action at the original times', () => {
  const actions = [
    { at: 15000, pos: 20 },
    { at: 15200, pos: 80 },
    { at: 420000, pos: 80 },
    { at: 420040, pos: 20 },
    { at: 899910, pos: 80 },
    { at: 900000, pos: 20 },
  ]
  const plan = readPlan('outro.funscript', JSON.stringify({ actions }))
  const source = structuredClone(plan)
  const video = 912000
  const limits = { ...defaults, speed: 100, low: 0, high: 100 }
  assert.throws(() => compilePlayback(plan, limits, 'ultra', video, true), /mismatch/)
  const adjusted = fitToVideo(plan, video)
  for (const model of ['ultra', 'glide']) {
    const data = compilePlayback(adjusted, limits, model, video, true)
    assert.deepEqual(data.actions, [{ at: 0, pos: 20 }, ...actions, { at: video, pos: 20 }])
  }
  assert.deepEqual(plan, source)
  assert.throws(() => fitToVideo(plan, 0))
  assert.throws(() => fitToVideo(plan, video + 0.5))
  assert.throws(() => fitToVideo(plan, duration(plan)))
})
test('end trimming retains the original clock and interpolates the cut point only', () => {
  const plan = importMotion('0,30\n130,90\n9000,0\n10500,90', 'long.csv')
  const adjusted = fitToVideo(plan, 10000)
  assert.deepEqual(adjusted.points, [...plan.points.slice(0, 3), { at: 10000, pos: 60 }])
  assert.equal(plan.points.at(-1).at, 10500)
  assert.equal(duration(adjusted), 10000)
  const exact = fitToVideo(importMotion('0,50\n10000,80\n10500,50', 'cut.csv'), 10000)
  assert.deepEqual(exact.points, [
    { at: 0, pos: 50 },
    { at: 10000, pos: 80 },
  ])
  assert.throws(() => fitToVideo(factory[0], 760000))
})
test('live seek reuses the confirmed script and a stopped device cannot be restarted by seeking', async (t) => {
  const { c, log } = mock()
  t.after(() => c.close())
  await c.connect()
  await assert.rejects(c.start(factory[0], defaults, 0, 371000), /mismatch/)
  assert.ok(!log.includes('start'))
  await c.start(factory[0], defaults, 0, 720000)
  await c.seek(25000)
  assert.equal(log.filter((x) => x === 'start').length, 2)
  assert.equal(log.filter((x) => x === 'upload-funscript').length, 1)
  await c.stop()
  await assert.rejects(c.seek(35000))
  assert.equal(log.filter((x) => x === 'start').length, 2)
})
test('stop takes precedence over a seek still awaiting device state', async (t) => {
  const overrides = {},
    { c, log } = mock('ultra', overrides)
  t.after(() => c.close())
  await c.connect()
  await c.start(factory[0], defaults, 0, 720000)
  const gate = Promise.withResolvers()
  overrides.state = async (state) => {
    delete overrides.state
    await gate.promise
    return Response.json(state)
  }
  const pending = c.seek(3000)
  await c.stop()
  gate.resolve()
  await assert.rejects(pending, /cancelled/)
  assert.equal(log.filter((x) => x === 'start').length, 1)
})
test('manual speed, range, route and active settings limits', async (t) => {
  for (const model of ['ultra', 'glide']) {
    const overrides = {}
    const { c, log } = mock(model, overrides)
    t.after(() => c.close())
    const drive = { low: 15, high: 85, speed: 12, seconds: 20 }
    const route = model === 'ultra' ? 'oscillate' : 'target-speed'
    overrides[route] = (state, opt) => {
      const body = JSON.parse(opt.body)
      Object.assign(
        state,
        model === 'ultra'
          ? {
              operationalMode: 'OSCILLATOR_PLAYING',
              oscillatorTargetSpeed: body.speed,
              oscillatorLowPoint: body.minY,
              oscillatorHighPoint: body.maxY,
            }
          : { operationalMode: 'TARGET_SPEED_PLAYING', targetSpeed: body.targetSpeed },
      )
      return Response.json(state)
    }
    await c.connect()
    await assert.rejects(c.drive(drive))
    if (model === 'ultra') await assert.rejects(c.drive({ ...drive, low: 80 }, defaults))
    await c.drive(drive, defaults)
    await assert.rejects(c.drive({ ...drive, speed: 95 }))
    await assert.rejects(c.drive({ ...drive, seconds: 999 }))
    await c.drive({ ...drive, speed: 20 })
    assert.equal(log.filter((x) => x === route).length, 2)
    await c.stop()
    assert.equal(c.active, false)
  }
})
import { compilePlayback, candidates, readPlan } from '../src/sync.ts'
test('video-clock playback preserves dense actions, intro and outro while bypassing session caps', () => {
  const actions = [
    { at: 10000, pos: 0 },
    { at: 12000, pos: 0 },
    { at: 12060, pos: 15 },
    { at: 12120, pos: 0 },
    { at: 360000, pos: 100 },
  ]
  const plan = readPlan('file.funscript', JSON.stringify({ actions, metadata: { duration: 371 } }))
  assert.equal(duration(plan), 371000)
  const source = structuredClone(plan)
  const full = { ...defaults, speed: 100, low: 0, high: 100, minutes: 1 }
  const data = compilePlayback(plan, full, 'ultra', 371500, true)
  assert.deepEqual(data.actions, [{ at: 0, pos: 0 }, ...actions, { at: 371500, pos: 100 }])
  assert.throws(() => compilePlayback(plan, defaults, 'ultra', 371500, true))
  const custom = compilePlayback(plan, { ...defaults, minutes: 1 }, 'ultra', 371500, false)
  assert.ok(
    custom.actions.every(
      (pt, i) => pt.pos >= 15 && pt.pos <= 85 && (!i || pt.at - custom.actions[i - 1].at >= 70),
    ),
  )
  assert.deepEqual(plan, source)
  assert.throws(() => compilePlayback(plan, full, 'ultra', 180000, true), /mismatch/)
  assert.throws(() => compile(plan, full, 'ultra'), /session limit/)
})
test('valid short gaps survive import and only device preparation applies the requested caps', () => {
  let points = [{ at: 0, pos: 80 }]
  for (let i = 1; i <= 2000; i++) points.push({ at: i * 40, pos: (i * 37) % 101 })
  const p = importMotion(JSON.stringify({ actions: points }), 'clip.funscript')
  const capped = compile(p, defaults, 'ultra').actions
  assert.ok(capped.length < points.length)
  assert.equal(capped.at(-1).at, 80000)
  for (let i = 1; i < capped.length; i++) {
    const dt = capped[i].at - capped[i - 1].at
    assert.ok(dt >= 70 && Math.abs(capped[i].pos - capped[i - 1].pos) * 1000 <= dt * 160)
  }
  assert.deepEqual(p.points, points)
})
test('technical tags match uniquely, exact names win and scene numbers stay distinct', () => {
  const video = 'Clip 2 [4K60] - [Release Group].mp4',
    key = (x) => x
  assert.ok(matches(video, 'Clip 2.funscript'))
  assert.ok(!matches(video, 'Clip 3.funscript'))
  assert.ok(!matches(video, 'Clip 2 alternate.funscript'))
  assert.ok(matches('Clip 2.1080p.mp4', 'Clip 2.csv'))
  const files = ['Clip 2.csv', 'Clip 2 [4K].funscript']
  assert.equal(candidates(video, files, key).length, 2)
  const direct = video.replace('.mp4', '.funscript')
  assert.deepEqual(candidates(video, [...files, direct], key), [direct])
})
test('timer off does not schedule a stop and slider updates cannot start an idle device', async (t) => {
  const { c, log } = mock('ultra', {
    oscillate: (state, opt) => {
      const { speed, minY, maxY } = JSON.parse(opt.body)
      return Response.json(
        Object.assign(state, {
          operationalMode: 'OSCILLATOR_PLAYING',
          oscillatorTargetSpeed: speed,
          oscillatorLowPoint: minY,
          oscillatorHighPoint: maxY,
        }),
      )
    },
  })
  t.after(() => c.close())
  await c.connect()
  const drive = { low: 20, high: 70, speed: 20, seconds: 0 }
  await c.drive(drive, defaults)
  assert.equal(c.deadline, Infinity)
  assert.equal(c.timer, undefined)
  await c.drive({ ...drive, speed: 21 })
  assert.equal(log.filter((x) => x === 'oscillate').length, 2)
  await c.stop('handoff', true)
  await assert.rejects(c.drive(drive))
  assert.ok(!c.active)
})
