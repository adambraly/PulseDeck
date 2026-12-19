import { test } from 'node:test'
import assert from 'node:assert/strict'
import { defaults, validateDrive } from '../src/engine.ts'
import {
  advance,
  choices,
  every,
  fitPilot,
  leaveOverride,
  newCourse,
  openers,
  pattern,
  pilotCommand,
  pilotLibrary,
  pilotView,
  region,
} from '../src/autopilot.ts'
import { boundsFor, LiveConfirmations } from '../desktop/confirmations.ts'
import { Controller } from '../desktop/controller.ts'

const p = fitPilot(undefined, defaults)
const start = newCourse(23)
test('Autopilot settings and libraries keep only preferences and clamp to new limits', () => {
  assert.equal(p.minutes, 0)
  assert.equal(p.opening, 'Gradual build')
  assert.equal(fitPilot({ opening: 'unrecognized' }, defaults).opening, p.opening)
  const prefs = pilotLibrary({
    current: { ...p, opening: 'Random' },
    profiles: [{ name: 'Saved', settings: { ...p, opening: 'Pendulum' } }],
    hidePreview: true,
  })
  assert.equal(prefs.current.opening, 'Random')
  assert.equal(prefs.profiles[0].settings.opening, 'Pendulum')
  assert.equal(prefs.hidePreview, true)
  assert.equal(p.max, defaults.speed)
  const saved = pilotLibrary({
    current: { ...p, intensity: 'fast', minutes: 90, override: true },
    profiles: [
      { name: '  Home ', settings: { ...p, max: 95, high: 99 } },
      { name: 'HOME', settings: p },
      null,
      { name: '', settings: p },
    ],
  })
  assert.equal(saved.profiles.length, 1)
  assert.equal(saved.profiles[0].name, 'Home')
  assert.equal(saved.current.intensity, 'Medium')
  assert.ok(!('override' in saved.current))
  assert.equal(fitPilot(saved.current, defaults).minutes, defaults.minutes)
  assert.deepEqual(fitPilot(saved.profiles[0].settings, defaults), p)
  assert.equal(fitPilot({ ...p, min: 70 }, defaults).min, 40)
})
test('all planned steps respect speed, travel and minimum span even at the narrowest settings', () => {
  for (const l of [
    defaults,
    { ...defaults, low: 47, high: 57, speed: 1 },
    { ...defaults, low: 0, high: 100, speed: 100 },
  ]) {
    for (const area of choices.area)
      for (const variation of choices.variation)
        for (const intensity of choices.intensity) {
          const settings = fitPilot({ area, variation, intensity, low: 27, high: 58 }, l)
          for (let round = 0; round < 12; round++) {
            const c = { ...start, round }
            const block = pattern(settings, l, c)
            assert.ok(block.ms > 0)
            for (const s of block.steps) {
              validateDrive(pilotCommand(s, 0), l, 'ultra')
              assert.ok(s.speed >= settings.min && s.speed <= settings.max)
              if (area !== 'Dynamic') {
                const b = region(area, settings, l)
                assert.deepEqual([s.low, s.high], [b.low, b.high])
              }
              assert.ok(s.ms >= 2000)
            }
          }
        }
  }
})
test('the next pattern is reproducible, Skip changes it and recovery follows its own cadence', () => {
  for (const recovery of choices.recovery)
    for (const variation of choices.variation) {
      const settings = { ...p, recovery, variation }
      let c = start
      const seen = new Set()
      for (let i = 1; i <= 24; i++) {
        const a = pattern(settings, defaults, c)
        const next = advance(c, c.since + a.ms)
        const b = pattern(settings, defaults, next)
        seen.add(a.name)
        assert.notEqual(a.name, b.name)
        assert.deepEqual(a, pattern(settings, defaults, c))
        const expected = i % every[recovery] === 0
        assert.equal(a.steps.at(-1).name === 'Recovery', expected)
        if (expected) assert.equal(a.steps.at(-1).speed, settings.min)
        const preview = pilotView(settings, defaults, c, next.since - 1)
        assert.equal(preview.nextName, b.name)
        assert.deepEqual(preview.next, b.steps[0])
        assert.equal(preview.remaining, 1)
        assert.ok(pilotView(settings, defaults, c, next.since).done)
        c = next
      }
      assert.deepEqual([...seen].sort(), openers.slice(1).sort())
    }
})
test('openers preview exactly as played and stay selected across changes to the motion controls', () => {
  const names = openers.slice(1)
  assert.equal(names.length, 12)
  for (const opening of names)
    for (const variation of choices.variation) {
      const options = { ...p, opening, variation }
      const preview = pilotView(options, defaults, start, 0)
      assert.equal(preview.block.name, opening)
      assert.deepEqual(preview.target, preview.block.steps[0])
      assert.equal(
        pattern({ ...options, area: 'Base', transition: 'Mixed' }, defaults, start).name,
        opening,
      )
      assert.equal(
        pattern({ ...options, area: 'Head', intensity: 'High' }, defaults, start).name,
        opening,
      )
      assert.deepEqual(
        pilotView(options, defaults, { ...start, seconds: 0, applied: preview.target }, 0),
        preview,
      )
    }
})
test('shuffled rounds use all twelve, mix families, and never repeat across boundaries', () => {
  const pool = openers.slice(1)
  const first = new Set()
  const routes = new Set()
  for (let seed = 0; seed < 48; seed++) {
    const course = newCourse(seed)
    const options = { ...p, opening: 'Random' }
    const order = Array.from(
      { length: pool.length * 4 },
      (_, round) => pattern(options, defaults, { ...course, round }).name,
    )
    first.add(order[0])
    assert.equal(pattern({ ...options, variation: 'Bold' }, defaults, course).name, order[0])
    assert.ok(order.every((name, i) => !i || name !== order[i - 1]))
    for (let i = 0; i < order.length; i += pool.length)
      assert.equal(new Set(order.slice(i, i + pool.length)).size, pool.length)
    routes.add(order.slice(1, 6).join('/'))
  }
  assert.equal(first.size, 12)
  assert.ok(routes.size > 30)
})
test('added patterns have distinct contours with early or middle plateaus and a falling tail', () => {
  const contours = new Set()
  for (const opening of openers.slice(7)) {
    const options = { ...p, opening, intensity: 'High', transition: 'Abrupt', area: 'Full' }
    const { steps } = pattern(options, defaults, start)
    const peak = steps.findIndex((s) => s.name === 'Plateau')
    assert.ok(peak >= 0 && peak < steps.length - 1)
    assert.equal(steps[peak].speed, p.max)
    assert.ok(steps.at(-1).speed < steps[peak].speed)
    contours.add(steps.map((s) => s.speed).join('/'))
  }
  assert.equal(contours.size, 6)
})
test('edge strength, intensity and transition style change distinct properties', () => {
  const play = (delta) => pattern({ ...p, recovery: 'Often', ...delta }, defaults, start).steps
  const gentle = play({ edge: 'Gentle' }),
    intense = play({ edge: 'Intense' })
  assert.ok(gentle.at(-1).ms > intense.at(-1).ms)
  assert.ok(
    gentle.find((s) => s.name === 'Plateau').ms < intense.find((s) => s.name === 'Plateau').ms,
  )
  assert.ok(play({ transition: 'Smooth' }).some((s) => s.name === 'Transition'))
  assert.ok(!play({ transition: 'Abrupt' }).some((s) => s.name === 'Transition'))
  const peaks = choices.intensity.map((intensity) =>
    Math.max(...play({ intensity }).map((s) => s.speed)),
  )
  assert.ok(peaks.slice(1).every((v, i) => v > peaks[i]))
  assert.equal(peaks.at(-1), p.max)
})
test('finisher freezes the underlying step, honors custom boundaries and returns without catch-up', () => {
  const settings = { ...p, area: 'Custom', min: 7, max: 34, low: 31, high: 67 }
  const c = { ...start, overrideAt: 1250 }
  const v = pilotView(settings, defaults, c, 69000)
  assert.deepEqual(v.target, { speed: 34, low: 31, high: 67 })
  assert.equal(v.done, false)
  const after = pilotView(settings, defaults, leaveOverride(c, 69000), 69000)
  assert.deepEqual(after, pilotView(settings, defaults, start, 1250))
  assert.deepEqual(pilotView({ ...settings, area: 'Base' }, defaults, c, 69000).target, {
    speed: 34,
    low: 15,
    high: 85,
  })
})
test('timer and approvals are independent from Manual Drive, other devices and untimed runs', () => {
  const timed = pilotCommand({ speed: 22, low: 15, high: 85 }, 600)
  const manual = { speed: 22, low: 15, high: 85, seconds: 20 }
  validateDrive(timed, defaults, 'ultra')
  assert.throws(() => validateDrive({ ...timed, seconds: 1801 }, defaults, 'ultra'))
  assert.throws(() => validateDrive({ ...manual, seconds: 600 }, defaults, 'ultra'))
  for (const model of ['glide', 'pump']) assert.throws(() => validateDrive(timed, defaults, model))
  const confirm = new LiveConfirmations()
  const b = (d) => boundsFor('ultra', defaults, { drive: d })
  confirm.started(b(timed))
  assert.equal(confirm.needs(b({ ...timed, seconds: 410 })), false)
  assert.equal(confirm.needs(b({ ...timed, seconds: 601 })), true)
  assert.equal(confirm.needs(b({ ...timed, seconds: 0 })), true)
  assert.equal(confirm.needs(b(manual)), true)
  confirm.started(b({ ...timed, seconds: 0 }))
  assert.equal(confirm.needs(b({ ...manual, seconds: 0 })), true)
})

