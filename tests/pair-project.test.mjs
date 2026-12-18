import test from 'node:test'
import assert from 'node:assert/strict'
import { defaults } from '../src/engine.ts'
import {
  compilePair,
  generatePair,
  pairFrame,
  pairPrompts,
  pairPromptsFor,
  planPair,
  pairStarters,
  readPairProject,
} from '../src/pairProject.ts'
import { pairCommands } from '../src/paired.ts'

const l = { ultra: defaults, glide: { ...defaults, speed: 30 } }
const full = { ultra: { ...defaults, speed: 100, low: 0, high: 100 }, glide: defaults }
const overlap =
  'Ultra speed 50%, travel 80–100%, increase suction at the top, decrease suction at the bottom, Glide speed 15%'
const taps = () =>
  generatePair(
    '2 min, Ultra speed 15%, travel 20–80%, Glide speed 15%, more suction at the top, less suction at the bottom',
    l,
  ).project
const make = (i, limits = l) => generatePair(pairPrompts[i][1], limits).project
test('Paired examples pass timing checks and compile at default and full limits', () => {
  const unlimited = { ...full, glide: { ...defaults, speed: 100 } }
  for (const limits of [{ ultra: defaults, glide: defaults }, unlimited]) {
    for (const [label, prompt] of pairPromptsFor(limits)) {
      const project = generatePair(prompt, limits).project
      const timeline = planPair(project, limits)
      assert.deepEqual(timeline.issues, [], label)
      assert.doesNotThrow(() => compilePair(project, limits), label)
      if (label === 'Top and bottom') {
        assert.equal(project.steps[0].high, limits.ultra.high)
        assert.equal(project.steps[0].low, limits.ultra.high - 20)
        assert.deepEqual(
          timeline.events.slice(0, 2).map((e) => [e.side, e.start, e.end]),
          [
            ['minus', 500, 800],
            ['plus', 1000, 1300],
          ],
        )
        assert.ok(timeline.events.every((e, i, a) => !i || e.start > a[i - 1].end))
      }
    }
  }
})
test('Top and bottom adapts to a narrower travel range and lower Glide ceiling', () => {
  const limits = { ultra: { ...defaults, low: 30, high: 40 }, glide: { ...defaults, speed: 10 } }
  const project = generatePair(pairPromptsFor(limits)[1][1], limits).project
  const { low, high, speed, glide } = project.steps[0]
  assert.deepEqual([low, high, speed, glide], [30, 40, 5, 10])
  assert.doesNotThrow(() => compilePair(project, limits))
})
test('Wide travel follows each compiled direction and closes before turns', () => {
  const p = make(0)
  const t = planPair(p, l)
  assert.equal(t.events.length, 120)
  assert.equal(t.issues.length, 0)
  assert.equal(t.omitted, 0)
  for (const [i, e] of t.events.entries()) {
    assert.equal(e.start, t.motion[i].at)
    assert.equal(e.side, t.motion[i + 1].pos > t.motion[i].pos ? 'minus' : 'plus')
    assert.equal(e.end - e.start, 800)
    assert.equal(t.motion[i + 1].at - e.end, 200)
    assert.ok(e.end <= t.spans[e.index].end)
  }
  assert.deepEqual(compilePair(p, l).events, t.events)
  p.steps[0].speed = 30
  assert.equal(planPair(p, l).events[0].end, 300)
  p.steps[0].high = 40
  assert.throws(() => compilePair(p, l), /too fast/)
})
test('Travel directions can be reversed, capped, or set individually without changing endpoint taps', () => {
  const phrase =
    '15% speed, travel 20–80%, on the way up stroke plus, on the way down stroke minus, open for 400 ms'
  const p = generatePair(phrase, l).project
  const t = planPair(p, l)
  assert.deepEqual(
    t.events.slice(0, 2).map((e) => [e.side, e.start, e.end]),
    [
      ['plus', 0, 400],
      ['minus', 1000, 1400],
    ],
  )
  const down = generatePair('15% speed, travel 20–80%, less suction while going down', l).project
  assert.ok(planPair(down, l).events.every((e) => e.side === 'plus'))
  down.caps = { plusTotal: 1 }
  assert.throws(() => compilePair(down, l), /count limit/)
  assert.throws(() => generatePair(phrase + ', more suction at the bottom', l), /either travel/)
  assert.throws(() => generatePair(phrase + ', less suction during recovery', l), /either travel/)
  p.steps[0].base = true
  assert.throws(() => compilePair(p, l))
  assert.equal(taps().steps[0].follow, undefined)
})
test('Both tracks use one clock, including turns, valve edges and the last frame', () => {
  const t = planPair(taps(), l)
  assert.equal(t.duration, 120000)
  assert.equal(pairFrame(t, 0).pos, 20)
  assert.equal(pairFrame(t, 0).glide, 15)
  assert.equal(pairFrame(t, 0).ultra, 15)
  assert.equal(pairFrame(t, 1000).pos, 80)
  assert.equal(pairFrame(t, 1000).event.side, 'minus')
  assert.equal(pairFrame(t, 1300).event, undefined)
  assert.equal(pairFrame(t, 2000).event.side, 'plus')
  assert.equal(pairFrame(t, t.spans[1].start).span.index, 1)
  assert.equal(pairFrame(t, t.duration).glide, 0)
  assert.equal(pairFrame(t, t.duration).ultra, 0)
  assert.ok(t.events.every((e) => e.end <= t.spans[e.index].end))
})
test('Natural-language recovery and every third top arrival keep the full 10 minutes', () => {
  const phrase =
    '10 minutes, gradually increase speed from 30% to 80%, alternate between full travel and upper range, increase suction every third stroke, decrease suction during recovery.'
  const p = generatePair(phrase, full).project
  const t = planPair(p, full)
  assert.deepEqual(t.issues, [])
  assert.equal(t.duration, 600000)
  assert.equal(t.motion.at(-1).at, t.duration)
  assert.equal(p.steps[0].speed, 30)
  assert.equal(p.steps.at(-2).speed, 80)
  assert.equal(p.steps[2].low, 50)
  assert.equal(p.steps[0].every, 3)
  assert.equal(t.events[0].start, t.motion[5].at)
  for (const s of t.spans.filter((s) => s.step.name === 'Recovery')) {
    assert.equal(s.events.length, 1)
    assert.equal(s.events[0].side, 'plus')
    assert.equal(s.events[0].start, s.start)
  }
  assert.match(planPair(p, l).issues.join(' '), /Outside Ultra limits/)
})
test('Timed groups respect caps across phases and endpoints react to edits', () => {
  const t = planPair(make(3), l)
  assert.ok(t.events.length > 4)
  assert.deepEqual(
    t.spans[0].events.map((e) => e.start),
    [0, 3300, 6600],
  )
  assert.equal(t.spans[1].events[0].side, 'plus')
  const p = taps()
  p.steps[0].every = 2
  p.steps[0].speed = 10
  p.steps[0].secs = 26
  const edited = planPair(p, l)
  assert.equal(edited.events[0].start, 4500)
  assert.equal(edited.spans[1].start, 26000)
  p.caps = { minusTotal: 1 }
  assert.match(planPair(p, l).issues.join(' '), /count limit/)
})
test('Paired files round trip, preserve schedule, and cannot become manual commands', () => {
  for (const p of [...pairStarters(l), ...pairPrompts.map((_, i) => make(i))]) {
    const copy = readPairProject(JSON.stringify(p))
    assert.notEqual(copy.id, p.id)
    assert.deepEqual(planPair(copy, l), planPair(JSON.parse(JSON.stringify(p)), l))
    assert.throws(() => pairCommands(copy, l))
  }
  const p = make(0)
  for (const data of [
    { ...p, version: 2 },
    { ...p, steps: [] },
    { ...p, extra: 'unknown' },
    { ...p, steps: [{ ...p.steps[0], every: 0 }] },
    { ...p, steps: [{ ...p.steps[0], openMs: 1001 }] },
    { phases: [] },
    null,
  ])
    assert.throws(() => readPairProject(JSON.stringify(data)))
})
test('No endpoint commands without explicit cues, no silent limit expansion', () => {
  const p = make(4)
  assert.equal(planPair(p, l).events.length, 0)
  const unsafe = generatePair(overlap, l).project
  const t = planPair(unsafe, l)
  assert.equal(t.spans[0].step.speed, 50)
  assert.match(t.issues.join(' '), /no closure gap/)
  assert.match(t.issues.join(' '), /Outside Ultra/)
  assert.equal(planPair(make(0), { ...l, glide: { ...l.glide, minutes: 1 } }).issues.length, 1)
  assert.throws(() =>
    generatePair('Ultra speed 20%, more suction at the top, less suction at the top', l),
  )
  assert.throws(() =>
    generatePair('Ultra speed 20%, more suction at the top; Glide: motor only', l),
  )
  assert.throws(() => generatePair('Ultra speed 20%, more suction at the top, every 5 unknowns', l))
})
test('Two speed ceilings, independent caps and base semantics stay separate', () => {
  const p = generatePair(
    'Ultra max speed, full travel, Glide max speed, less suction at the base',
    l,
  ).project
  assert.equal(p.steps[0].speed, 40)
  assert.equal(p.steps[0].glide, 30)
  assert.match(planPair(p, l).issues.join(' '), /absolute base/)
  const capped = generatePair(
    'Ultra 15%, full travel, increase suction at the top, no more than 2 stroke minus total',
    l,
  ).project
  assert.equal(capped.steps[0].speed, 15)
  assert.equal(capped.caps.minusTotal, 2)
  assert.match(planPair(capped, l).issues.join(' '), /count limit/)
})
test('live pair export validates both limits, first holds, window conflicts and action rates', () => {
  const p = make(0)
  assert.throws(() => compilePair(generatePair(overlap, full).project, full), /closure gap/)
  assert.throws(() => compilePair(p, { ...l, glide: { ...l.glide, speed: 10 } }), /Glide speed/)
  assert.throws(() => compilePair(p, { ...l, ultra: { ...l.ultra, low: 25 } }), /Outside Ultra/)
  p.steps[0] = { ...p.steps[0], shape: 'Break', top: 'off', bottom: 'off', follow: undefined }
  const program = compilePair(p, l)
  assert.equal(JSON.parse(program.keys.ultra).actions[0].pos, l.ultra.low)
  for (const preset of pairStarters(l)) {
    const run = compilePair(preset, l)
    for (const [device, data] of Object.entries(run.keys)) {
      const { actions } = JSON.parse(data)
      assert.equal(actions.at(-1).at, run.end)
      assert.ok(
        actions
          .slice(1)
          .every(
            (v, i) =>
              v.at - actions[i].at >= 70 &&
              Math.abs(v.pos - actions[i].pos) * 1000 <=
                (device === 'ultra' ? 4 : 6) * l[device].speed * (v.at - actions[i].at),
          ),
      )
    }
  }
})