async function rig(t) {
  const state = { operationalMode: 'ONLINE_CONNECTED' },
    writes = []
  const info = { deviceType: 'autoblow-ultra', firmwareVersion: '1.11' }
  let hold, stream
  const notices = []
  const server = async (url, opt) => {
    if (new URL(url).pathname.endsWith('/stream'))
      return new Response(
        new ReadableStream({
          start(s) {
            stream = s
            opt.signal.addEventListener('abort', () => s.close())
          },
        }),
      )
    const route = new URL(url).pathname.split('/').at(-1)
    if (route === 'connected')
      return Response.json({ ...info, connected: true, cluster: 'us-east-1.autoblowapi.com' })
    if (route === 'info') return Response.json(info)
    if (route === 'oscillate') {
      const body = JSON.parse(opt.body)
      writes.push(body)
      if (hold) await hold.promise
      Object.assign(state, {
        operationalMode: 'OSCILLATOR_PLAYING',
        oscillatorTargetSpeed: body.speed,
        oscillatorLowPoint: body.minY,
        oscillatorHighPoint: body.maxY,
      })
    }
    if (route === 'stop') state.operationalMode = 'OSCILLATOR_PAUSED'
    return Response.json(state)
  }
  const c = new Controller('ultra', 'test-only', (name) => notices.push(name), server)
  t.after(() => c.close())
  await c.connect()
  const press = () =>
    stream.enqueue(new TextEncoder().encode('event: pause-button-pressed\r\ndata: {}\r\n\r\n'))
  return { c, state, writes, delay: () => (hold = Promise.withResolvers()), notices, press }
}
test('pilot commands require the Ultra button feed, reject outside edits and cannot restart a stopped motor', async (t) => {
  const { c, state, writes } = await rig(t)
  const cmd = pilotCommand({ speed: 23, low: 15, high: 85 }, 0)
  await assert.rejects(c.drive(cmd, defaults), /button/)
  c.device.events = true
  await c.drive(cmd, defaults)
  await assert.rejects(c.drive({ speed: 20, low: 15, high: 85, seconds: 0 }), /mode changed/)
  state.oscillatorTargetSpeed = 24
  await assert.rejects(c.drive({ ...cmd, speed: 32 }), /outside Autopilot/)
  assert.equal(c.active, false)
  assert.equal(state.operationalMode, 'OSCILLATOR_PAUSED')
  await assert.rejects(c.drive(cmd))
  assert.equal(writes.length, 1)
})
test('a late adjustment cannot override an in-flight stop', async (t) => {
  const { c, state, writes, delay } = await rig(t)
  c.device.events = true
  const cmd = pilotCommand({ speed: 21, low: 15, high: 85 }, 0)
  await c.drive(cmd, defaults)
  const gate = delay()
  const edit = c.drive({ ...cmd, speed: 29 })
  await new Promise((r) => setImmediate(r))
  assert.equal(writes.length, 2)
  const stopped = c.stop()
  const cancelled = assert.rejects(edit, /cancelled/)
  gate.resolve()
  await Promise.all([stopped, cancelled])
  assert.equal(c.active, false)
  assert.equal(state.operationalMode, 'OSCILLATOR_PAUSED')
})
test('physical pause cancels a pending Autopilot edit and waits for verified idle before allowing resume', async (t) => {
  const { c, state, notices, press, delay } = await rig(t)
  c.watch()
  await new Promise((r) => setImmediate(r))
  const cmd = pilotCommand({ speed: 21, low: 15, high: 85 }, 0)
  await c.drive(cmd, defaults)
  const gate = delay()
  const cancelled = assert.rejects(c.drive({ ...cmd, speed: 28 }), /cancelled/)
  await new Promise((r) => setImmediate(r))
  press()
  await new Promise((r) => setImmediate(r))
  assert.ok(notices.includes('button-pausing'))
  assert.equal(c.canResumePilot, false)
  gate.resolve()
  await cancelled
  await new Promise((r) => setImmediate(r))
  assert.equal(state.operationalMode, 'OSCILLATOR_PAUSED')
  assert.equal(c.canResumePilot, true)
  await c.stop()
  assert.equal(c.canResumePilot, false)
})
test('independent controller deadline still stops an override and cannot be extended by edits', async (t) => {
  const { c, state } = await rig(t)
  c.device.events = true
  const cmd = pilotCommand({ speed: 19, low: 15, high: 85 }, 1)
  await c.drive(cmd, defaults)
  await assert.rejects(c.drive({ ...cmd, seconds: 0 }))
  await c.drive({ ...cmd, speed: 40 })
  await new Promise((resolve) => setTimeout(resolve, 1200))
  assert.equal(c.active, false)
  assert.equal(state.operationalMode, 'OSCILLATOR_PAUSED')
})
