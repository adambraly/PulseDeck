const { _electron: electron } = require('playwright-core')
const path = require('node:path'),
  fs = require('node:fs'),
  assert = require('node:assert/strict')
const out = path.resolve('test-output')
fs.mkdirSync(out, { recursive: true })
const user = fs.mkdtempSync(path.join(out, 'profile-'))
let app, win
const errors = []
async function launch() {
  const packaged = process.argv.includes('--packaged')
  app = await electron.launch({
    executablePath: packaged
      ? path.resolve('release/PulseDeck/PulseDeck.exe')
      : require('electron'),
    args: [
      ...(packaged ? [] : ['.']),
      '--user-data-dir=' + user,
      '--disable-gpu',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--disable-background-timer-throttling',
      '--no-first-run',
    ],
    timeout: 18000,
  })
  // Keep the temporary test profile hidden, including during ready-to-show.
  await app.evaluate(({ BrowserWindow, app }) => {
    const hide = (win) => {
      win.setSkipTaskbar(true)
      // Keep a compositor surface so Playwright can capture the renderer on Windows.
      win.setOpacity(0)
      win.setIgnoreMouseEvents(true)
      win.setFocusable(false)
    }
    app.on('browser-window-created', (_, win) => hide(win))
    for (const win of BrowserWindow.getAllWindows()) hide(win)
  })
  win = await app.firstWindow({ timeout: 15000 })
  win.setDefaultTimeout(8000)
  win.on('pageerror', (e) => {
    console.error(e.message)
    errors.push(e.message)
  })
  win.on('console', (e) => {
    if (e.type() === 'error') console.error(e.text())
  })
  await win.locator('.hero h2').waitFor()
  await win.evaluate(() => document.fonts.ready)
}
const click = (name) => win.getByRole('button', { name, exact: true }).first().click()
const snap = async (name) => {
  await win.waitForTimeout(180)
  await win.screenshot({ timeout: 25000, path: path.join(out, name + '.png') })
}
const size = (width, height) =>
  app.evaluate(
    ({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].setContentSize(x, y),
    [width, height],
  )
async function mockGlide() {
  await app.evaluate(({ dialog }) => {
    const state = {
      operationalMode: 'ONLINE_CONNECTED',
      targetSpeed: 0,
      strokePlusValve: false,
      strokeMinusValve: false,
    }
    globalThis.glideTest = { state, writes: [], accept: true }
    dialog.showMessageBox = async (_, details) => {
      globalThis.glideTest.detail = details.detail
      return { response: globalThis.glideTest.accept ? 1 : 0 }
    }
    globalThis.fetch = async (url, options) => {
      if (new URL(url).pathname === '/events/stream') return new Response(new ReadableStream())
      if (options.headers['x-device-token'] !== 'fake-glide') throw Error('Wrong mock credential')
      const path = new URL(url).pathname.split('/vacuglide/')[1]
      if (path === 'connected' || path === 'info')
        return Response.json({
          connected: true,
          deviceType: 'vacuglide',
          cluster: 'us-east-1.autoblowapi.com',
          firmwareVersion: 'mock',
        })
      if (options.method === 'PUT') {
        const body = options.body ? JSON.parse(options.body) : null
        globalThis.glideTest.writes.push([path, body])
        if (path === 'target-speed')
          Object.assign(state, {
            targetSpeed: body.targetSpeed,
            operationalMode: 'TARGET_SPEED_PLAYING',
          })
        else if (path === 'target-speed/stop') state.operationalMode = 'TARGET_SPEED_PAUSED'
        else if (path === 'valve/stroke-plus') state.strokePlusValve = body.valveState
        else if (path === 'valve/stroke-minus') state.strokeMinusValve = body.valveState
        else throw Error('Unexpected command')
      }
      return Response.json(state)
    }
  })
}
async function mockPair() {
  await app.evaluate(({ dialog }) => {
    const test = (globalThis.dualTest = {
      writes: [],
      dialogs: 0,
      accept: false,
      events: {},
      states: {
        ultra: { operationalMode: 'ONLINE_CONNECTED' },
        glide: {
          operationalMode: 'ONLINE_CONNECTED',
          strokeMinusValve: false,
          strokePlusValve: false,
        },
      },
    })
    dialog.showMessageBox = async (_, details) => {
      if (!details.detail.includes('keep both power controls'))
        throw Error('Missing paired safety disclosure')
      test.dialogs++
      if (test.cancelWithButton) {
        test.events.ultra.enqueue(new TextEncoder().encode('event: pause-button-pressed\n\n'))
        await new Promise((resolve) => setTimeout(resolve, 100))
      }
      return { response: test.accept ? 1 : 0 }
    }
    globalThis.fetch = async (url, options) => {
      const parsed = new URL(url)
      const token = options.headers['x-device-token'] ?? parsed.searchParams.get('deviceToken')
      const model = token === 'mock-ultra' ? 'ultra' : token === 'mock-glide' ? 'glide' : ''
      if (!model) throw Error('Wrong credential')
      if (parsed.pathname === '/events/stream')
        return new Response(
          new ReadableStream({
            start(c) {
              test.events[model] = c
              options.signal.addEventListener('abort', () => c.close())
            },
          }),
        )
      const [, prefix, ...parts] = parsed.pathname.split('/')
      if (prefix !== (model === 'ultra' ? 'autoblow' : 'vacuglide'))
        throw Error('Crossed credential')
      const route = parts.join('/')
      if (route === 'info' || route === 'connected')
        return Response.json({
          connected: true,
          deviceType: model === 'ultra' ? 'autoblow-ultra' : 'vacuglide',
          cluster: 'us-east-1.autoblowapi.com',
          firmwareVersion: 'mock',
        })
      const s = test.states[model]
      if (options.method === 'PUT') {
        test.writes.push(route)
        const v =
          options.body instanceof FormData
            ? JSON.parse(await options.body.get('file').text())
            : options.body
              ? JSON.parse(options.body)
              : {}
        if (route === 'sync-script/upload-funscript') {
          if (!Array.isArray(v.actions) || Object.keys(v).length !== 1)
            throw Error('Unexpected paired script content')
          Object.assign(s, {
            operationalMode: 'SYNC_SCRIPT_PAUSED',
            syncScriptToken: 'test-' + model,
            syncScriptLoop: true,
            syncScriptCurrentTime: 0,
          })
        } else if (route === 'sync-script/loop') s.syncScriptLoop = v.loop
        else if (route === 'sync-script/offset') s.syncScriptOffsetTime = v.offsetTimeMs
        else if (route === 'sync-script/start') {
          s.operationalMode = 'SYNC_SCRIPT_PLAYING'
          s.requestedAt = v.startTimeMs
          s.reference = performance.now() - s.requestedAt
        } else if (route === 'sync-script/stop') s.operationalMode = 'SYNC_SCRIPT_PAUSED'
        else if (route === 'oscillate')
          Object.assign(s, {
            operationalMode: 'OSCILLATOR_PLAYING',
            oscillatorTargetSpeed: v.speed,
            oscillatorLowPoint: v.minY,
            oscillatorHighPoint: v.maxY,
          })
        else if (route === 'target-speed')
          Object.assign(s, { operationalMode: 'TARGET_SPEED_PLAYING', targetSpeed: v.targetSpeed })
        else if (route === 'valve/stroke-minus') s.strokeMinusValve = v.valveState
        else if (route === 'valve/stroke-plus') {
          s.strokePlusValve = v.valveState
          if (v.valveState && test.unconfirmedOpen)
            return Response.json({ ...s, strokePlusValve: false })
        } else if (route.endsWith('/stop'))
          s.operationalMode = model === 'ultra' ? 'OSCILLATOR_PAUSED' : 'TARGET_SPEED_PAUSED'
        else throw Error('Unexpected command')
      }
      if (
        test.clockReplies?.[model]?.length &&
        route === 'state' &&
        s.operationalMode === 'SYNC_SCRIPT_PLAYING'
      ) {
        const delay = test.clockReplies[model].shift()
        const sampled = performance.now() - s.reference + (delay === 568 ? 22 : delay / 2)
        await new Promise((resolve) => setTimeout(resolve, delay))
        return Response.json({ ...s, syncScriptCurrentTime: Math.round(sampled) })
      }
      if (
        test.delay &&
        model === 'glide' &&
        route === 'state' &&
        s.operationalMode === 'SYNC_SCRIPT_PLAYING'
      )
        await new Promise((resolve) => setTimeout(resolve, test.delay))
      if (s.operationalMode === 'SYNC_SCRIPT_PLAYING')
        s.syncScriptCurrentTime = Math.round(performance.now() - s.reference)
      return Response.json(s)
    }
  })
}
const balance = () => win.evaluate(() => window.pulse.valveBalance())
async function waitForBalance(matches, timeout = 4000) {
  const end = Date.now() + timeout
  let state
  do {
    state = await balance()
    if (matches(state)) return state
    await win.waitForTimeout(30)
  } while (Date.now() < end)
  throw Error('Mock valve state timeout: ' + JSON.stringify(state))
}
async function glidePilotChecks() {
  const page = win.locator('.autopilot')
  const button = (name) => win.getByRole('button', { name, exact: true }).first()
  const pilot = (name) => page.getByRole('button', { name, exact: true })
  const tap = async (name) => pilot(name).click()
  const open = async () => {
    await win.locator('aside').getByRole('button', { name: 'Autopilot', exact: true }).click()
    await page.waitFor()
  }
  const stop = () => win.locator('header .stop').click()
  const checkFits = async () =>
    assert.ok(await win.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  const drawer = win.locator('.vb-settings')
  await click('Settings')
  await click('VacuGlide 2')
  await drawer.locator('summary').click()
  await drawer.getByLabel('Stroke + limit').fill('1')
  await click('Save limits')
  await drawer.getByText(/Solo playback.*\+1/).waitFor()
  if (await drawer.locator('details[open]').count()) await drawer.locator('summary').click()
  await open()
  assert.equal(await page.getByText('Stroke area').count(), 0)
  await tap('Frequent')
  await tap('Both')
  await win.locator('main').evaluate((m) => (m.scrollTop = 0))
  await snap('glide-autopilot-demo')
  const width = page.getByRole('slider', { name: 'Pulse length' })
  const cadence = (name) =>
    page
      .getByRole('group', { name: 'Automatic pulses' })
      .getByRole('button', { name, exact: true })
      .click()
  await tap('Start simulation')
  await width.fill('1000')
  await tap('Stroke +')
  await page.getByText(/Stroke \+ requested/).waitFor()
  await win.waitForTimeout(1050)
  await win.locator('.vb-strip strong').filter({ hasText: '0 ms' }).waitFor()
  await width.fill('300')
  assert.equal((await balance()).count, 0)
  await stop()
  await click('Settings')
  await mockGlide()
  await win.getByLabel('Device token').fill('fake-glide')
  await click('Connect')
  await button('Disconnect').waitFor()
  await open()
  await tap('Abrupt')
  await tap('Plus only')
  await tap('Start Autopilot')
  await pilot('Pause').waitFor()
  await win.locator('.vb-strip strong').filter({ hasText: '+1' }).waitFor({ timeout: 9800 })
  await snap('autopilot-glide')
  await tap('Pause')
  await pilot('Resume').waitFor()
  await tap('Resume')
  await pilot('Pause').waitFor()
  const countOpen = () =>
    app.evaluate(
      () =>
        globalThis.glideTest.writes.filter(([r, b]) => r === 'valve/stroke-plus' && b.valveState)
          .length,
    )
  await win.getByRole('button', { name: /Count limit.*Review limits/ }).click({ timeout: 10500 })
  assert.equal(await countOpen(), 1)
  await win.waitForFunction(
    () => document.querySelector('[data-valve="plus"]:disabled')?.getAnimations().length > 0,
  )
  assert.equal((await balance()).count, 1)
  await open()
  await pilot('Pause').waitFor()
  await cadence('Off')
  await width.fill('1000')
  await win.locator('.vb-strip:visible').waitFor({ state: 'hidden' })
  for (const [label, valve] of [
    ['Stroke −', 'strokeMinusValve'],
    ['Stroke +', 'strokePlusValve'],
  ]) {
    await tap(label)
    await page.getByText(label + ' requested', { exact: false }).waitFor()
    await win.waitForTimeout(450)
    assert.ok(await app.evaluate((_, key) => globalThis.glideTest.state[key], valve))
    await waitForBalance((s) => !s.pending)
    assert.equal((await balance()).count, 1)
  }
  assert.equal(await countOpen(), 2)
  await cadence('Frequent')
  await tap('Minus only')
  await width.fill('200')
  await win.locator('.vb-strip strong').filter({ hasText: '+1' }).waitFor()
  await waitForBalance((s) => s.count === 0, 9500)
  assert.equal((await balance()).ms, 100)
  assert.equal(
    await app.evaluate(() => globalThis.glideTest.state.operationalMode),
    'TARGET_SPEED_PLAYING',
  )
  await stop()
  await pilot('Start Autopilot').waitFor()
  await click('Manual Drive')
  await click('Start device')
  await button('End run').waitFor()
  const plus = win.locator('.glide-remote .glide-hold button').last()
  await plus.press('Space', { delay: 80 })
  await waitForBalance((s) => !s.pending)
  assert.equal(await countOpen(), 3)
  assert.equal((await balance()).count, 0)
  assert.equal(await win.locator('.vb-strip:visible').count(), 0)
  await stop()
  await click('Settings')
  await click('Disconnect')
  await click('Pair two devices')
  await click('Try in simulation')
  await open()
  await page
    .getByRole('group', { name: 'Coordination' })
    .getByRole('button', { name: 'Dynamic' })
    .click()
  await page
    .getByRole('group', { name: 'Automatic pulses' })
    .getByRole('button', { name: 'Regular' })
    .click()
  await tap('Both')
  await win.locator('main').evaluate((m) => (m.scrollTop = 0))
  if (await win.locator('.toast').isVisible()) await win.locator('.toast').click()
  await snap('paired-autopilot-demo')
  await size(940, 690)
  await checkFits()
  await snap('autopilot-pair-small')
  await tap('Start simulation')
  await pilot('Pause').waitFor()
  await tap('Skip')
  await page.getByText(/Pattern 2/).waitFor()
  await stop()
  await click('Settings')
  await click('Back to one device')
  await click('Pair two devices')
  await mockPair()
  await app.evaluate(() => {
    globalThis.dualTest.accept = true
  })
  for (const [i, m] of ['ultra', 'glide'].entries())
    await win
      .locator('.pair-entry input')
      .nth(i)
      .fill('mock-' + m)
  await click('Connect pair')
  await button('Start both').waitFor()
  await size(1360, 960)
  await open()
  await tap('Frequent')
  await tap('Both')
  await tap('Follow')
  await tap('Start both')
  await pilot('Pause').waitFor()
  await win.waitForTimeout(450)
  const states = () => app.evaluate(() => globalThis.dualTest.states)
  assert.equal((await states()).glide.operationalMode, 'TARGET_SPEED_PLAYING')
  assert.equal((await states()).ultra.operationalMode, 'OSCILLATOR_PLAYING')
  await snap('autopilot-paired')
  assert.equal((await balance()).count, 0)
  await cadence('Regular')
  await tap('Minus only')
  await width.fill('850')
  await tap('Stroke +')
  await win.waitForTimeout(420)
  assert.equal((await states()).glide.strokePlusValve, true)
  await waitForBalance((s) => !s.pending)
  await cadence('Off')
  await width.fill('250')
  assert.ok(await app.evaluate(() => globalThis.dualTest.writes.includes('valve/stroke-plus')))
  assert.equal(await win.locator('.vb-strip:visible').count(), 0)
  await tap('Stroke −')
  await win.waitForTimeout(450)
  assert.equal((await balance()).count, 0)
  await tap('Inverse')
  await page.getByLabel('Glide maximum').fill('22')
  await win.waitForTimeout(450)
  assert.ok((await states()).glide.targetSpeed <= 22)
  for (let i = 0; i < 4; i++) {
    await tap('Pause')
    await pilot('Resume').waitFor()
    assert.equal((await states()).ultra.operationalMode, 'OSCILLATOR_PAUSED')
    assert.equal((await states()).glide.operationalMode, 'TARGET_SPEED_PAUSED')
    await tap('Resume')
    await pilot('Pause').waitFor()
    assert.equal((await states()).ultra.operationalMode, 'OSCILLATOR_PLAYING')
    assert.equal((await states()).glide.operationalMode, 'TARGET_SPEED_PLAYING')
  }
  await click('Dashboard')
  await click('Open Autopilot')
  await tap('Hide preview')
  await pilot('Show preview').waitFor()
  await app.evaluate(() =>
    globalThis.dualTest.events.glide.enqueue(
      new TextEncoder().encode('event: pause-button-pressed\n\n'),
    ),
  )
  await pilot('Start both').waitFor()
  assert.equal((await states()).ultra.operationalMode, 'OSCILLATOR_PAUSED')
  assert.equal((await states()).glide.operationalMode, 'TARGET_SPEED_PAUSED')
  assert.ok(
    !(await app.evaluate(() => globalThis.dualTest.writes.some((x) => x.includes('upload')))),
  )
  // A mismatched reply must lock both directions even in paired Manual Drive.
  await click('Manual Drive')
  await click('Start both')
  const hold = win.locator('.pair-valves .plus')
  await win.waitForFunction(() => document.querySelector('.pair-valves .plus')?.disabled === false)
  await app.evaluate(() => {
    globalThis.dualTest.unconfirmedOpen = true
  })
  await hold.press('Space', { delay: 100 })
  const review = win.getByRole('button', { name: /Review reset/ })
  await review.waitFor()
  await review.click()
  const reset = drawer.getByRole('button', { name: 'Reset live balance' })
  await reset.waitFor()
  await win.waitForFunction(() => {
    const el = document.querySelector('[data-valve="reset"]')
    return (
      el?.getAnimations().length &&
      el.getBoundingClientRect().top > 0 &&
      el.getBoundingClientRect().bottom <= window.innerHeight
    )
  })
  assert.equal((await balance()).uncertain, true)
  await snap('stroke-limits')
  assert.equal(await reset.evaluate((el) => document.activeElement === el), true)
  await reset.click()
  assert.equal((await balance()).uncertain, true)
  await click('Confirm reset')
  await waitForBalance((s) => !s.uncertain)
  assert.equal((await balance()).count, 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: Glide and paired Autopilot, live and simulated limits, handoff, hardware stop, profiles and valve pulses',
  )
}

async function testGlide() {
  await size(1360, 910)
  await click('Settings')
  await click('VacuGlide 2')
  await click('Manual Drive')
  const remote = win.locator('.glide-remote')
  const speed = remote.getByRole('slider', { name: 'Motor speed' })
  const button = (name) => remote.getByRole('button', { name, exact: true })
  const minus = button('Stroke −'),
    plus = button('Stroke +')
  assert.ok(await plus.isDisabled())
  assert.equal(await speed.getAttribute('aria-orientation'), 'vertical')
  assert.equal(await speed.getAttribute('max'), '40')
  await remote.locator('summary').click()
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true')
  await click('Start simulation')
  await button('Pulse Stroke +').click()
  await button('Medium').click()
  await snap('glide-demo')
  await button('Pulse Stroke −').click()
  await minus.focus()
  await win.keyboard.down('Space')
  await remote.getByText('Simulating Stroke −').waitFor()
  assert.ok(await plus.isDisabled())
  await win.keyboard.up('Space')
  await remote.getByText('Simulating', { exact: true }).waitFor()
  await speed.press('Home')
  await button('Start simulation').waitFor()
  assert.ok(await button('Start simulation').isDisabled())
  await speed.fill('20')
  await snap('glide-preview')
  await click('Settings')
  await mockGlide()
  await win.getByLabel('Device token').fill('fake-glide')
  await click('Connect')
  await win.getByRole('button', { name: 'Disconnect' }).waitFor()
  await click('Manual Drive')
  await button('Low').click()
  await click('Start device')
  await button('End run').waitFor()
  assert.match(
    await app.evaluate(() => globalThis.glideTest.detail),
    /Stroke − .*300 ms every 12 s/,
  )
  await button('Off').click()
  await speed.fill('30')
  await win.locator('.drive-values').getByText('30%').waitFor()
  await minus.hover()
  await win.mouse.down()
  await remote.getByText('Stroke − open').waitFor()
  await win.mouse.move(30, 20)
  await win.mouse.up()
  await remote.getByText('Both valves closed').waitFor()
  await button('Pulse Stroke +').click()
  await app.evaluate(() => {
    globalThis.glideTest.accept = false
  })
  await button('High').click()
  await win.waitForTimeout(120)
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true')
  assert.match(
    await app.evaluate(() => globalThis.glideTest.detail),
    /Stroke \+ .*500 ms every 6 s/,
  )
  await app.evaluate(() => {
    globalThis.glideTest.accept = true
  })
  await button('High').click()
  await remote.getByText(/500 ms every 6 s/).waitFor()
  await snap('glide-remote')
  // Navigation and focus changes must neither cancel the schedule nor cut short a timed pulse.
  await click('Dashboard')
  await win.evaluate(() => {
    window.dispatchEvent(new Event('blur'))
    Object.defineProperty(document, 'hidden', { value: true, configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await waitForBalance((s) => s.pending === 'plus', 8500)
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].emit('blur'))
  await win.waitForTimeout(100)
  assert.equal(await app.evaluate(() => globalThis.glideTest.state.strokePlusValve), true)
  await waitForBalance((s) => !s.pending)
  await win.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await click('Manual Drive')
  assert.equal(await button('High').getAttribute('aria-pressed'), 'true')
  await remote.getByText('Both valves closed').waitFor()
  const writes = () => app.evaluate(() => globalThis.glideTest.writes)
  assert.deepEqual((await writes()).slice(-4), [
    ['valve/stroke-minus', { valveState: true }],
    ['valve/stroke-minus', { valveState: false }],
    ['valve/stroke-plus', { valveState: true }],
    ['valve/stroke-plus', { valveState: false }],
  ])
  await plus.focus()
  await win.keyboard.down('Enter')
  await remote.getByText('Stroke + open').waitFor()
  assert.equal(await button('Off').getAttribute('aria-pressed'), 'true')
  await win.evaluate(() => window.dispatchEvent(new Event('blur')))
  await remote.getByText('Both valves closed').waitFor()
  await win.keyboard.up('Enter')
  await click('Dashboard')
  await win.locator('.hero .stats').filter({ hasText: '30% speed' }).waitFor()
  await click('Manual Drive')
  await size(940, 690)
  await snap('glide-small')
  assert.ok(
    await win.evaluate(
      () =>
        document.querySelector('main').scrollWidth <=
        document.querySelector('main').clientWidth + 2,
    ),
  )
  await win.keyboard.press('Escape')
  await button('Start device').waitFor()
  assert.equal((await writes()).at(-1)[0], 'target-speed/stop')
  await click('Settings')
  await click('Disconnect')
  await click('Autoblow AI Ultra')
  await click('Dashboard')
  await size(1360, 910)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: VacuGlide remote, native API mock, direction, manual release, automation, focus loss, speed and stop',
  )
}

async function vocabulary() {
  const prompt = win.getByLabel('Quick prompt', { exact: true })
  const guide = win.getByRole('dialog', { name: 'What can I type?' })
  const settings = win.locator('.ultra-interpretation')
  await click('Settings')
  await win.getByRole('slider', { name: 'Speed limit' }).fill('100')
  await win.getByRole('slider', { name: 'Travel minimum' }).fill('0')
  await win.getByRole('slider', { name: 'Travel maximum' }).fill('100')
  await click('Generator')
  await prompt.fill('5 minute edging routine, no breaks, min speed 50%')
  await click('Generate')
  assert.match(await settings.innerText(), /8 phases · Edging · No breaks/)
  assert.match(await settings.innerText(), /Speed targets · 50–100%/)
  await snap('vocabulary-example')
  await click('Open in studio')
  for (let i = 1; i <= 8; i++)
    assert.equal(
      await win.getByLabel('Pattern ' + i, { exact: true }).inputValue(),
      i % 2 ? 'Rise' : 'Fall',
    )
  await click('Generator')
  await click('Clear prompt')
  await click('What can I type?')
  await click('Patterns')
  await guide.locator('summary').first().click()
  await snap('vocabulary-patterns')
  await guide.getByLabel('Search prompt guide').fill('build and back off')
  await guide.getByRole('button', { name: 'Use example' }).first().click()
  assert.equal(await prompt.inputValue(), 'edging')
  await click('What can I type?')
  await click('Pace')
  await snap('vocabulary-pace')
  await guide
    .locator('.guide-entry')
    .filter({ hasText: '35% of your speed limit' })
    .getByRole('button', { name: 'Add phrase' })
    .click()
  assert.equal(await prompt.inputValue(), 'edging, slow')
  await click('Generate')
  assert.match(await settings.innerText(), /35% of your speed limit/)
  await prompt.fill('5 minutes, double pulse, shorter recoveries, no breaks')
  await click('What can I type?')
  await guide.getByLabel('Search prompt guide').fill('finish strong')
  await guide.getByRole('button', { name: 'Add phrase' }).first().click()
  assert.match(await prompt.inputValue(), /, finisher$/)
  await click('Generate')
  assert.match(await settings.innerText(), /Heartbeat · No breaks/)
  assert.match(await settings.innerText(), /Finisher · Last 30 s at 100% speed · 0–100% travel/)
  await snap('vocabulary-combined')
  await click('Open in studio')
  assert.equal(await win.getByLabel('Pattern 1', { exact: true }).inputValue(), 'Heartbeat')
  assert.equal(await win.getByLabel('Phase 9', { exact: true }).inputValue(), 'Finisher')
  assert.equal(await win.getByLabel('Duration 9', { exact: true }).inputValue(), '30')
  const remove = win.getByRole('button', { name: 'Remove countdown from phase 1', exact: true })
  await remove.click()
  assert.equal(await remove.count(), 0)
  assert.equal(
    await win.getByRole('button', { name: 'Remove countdown from phase 2', exact: true }).count(),
    1,
  )
  await click('Generator')
  await prompt.fill('edging, never exceed 18 mm')
  await click('Generate')
  assert.ok(await win.getByRole('button', { name: 'Open in studio', exact: true }).isDisabled())
  await click('Browse phrases')
  await guide.getByLabel('Close').click()
  assert.equal(await prompt.inputValue(), 'edging, never exceed 18 mm')
  await click('Settings')
  await click('VacuGlide 2')
  await click('Generator')
  await size(940, 690)
  await prompt.fill('Give me a slow five-minute roller coaster workout with no pauses')
  await click('Generate')
  assert.match(await win.locator('.glide-interpretation').innerText(), /Pyramid/)
  assert.match(await win.locator('.glide-interpretation').innerText(), /Both valves stay closed/)
  await click('What can I type?')
  await click('Patterns')
  await snap('vocabulary-glide')
  assert.ok(await guide.evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  assert.deepEqual(errors, [])
  console.log(
    'PASS: exact 5 min request, generated Studio phases, vocabulary search and append, unresolved units, motor-only Glide',
  )
}

async function promptGuide() {
  const field = win.getByLabel('Quick prompt', { exact: true })
  const guide = win.getByRole('dialog', { name: 'What can I type?' })
  const open = win.getByRole('button', { name: 'Open in studio', exact: true })
  const search = guide.getByLabel('Search prompt guide')
  await click('Generator')
  await click('What can I type?')
  assert.match(await guide.innerText(), /Autoblow AI Ultra/)
  assert.doesNotMatch(await guide.innerText(), /suction|stroke plus|valves/i)
  await snap('ultra-guide')
  await click('Travel')
  await snap('ultra-guide-travel')
  await search.fill('alternate low')
  await guide.locator('.guide-entry').first().getByRole('button').click()
  assert.match(await field.inputValue(), /alternate low and high/)
  assert.ok(await open.isDisabled())
  const text = await field.inputValue()
  await click('What can I type?')
  await search.fill('unknownplaceholder')
  await guide.getByText('Show all').click()
  await guide.getByLabel('Close').click()
  assert.equal(await field.inputValue(), text)
  await click('Generate')
  assert.ok(await open.isEnabled())
  await click('Generate variation')
  await snap('ultra-generator')
  await open.click()
  assert.equal(await win.locator('.travel-cell').count(), 6)
  assert.equal(await win.locator('.stroke-lane').count(), 0)
  const position = win.getByLabel('Session position')
  await win.locator('.phase-band button').nth(1).click()
  assert.equal(await win.locator('.phase-edit[aria-current=step] b').innerText(), '02')
  assert.match(await win.locator('.ultra-position').innerText(), /Travel 50–85%/)
  assert.equal(await win.getByLabel('Travel start 2').inputValue(), '50')
  await position.fill(String(Number(await position.inputValue()) + 17000))
  await position.blur()
  await snap('ultra-travel')
  await size(940, 690)
  await snap('ultra-travel-small')
  assert.ok(
    await win.evaluate(
      () =>
        document.querySelector('main').scrollWidth <=
        document.querySelector('main').clientWidth + 2,
    ),
  )
  await win.getByLabel('Travel 2').selectOption('middle')
  assert.equal(await win.getByLabel('Travel start 2').inputValue(), '32')
  await click('Generator')
  await click('Timed holds')
  await click('Generate')
  assert.match(await win.locator('.ultra-interpretation').innerText(), /6 moves \+ 2 holds/)
  await open.click()
  assert.equal(await win.locator('.travel-hold').count(), 2)
  assert.equal(await win.getByLabel('Duration 3').inputValue(), '10')
  await win.locator('.phase-band button').nth(2).click()
  assert.match(
    await win.locator('.phase-edit[aria-current=step]').innerText(),
    /Hold the last position for 10 s/,
  )
  await click('Generator')
  await field.fill('speed 60%, travel 25–70%')
  await click('Generate')
  assert.ok(await open.isDisabled())
  await field.fill('speed 25%, travel 5–70%')
  await click('Generate')
  assert.match(await win.locator('.motor-generator [role=alert]').innerText(), /outside your/)
  await click('Settings')
  await click('VacuGlide 2')
  await click('Generator')
  await click('What can I type?')
  assert.match(await guide.innerText(), /VacuGlide 2/)
  assert.doesNotMatch(await guide.innerText(), /travel/i)
  await snap('glide-guide-small')
  await search.fill('suction')
  await size(1360, 910)
  await snap('glide-guide')
  await guide
    .locator('.guide-entry')
    .filter({ hasText: 'Max suction' })
    .first()
    .getByRole('button')
    .click()
  assert.equal(await field.inputValue(), 'Max suction')
  await click('Generate')
  assert.match(await win.locator('.glide-interpretation').innerText(), /Stroke − ×5/)
  await click('Settings')
  await click('VacuPump')
  await click('Generator')
  assert.equal(await win.locator('.prompt-help:visible').count(), 0)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: guide filtering, insertion, cancel, Ultra generator and travel timeline, holds, limits and Glide examples',
  )
}

async function timeline() {
  const field = (name) => win.getByLabel(name, { exact: true })
  const cursor = field('Session position')
  const current = win.locator('.phase-edit[aria-current=step]')
  const nth = (n) => win.locator('.phase-band button').nth(n - 1)
  await click('Settings')
  await click('VacuGlide 2')
  await win.getByRole('slider', { name: 'Speed limit' }).fill('100')
  await click('Generator')
  await field('Quick prompt').fill(
    '5 minutes, smooth, alternate max suction and a couple of stroke+ (no more than 3), speed 50–100%',
  )
  await click('Generate')
  await click('Open in studio')
  await field('Duration 6').fill('25')
  const before = await win
    .locator('[aria-label^="Duration "]')
    .evaluateAll((nodes) => nodes.map((n) => Number(n.value)))
  const start = before.slice(0, 5).reduce((a, b) => a + b, 0) * 1000
  await field('Duration 13').fill(String(before[12] + 300 - before.reduce((a, b) => a + b, 0)))
  await win.locator('main').evaluate((el) => {
    el.scrollTop = 0
  })
  await nth(6).click()
  assert.equal(await cursor.inputValue(), String(start))
  assert.equal(await current.locator('b').innerText(), '06')
  assert.equal(await win.locator('.stroke-lane.minus i').count(), 35)
  assert.equal(await win.locator('.stroke-lane.plus i').count(), 12)
  assert.match(await current.innerText(), /immediately and again at 3\.3 s for 0\.3 s each/)
  assert.match(await current.innerText(), /last 21.4 s/)
  const status = win.locator('.planned-valve')
  assert.match(await status.innerText(), /Open · pulse 1 of 2/)
  await cursor.fill(String(start + 300))
  assert.match(await status.innerText(), /pulse 2 of 2 in 3 s/)
  await cursor.fill(String(start + 3400))
  assert.match(await status.innerText(), /Open · pulse 2 of 2/)
  await cursor.blur()
  await snap('studio-timeline')
  await size(940, 690)
  await snap('studio-timeline-small')
  assert.ok(
    await current.evaluate((row) => {
      const r = row.getBoundingClientRect()
      return (
        r.top > document.querySelector('.phase-edit.labels').getBoundingClientRect().bottom &&
        r.bottom <= window.innerHeight
      )
    }),
  )
  assert.ok(
    await win.evaluate(
      () =>
        document.querySelector('main').scrollWidth <=
        document.querySelector('main').clientWidth + 2,
    ),
  )
  await win.locator('.phase-window').evaluate((el) => el.scrollIntoView({ block: 'end' }))
  await snap('studio-timing-small')
  await size(1360, 910)
  await cursor.fill(String(start + 3600))
  assert.match(await status.innerText(), /2 pulses complete/)
  await field('Pulse limit 6').fill('3')
  assert.equal(await cursor.inputValue(), String(start + 3600))
  assert.match(await current.innerText(), /0, 3.3 and 6.6 s/)
  await field('Pulse limit 6').fill('')
  assert.match(await current.innerText(), /every 3.3 s/)
  await win
    .getByText(/exceeds the prompt limit/)
    .first()
    .waitFor()
  await field('Pulse limit 6').fill('2')
  await cursor.fill(String(start + 24950))
  assert.equal(await current.locator('b').innerText(), '06')
  await click('Resume')
  await current.locator('b').getByText('07', { exact: true }).waitFor()
  await click('Pause')
  await cursor.fill('0')
  assert.equal(await current.locator('b').innerText(), '01')
  const list = win.locator('.phase-window')
  const follow = win.getByRole('switch', { name: 'Follow phase' })
  await follow.click()
  const top = await list.evaluate((el) => el.scrollTop)
  await nth(12).click()
  assert.equal(await current.locator('b').innerText(), '12')
  assert.equal(await list.evaluate((el) => el.scrollTop), top)
  await follow.click()
  assert.ok((await list.evaluate((el) => el.scrollTop)) > top)
  await cursor.fill('300000')
  assert.equal(await current.locator('b').innerText(), '13')
  assert.match(await status.innerText(), /End of session/)
  assert.deepEqual(errors, [])
  console.log(
    'PASS: aligned Stroke lanes, count and gap, phase selection, scrub, follow, playback boundary and short window',
  )
}

async function sweep() {
  const byLabel = (name) => win.getByLabel(name, { exact: true })
  const select = async (model) => {
    await click('Settings')
    await click(model)
  }
  const screenshots = async (name, small = false) => {
    await snap(name)
    if (name.includes('studio')) {
      await win.locator('.phase-table').evaluate((el) => el.scrollIntoView({ block: 'center' }))
      await snap(name + '-controls')
      await win.locator('main').evaluate((el) => {
        el.scrollTop = 0
      })
    }
    const spill = await win.evaluate(
      () => document.querySelector('main').scrollWidth - document.querySelector('main').clientWidth,
    )
    assert.ok(spill < 3, name + ' overflows by ' + spill)
    if (small) {
      await size(940, 690)
      await screenshots(name + '-small')
      await size(1360, 910)
    }
  }
  await click('Session studio')
  await byLabel('Travel 1').selectOption('custom')
  await byLabel('Travel start 1').fill('22')
  await byLabel('Travel end 1').fill('68')
  await byLabel('Speed 1').fill('25')
  assert.equal(await byLabel('Valve 1').count(), 0)
  await byLabel('Session title').fill('Ultra travel')
  await click('Save to library')
  await win.locator('.toast').click()
  await screenshots('ultra-studio', true)
  await select('VacuGlide 2')
  await click('Session studio')
  assert.equal(await byLabel('Travel 1').count(), 0)
  assert.equal(await byLabel('Valve 1').inputValue(), 'minus')
  assert.equal(await byLabel('Valve 2').inputValue(), 'plus')
  await snap('glide-starter')
  await win.locator('.phase-table').evaluate((el) => {
    el.scrollIntoView({ block: 'start' })
    el.closest('main').scrollBy(0, -180)
  })
  await snap('glide-starter-controls')
  await byLabel('Session title').fill('Glide timing')
  await byLabel('Speed 1').fill('24')
  await byLabel('Valve 1').selectOption('minus')
  await byLabel('Valve open 1').fill('350')
  await byLabel('Valve closed 1').fill('7')
  await byLabel('Valve 2').selectOption('plus')
  await byLabel('Valve delay 2').fill('5')
  await byLabel('Valve open 2').fill('250')
  assert.ok(await byLabel('Valve 3').isDisabled())
  assert.equal(await win.locator('.phase-edit [aria-label^="Intensity"]').count(), 0)
  await click('Save to library')
  await win.locator('.toast').click()
  await screenshots('glide-studio', true)
  await click('Play session')
  await win.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  assert.ok(await byLabel('Valve 1').isDisabled())
  await click('Dashboard')
  await win.locator('.hero-session-stats').filter({ hasText: 'Stroke −' }).waitFor()
  await win.keyboard.press('Escape')
  await select('VacuPump')
  await click('Generator')
  await win.getByRole('slider', { name: 'Vacuum limit' }).fill('3')
  await win.getByRole('slider', { name: 'Cycles' }).fill('3')
  await screenshots('pump-builder')
  await click('Open in studio')
  assert.equal(await win.locator('.phase-edit:not(.labels)').count(), 6)
  assert.equal(await byLabel('Speed 1').count(), 0)
  await screenshots('pump-studio', true)
  await byLabel('Session title').fill('Test intervals')
  await click('Save to library')
  const devices = [
    ['Autoblow AI Ultra', 'Ultra travel'],
    ['VacuGlide 2', 'Glide timing'],
    ['VacuPump', 'Test intervals'],
  ]
  for (const [name, title] of devices) {
    await select(name)
    await click('Session studio')
    assert.equal(await byLabel('Session title').inputValue(), title)
    await click('Library')
    await click('Saved')
    const saved = await win.locator('.cover strong').allTextContents()
    assert.deepEqual(saved, [title])
    for (const mode of [
      'Dashboard',
      'Manual Drive',
      'Session studio',
      'Generator',
      'Media center',
      'Library',
      'Settings',
    ]) {
      await click(mode)
      await win.locator('header h1').getByText(mode, { exact: true }).waitFor()
      assert.ok(
        await win
          .locator('.device-card')
          .innerText()
          .then((t) => t.includes(name)),
      )
      const content = await win.locator('.content').innerText()
      if (name === 'VacuPump')
        assert.doesNotMatch(content, /Travel range|Motor speed|Stroke −|funscript/i)
      if (name === 'VacuGlide 2') assert.doesNotMatch(content, /Travel range|inHg|hold target/i)
      if (name === 'Autoblow AI Ultra') assert.doesNotMatch(content, /Stroke −|inHg|vacuum limit/i)
      if (mode === 'Media center' || mode === 'Dashboard')
        await screenshots('sweep-' + name.split(' ')[0] + '-' + mode.split(' ')[0])
    }
  }
  await select('VacuGlide 2')
  await win.getByRole('slider', { name: 'Speed limit' }).fill('31')
  await click('Generator')
  assert.equal(await byLabel('Draft valve').inputValue(), 'alternating')
  if (await win.locator('.toast').isVisible()) await win.locator('.toast').click()
  await snap('glide-generator')
  const prompt = byLabel('Quick prompt')
  const open = win.getByRole('button', { name: 'Open in studio', exact: true })
  await click('Max suction')
  assert.equal(await prompt.inputValue(), 'Max suction')
  await click('Generate')
  assert.match(await win.locator('.glide-interpretation').innerText(), /65% of your 31%/)
  await click('Max speed')
  await click('Generate')
  assert.match(await win.locator('.glide-interpretation').innerText(), /Speed 31%/)
  await prompt.fill(
    '5 minutes alternating from full minus suction to a couple of stroke+  (no more than 3) because it will slide off. Min speed 50%, high speed 100%. Tantilzing',
  )
  await click('Generate')
  assert.match(await win.locator('.glide-interpretation').innerText(), /Stroke \+ ≤ 3 in a row/)
  assert.match(await win.locator('.motor-generator [role=alert]').innerText(), /31% limit/)
  assert.ok(await open.isDisabled())
  await prompt.fill(
    '5 min, smooth, alternate max suction and Stroke + ×2 (no more than 3), 20–31% speed',
  )
  await click('Generate')
  assert.ok(await open.isEnabled())
  await snap('glide-prompt')
  await click('Open in studio')
  assert.equal(await byLabel('Valve 1').inputValue(), 'minus')
  assert.equal(await byLabel('Valve 2').inputValue(), 'plus')
  assert.equal(await byLabel('Speed 1').inputValue(), '31')
  assert.match(await win.locator('.glide-limits').innerText(), /Stroke \+ ≤ 3 in a row/)
  await click('Generator')
  await prompt.fill('3 min, stroke+ x4, no more than 3')
  assert.ok(await open.isDisabled())
  await click('Generate')
  assert.ok(await open.isDisabled())
  assert.match(await win.locator('.motor-generator [role=alert]').innerText(), /conflicts/)
  await click('Clear prompt')
  await byLabel('Draft valve').selectOption('closed')
  await click('Open in studio')
  await click('Make Glide copy')
  await click('Create editable copy')
  assert.equal(await byLabel('Valve 1').inputValue(), 'minus')
  await click('Generator')
  await byLabel('Draft valve').selectOption('plus')
  await byLabel('Draft valve interval').selectOption('10')
  await click('Open in studio')
  assert.equal(await byLabel('Valve 1').inputValue(), 'plus')
  assert.equal(await byLabel('Valve closed 1').inputValue(), '10')
  await select('Autoblow AI Ultra')
  assert.equal(await win.getByRole('slider', { name: 'Speed limit' }).inputValue(), '40')
  await click('Generator')
  await byLabel('Travel region').selectOption('low')
  await click('Open in studio')
  assert.equal(await byLabel('Travel end 1').inputValue(), '50')
  await click('Dashboard')
  await win.locator('details.session-options summary').click()
  await win.getByTitle('Reset controls').click()
  await select('VacuPump')
  assert.equal(await win.getByRole('slider', { name: 'Vacuum limit' }).inputValue(), '3')
  await select('VacuGlide 2')
  assert.equal(await win.getByRole('slider', { name: 'Speed limit' }).inputValue(), '31')
  assert.deepEqual(errors, [])
  console.log(
    'PASS: seven modes across three models, project filtering, per-device drafts, valve timing and pump interval builder',
  )
}
async function tokenScreen() {
  const mock = () =>
    app.evaluate(() => {
      globalThis.mockConnections = []
      globalThis.fetch = async (url, opts) => {
        const path = new URL(url).pathname
        if (path === '/events/stream') return new Response(new ReadableStream())
        const key = opts.headers['x-device-token']
        if (key === 'test-expired') return new Response('{}', { status: 401 })
        if (!['test-first', 'test-next', 'test-once'].includes(key))
          throw Error('Unexpected test credential')
        const info = {
          connected: true,
          deviceType: 'autoblow-ultra',
          firmwareVersion: 'mock',
          cluster: 'us-east-1.autoblowapi.com',
        }
        if (path.endsWith('/connected')) globalThis.mockConnections.push(key)
        return Response.json(
          path.endsWith('/state') ? { operationalMode: 'ONLINE_CONNECTED' } : info,
        )
      }
    })
  let savedButton = win.getByRole('button', { name: 'Connect with saved token' })
  let input = win.getByLabel('Device token', { exact: true })
  const status = async (name, value) =>
    assert.equal(await win.locator('#token-status-' + name).innerText(), value)
  const off = () => win.getByRole('button', { name: 'Disconnect', exact: true }).waitFor()
  await mock()
  await click('Settings')
  await status('ultra', 'No saved token')
  await snap('connection-new')
  await input.fill('test-first')
  await win.getByRole('switch', { name: 'Remember token' }).click()
  await click('Connect')
  await off()
  await status('ultra', 'Token saved')
  await click('Disconnect')
  await savedButton.waitFor()
  await app.close()
  app = undefined
  await launch()
  savedButton = win.getByRole('button', { name: 'Connect with saved token' })
  input = win.getByLabel('Device token', { exact: true })
  await mock()
  await click('Settings')
  await snap('connection-saved')
  await status('ultra', 'Token saved')
  await status('glide', 'No saved token')
  assert.equal(await input.count(), 0)
  assert.equal(await win.getByRole('switch', { name: 'Remember token' }).count(), 0)
  await size(940, 690)
  await snap('connection-small')
  await click('Use another token')
  await input.fill('test-next')
  await click('VacuGlide 2')
  assert.equal(await input.inputValue(), '')
  await status('ultra', 'Token saved')
  await click('Autoblow AI Ultra')
  await click('Use another token')
  assert.equal(await input.inputValue(), '')
  await input.fill('test-expired')
  await win.getByRole('switch', { name: 'Replace saved token' }).click()
  await click('Connect & replace')
  await win.getByText('Token rejected.', { exact: true }).waitFor()
  await click('Cancel')
  await savedButton.click()
  await off()
  await click('Disconnect')
  await click('Use another token')
  await input.fill('test-once')
  await click('Connect once')
  await off()
  await win.getByText('Using a one-time token', { exact: true }).waitFor()
  await click('Disconnect')
  await savedButton.click()
  await off()
  await click('Disconnect')
  await click('Use another token')
  await win.getByRole('switch', { name: 'Replace saved token' }).click()
  await snap('connection-replace')
  await input.fill('test-next')
  await click('Connect & replace')
  await off()
  await click('Disconnect')
  await savedButton.click()
  await off()
  assert.deepEqual(await app.evaluate(() => globalThis.mockConnections), [
    'test-first',
    'test-once',
    'test-first',
    'test-next',
    'test-next',
  ])
  await snap('connection-live')
  await click('Forget token')
  await click('Cancel')
  await status('ultra', 'Token saved')
  await click('Forget token')
  await click('Remove saved token')
  await win.getByText('Using a one-time token', { exact: true }).waitFor()
  await click('Disconnect')
  await input.waitFor()
  await status('ultra', 'No saved token')
  assert.deepEqual(await win.evaluate(async () => (await window.pulse.load()).remembered), [])
  assert.deepEqual(errors, [])
  console.log(
    'PASS: first save, restart, per-model status, credential isolation, failed replacement, one-time connection, replacement and removal',
  )
}
async function mockUltra() {
  await app.evaluate(({ dialog }) => {
    const state = { operationalMode: 'ONLINE_CONNECTED', motorTemperature: 30 }
    const info = {
      deviceType: 'autoblow-ultra',
      firmwareVersion: '1.11',
      firmwareStatus: 'UP_TO_DATE',
    }
    globalThis.probe = { calls: [], targets: [], allow: false, dialogs: [] }
    dialog.showMessageBox = async (_, details) => {
      globalThis.probe.dialogs.push(details.detail)
      return { response: globalThis.probe.allow ? 1 : 0 }
    }
    globalThis.fetch = async (url, options) => {
      const endpoint = new URL(url).pathname.split('/').pop()
      globalThis.probe.calls.push(endpoint)
      if (endpoint === 'stream')
        return new Response(
          new ReadableStream({
            start(controller) {
              globalThis.pressUltra = () =>
                controller.enqueue(
                  new TextEncoder().encode('event: pause-button-pressed\r\ndata: {}\r\n\r\n'),
                )
              options.signal.addEventListener('abort', () => controller.close())
            },
          }),
        )
      if (options.headers['x-device-token'] !== 'test-no-real-token')
        throw Error('Credential mismatch')
      if (endpoint === 'connected')
        return Response.json({ ...info, connected: true, cluster: 'us-east-1.autoblowapi.com' })
      if (endpoint === 'info') return Response.json(info)
      if (endpoint === 'upload-funscript') {
        globalThis.probe.upload = JSON.parse(await options.body.get('file').text()).actions.slice(
          0,
          5,
        )
        state.operationalMode = 'SYNC_SCRIPT_PAUSED'
        state.syncScriptToken = 'fake'
      }
      if (endpoint === 'start') {
        state.operationalMode = 'SYNC_SCRIPT_PLAYING'
        globalThis.probe.lastTime = JSON.parse(options.body).startTimeMs
      }
      if (endpoint === 'oscillate') {
        const { speed, minY, maxY } = JSON.parse(options.body)
        globalThis.probe.targets.push({ speed, minY, maxY })
        Object.assign(state, {
          operationalMode: 'OSCILLATOR_PLAYING',
          oscillatorLowPoint: minY,
          oscillatorHighPoint: maxY,
          oscillatorTargetSpeed: speed,
        })
      }
      if (endpoint === 'stop')
        state.operationalMode = url.includes('/oscillate/')
          ? 'OSCILLATOR_PAUSED'
          : 'SYNC_SCRIPT_PAUSED'
      return Response.json(state)
    }
  })
}
async function autopilotChecks() {
  const page = win.locator('.autopilot')
  const btn = (name) => page.getByRole('button', { name, exact: true })
  const open = () =>
    win.locator('aside').getByRole('button', { name: 'Autopilot', exact: true }).click()
  const press = async (name) => btn(name).click()
  const slider = (name) => page.getByRole('slider', { name, exact: true })
  const stop = () => win.locator('header .stop').click()
  const timer = page.getByRole('switch', { name: 'Run timer' })
  const fits = async () =>
    assert.ok(
      await win.evaluate(() =>
        ['main', 'aside', '.autopilot', '.ap-options', '.ap-transport'].every((q) =>
          Array.from(document.querySelectorAll(q)).every((n) => n.scrollWidth <= n.clientWidth + 1),
        ),
      ),
    )
  await open()
  await btn('Start simulation').waitFor()
  assert.equal(await timer.getAttribute('aria-checked'), 'false')
  await fits()
  await snap('autopilot')
  const picker = page.getByRole('combobox', { name: 'Starting pattern' })
  const plot = page.locator('.ap-plot')
  const previewName = () => plot.getAttribute('aria-label').then((name) => name.split(' for ')[1])
  const patterns = await picker.locator('option').allTextContents()
  assert.equal(patterns.length, 13)
  assert.equal(patterns[0], 'Random')
  assert.equal(await picker.inputValue(), 'Gradual build')
  await press('Subtle')
  const previews = new Set()
  for (const name of patterns.slice(1)) {
    await picker.selectOption(name)
    assert.equal(await previewName(), name)
    assert.ok(await btn('Start simulation').isEnabled())
    previews.add(await plot.locator('path').last().getAttribute('d'))
  }
  assert.equal(previews.size, 12)
  await press('Varied')
  await picker.selectOption('Swell and fade')
  await snap('autopilot-picker')
  await picker.selectOption('Random')
  const first = await previewName()
  await press('Pick another random pattern')
  const randomName = await previewName()
  assert.notEqual(first, randomName)
  const previewLine = await plot.locator('path').last().getAttribute('d')
  await press('Hide preview')
  assert.equal(await plot.count(), 0)
  assert.equal(await page.locator('.ap-next').count(), 0)
  await press('Start simulation')
  await btn('Pause').waitFor()
  assert.equal(await page.locator('.ap-summary h2').innerText(), 'Autopilot')
  assert.equal(await picker.count(), 0)
  await snap('autopilot-hidden')
  await click('Dashboard')
  assert.equal(await win.locator('.hero h2').innerText(), 'Autopilot')
  await click('Open Autopilot')
  await press('Show preview')
  assert.equal(await page.locator('.ap-summary h2').innerText(), randomName)
  assert.equal(await plot.locator('path').last().getAttribute('d'), previewLine)
  // Verify automatic handoff to the next pattern without Skip.
  await win.evaluate(() => {
    const now = performance.now.bind(performance)
    performance.now = () => now() + 90000
  })
  await page.getByText(/Pattern 2/).waitFor()
  assert.notEqual(await previewName(), randomName)
  await stop()
  await btn('Start simulation').waitFor()
  await win.evaluate(() => {
    delete performance.now
  })
  await picker.selectOption('Descending steps')
  await press('High')
  await press('Bold')
  await press('Often')
  await press('Mixed')
  await press('Intense')
  await press('Custom')
  await slider('Travel minimum').fill('28')
  await slider('Travel maximum').fill('64')
  await slider('Maximum speed').fill('34')
  await slider('Minimum speed').fill('17')
  await timer.click()
  await slider('Duration').fill('6')
  await size(945, 690)
  await fits()
  await snap('autopilot-small')
  await press('Profiles')
  await win.getByLabel('Profile name').fill('Custom flow')
  await click('Save profile')
  await press('Reset')
  await press('Hide preview')
  await win.waitForTimeout(250)
  await win.reload()
  await open()
  await btn('Show preview').waitFor()
  assert.equal(await picker.inputValue(), 'Gradual build')
  await press('Profiles · 1')
  await click('Load Custom flow')
  assert.equal(await picker.inputValue(), 'Descending steps')
  await press('Show preview')
  assert.equal(await previewName(), 'Descending steps')
  assert.equal(await slider('Maximum speed').inputValue(), '34')
  assert.equal(await slider('Duration').inputValue(), '6')
  assert.equal(await btn('Custom').getAttribute('aria-pressed'), 'true')
  await size(1360, 910)
  await press('Start simulation')
  await btn('Pause').waitFor()
  assert.equal(await page.locator('.ap-summary h2').innerText(), 'Descending steps')
  assert.ok(await timer.isDisabled())
  await press('Skip')
  await page.getByText(/Pattern 2/).waitFor()
  await press('Finisher · 34%')
  await btn('Return to pattern').waitFor()
  await press('Pause')
  await btn('Resume').waitFor()
  assert.equal(await btn('Return to pattern').count(), 0)
  await press('Resume')
  await btn('Pause').waitFor()
  // Move the simulator clock forward without waiting six real minutes.
  await win.evaluate(() => {
    const now = performance.now.bind(performance)
    performance.now = () => now() + 361000
  })
  await btn('Start simulation').waitFor()
  await win.evaluate(() => {
    delete performance.now
  })
  await press('Start simulation')
  await btn('Pause').waitFor()
  await click('Dashboard')
  await win
    .locator('.hero')
    .getByText(/Autopilot/)
    .first()
    .waitFor()
  await snap('autopilot-dashboard')
  await click('Open Autopilot')
  await btn('Pause').waitFor()
  await win.keyboard.press('Escape')
  await btn('Start simulation').waitFor()
  await press('Profiles · 1')
  await click('Delete Custom flow')
  await click('Delete')
  await click('Close')
  await press('Reset')
  await press('Often')
  if (await win.locator('.toast').isVisible()) await win.locator('.toast').click()
  await press('Start simulation')
  await btn('Pause').waitFor()
  await press('Skip')
  await page.getByText(/Pattern 2/).waitFor()
  await win.locator('main').evaluate((m) => (m.scrollTop = 0))
  await win.waitForTimeout(1250)
  await snap('autopilot-running')
  await stop()
  await btn('Start simulation').waitFor()
  await press('Reset')
  await click('Settings')
  await click('VacuGlide 2')
  assert.equal(await win.locator('aside').getByText('Autopilot').count(), 1)
  await click('VacuPump')
  assert.equal(await win.locator('aside').getByText('Autopilot').count(), 0)
  await click('Autoblow AI Ultra')
  await click('Pair two devices')
  await click('Try in simulation')
  await win.locator('.pair-transport').waitFor()
  assert.equal(await win.locator('aside').getByText('Autopilot').count(), 1)
  await click('Settings')
  await click('Back to one device')
  console.log(
    'PASS: Ultra-only Autopilot, saved profiles, constraints, responsive layout, simulation, skip, override and pause',
  )
  await mockUltra()
  const probe = () => app.evaluate(() => globalThis.probe)
  const allow = (v) =>
    app.evaluate((_, v) => {
      globalThis.probe.allow = v
    }, v)
  const physical = () => app.evaluate(() => globalThis.pressUltra())
  await win.getByLabel('Device token').fill('test-no-real-token')
  await click('Connect')
  await win.getByRole('button', { name: 'Disconnect', exact: true }).waitFor()
  await open()
  await picker.selectOption('Heartbeat')
  await picker.selectOption('Random')
  await press('Pick another random pattern')
  await picker.selectOption('Gradual build')
  assert.equal((await probe()).targets.length, 0)
  await press('Start Autopilot')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.equal((await probe()).targets.length, 0)
  await allow(true)
  await press('Start Autopilot')
  await btn('Pause').waitFor()
  assert.equal((await probe()).targets.length, 1)
  await press('Hide preview')
  await press('Show preview')
  assert.equal((await probe()).targets.length, 1)
  await win.waitForFunction(
    () => document.querySelector('.ap-explain').innerText.includes('Transition'),
    undefined,
    { timeout: 7200 },
  )
  await win.waitForTimeout(380)
  assert.equal((await probe()).targets.length, 2)
  await press('Head')
  await slider('Maximum speed').fill('32')
  await win.waitForTimeout(390)
  assert.equal((await probe()).targets.at(-1).minY, 50)
  await press('Finisher · 32%')
  await win.waitForTimeout(200)
  assert.deepEqual((await probe()).targets.at(-1), { speed: 32, minY: 15, maxY: 85 })
  await press('Return to pattern')
  await win.waitForTimeout(280)
  assert.equal((await probe()).targets.at(-1).minY, 50)
  await physical()
  await btn('Resume').waitFor()
  const count = (await probe()).targets.length
  await press('Hide preview')
  await win.waitForTimeout(490)
  assert.equal((await probe()).targets.length, count)
  await physical()
  await btn('Pause').waitFor()
  assert.equal((await probe()).targets.length, count + 1)
  await press('Show preview')
  await press('Pause')
  await btn('Resume').waitFor()
  await press('Resume')
  await btn('Pause').waitFor()
  await click('Manual Drive')
  assert.ok(await win.locator('.now-chip').isVisible())
  await allow(false)
  await click('Start device')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.ok(await win.locator('.now-chip').isVisible())
  await allow(true)
  await click('Start device')
  await win.getByRole('button', { name: 'End run' }).waitFor()
  await open()
  await btn('Start Autopilot').waitFor()
  assert.equal(await page.locator('.ap-stat strong').last().innerText(), '00:00')
  await press('Start Autopilot')
  await btn('Pause').waitFor()
  await slider('Maximum speed').fill('19')
  await stop()
  await btn('Start Autopilot').waitFor()
  const writes = (await probe()).targets.length
  await win.waitForTimeout(390)
  assert.equal((await probe()).targets.length, writes)
  assert.ok(!(await probe()).calls.some((x) => x.includes('upload')))
  assert.deepEqual(errors, [])
  console.log(
    'PASS: mock Ultra start, automatic steps, live edits, finisher, physical and on-screen pause/resume, handoff, cancellation and priority stop',
  )
}
async function liveChecks() {
  const status = async () =>
    app.evaluate(() => ({
      starts: globalThis.probe.calls.filter((x) => x === 'start').length,
      uploads: globalThis.probe.calls.filter((x) => x === 'upload-funscript').length,
      at: globalThis.probe.lastTime,
      prompts: globalThis.probe.dialogs.length,
      detail: globalThis.probe.dialogs.at(-1),
    }))
  const press = () => app.evaluate(() => globalThis.pressUltra())
  const answer = (allowed) =>
    app.evaluate((_, v) => {
      globalThis.probe.allow = v
    }, allowed)
  const wait = async (name) => win.getByRole('button', { name, exact: true }).first().waitFor()
  const toggle = win.getByRole('switch', { name: 'Confirm every live start' })
  const stop = async () => {
    await win.keyboard.press('Escape')
    await wait('Start device')
    await win.waitForTimeout(90)
  }
  await mockUltra()
  await click('Settings')
  assert.equal(await toggle.getAttribute('aria-checked'), 'false')
  await win.getByLabel('Device token').fill('test-no-real-token')
  await win.getByRole('switch', { name: 'Remember token' }).click()
  await click('Connect')
  await wait('Disconnect')
  await win.getByText(/Autoblow stores uploaded scripts for 9 days/).waitFor()
  await click('Dashboard')
  await press()
  await win.waitForTimeout(100)
  assert.equal((await status()).prompts, 0)
  await click('Start device')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.equal((await status()).starts, 0)
  assert.equal((await status()).prompts, 1)
  assert.doesNotMatch((await status()).detail, /9 days/)
  await answer(true)
  await click('Start device')
  await wait('Pause')
  assert.equal((await status()).prompts, 2)
  await answer(false)
  await win.waitForTimeout(430)
  await press()
  await wait('Start device')
  await win.waitForTimeout(410)
  await press()
  await wait('Pause')
  assert.equal((await status()).starts, 2)
  assert.equal((await status()).prompts, 2)
  assert.equal((await status()).uploads, 1)
  assert.ok((await status()).at >= 350)
  await click('Pause')
  await wait('Start device')
  await win.waitForTimeout(410)
  await press()
  await wait('Pause')
  assert.equal((await status()).prompts, 2)
  await stop()
  await win.waitForTimeout(390)
  await press()
  await win.waitForTimeout(90)
  assert.equal((await status()).starts, 3)
  await click('Start device')
  await wait('Pause')
  await stop()
  assert.equal((await status()).prompts, 2)
  await click('Settings')
  await win.getByRole('slider', { name: 'Speed limit' }).fill('45')
  await click('Dashboard')
  await click('Start device')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.equal((await status()).prompts, 3)
  await answer(true)
  await click('Start device')
  await wait('Pause')
  await stop()
  assert.equal((await status()).prompts, 4)
  await click('Settings')
  await click('Disconnect')
  await click('Connect with saved token')
  await wait('Disconnect')
  assert.equal(await win.getByText(/Autoblow stores uploaded scripts for 9 days/).count(), 0)
  await click('Dashboard')
  await click('Start device')
  await wait('Pause')
  assert.equal((await status()).prompts, 5)
  await stop()
  const video = path.join(out, 'clip.webm')
  if (fs.existsSync(video)) {
    await click('Media center')
    await win.getByLabel('Load local videos').setInputFiles(video)
    await win.getByLabel('Pair script file').setInputFiles({
      name: 'test.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('0,0\n1000,75\n3000,0\n'),
    })
    await wait('Start device')
    await click('Start device')
    await wait('Pause')
    assert.equal((await status()).prompts, 6)
    await win.waitForFunction(() => document.querySelector('video').currentTime > 0.15, undefined, {
      polling: 10,
    })
    await press()
    await wait('Start device')
    const at = await win.locator('video').evaluate((v) => v.currentTime)
    await escapeWindowed(win.locator('.media-center video'))
    assert.ok(await win.locator('video').evaluate((v) => v.paused))
    await win.waitForTimeout(420)
    await press()
    await wait('Pause')
    assert.equal((await status()).prompts, 6)
    assert.ok(Math.abs((await status()).at - at * 1000) < 80)
    assert.ok(!(await win.locator('video').evaluate((v) => v.paused)))
    await win.locator('header .stop').click()
    await wait('Start device')
  }
  await click('Settings')
  await toggle.click()
  await win.waitForFunction(
    async () => (await window.pulse.load()).data.confirmEveryStart === true,
    undefined,
    { polling: 25 },
  )
  await click('Dashboard')
  const initial = (await status()).prompts
  await click('Start device')
  await wait('Pause')
  await click('Pause')
  await wait('Start device')
  await win.waitForTimeout(120)
  await click('Start device')
  await wait('Pause')
  assert.equal((await status()).prompts, initial + 2)
  await stop()
  await click('Settings')
  await click('Disconnect')
  assert.deepEqual(errors, [])
  console.log(
    'PASS: first start, cancellation, limit changes, reconnect, strict mode, pause and resume from Ultra, idle and Stop guards' +
      (fs.existsSync(video) ? ', synchronized video' : ''),
  )
}

// Exercise both the renderer shortcut and Electron's pre-input hardware stop.
const videoState = (video) => video.evaluate((v) => ({ paused: v.paused, time: v.currentTime }))
async function verifyPlayback(video, before) {
  if (!before.paused)
    await win.waitForFunction(
      (t) => document.querySelector('.media-center video').currentTime > t,
      before.time,
      { polling: 20, timeout: 1000 },
    )
  const after = await videoState(video)
  assert.equal(after.paused, before.paused)
  if (before.paused) assert.equal(after.time, before.time)
  else assert.ok(after.time > before.time)
}

async function escapeWindowed(video) {
  assert.equal(await win.locator('header .stop kbd').count(), 0)
  const before = await videoState(video)
  await win.keyboard.press('Escape')
  await win.keyboard.press('Escape')
  await verifyPlayback(video, before)
}

async function escapeFullscreen(video) {
  const enter = win.getByRole('button', { name: 'Enter fullscreen', exact: true })
  const status = win.locator('.screen-status .stop')
  await status.waitFor()
  assert.equal(await status.locator('kbd').count(), 0)
  const before = await videoState(video)
  await win.keyboard.down('Escape')
  try {
    await enter.waitFor()
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()),
      false,
    )
    // Holding Escape across the transition must not become a second shortcut.
    await win.keyboard.down('Escape')
    await verifyPlayback(video, before)
  } finally {
    await win.keyboard.up('Escape')
  }
}

async function pairedVideoChecks(live) {
  await size(1360, 910)
  await click('Media center')
  const card = win.locator('.gm-card')
  await card.waitFor()
  const button = (name) => win.getByRole('button', { name, exact: true }).first()
  const start = live ? 'Start Glide' : 'Simulate Glide'
  const remote = card.getByRole('slider', { name: 'Glide speed' })
  const play = live ? 'Start Ultra' : 'Play synced'
  const video = win.locator('.media-center video')
  const position = win.getByRole('slider', { name: 'Video position' })
  const loadVideo = win.getByLabel('Load local videos')
  if (!live) {
    const testPath = path.join(out, 'paired.webm')
    const script = path.join(out, 'paired.csv')
    fs.writeFileSync(script, '0,0\n15000,60\n30000,0\n')
    await loadVideo.setInputFiles([testPath, script])
    await win.locator('.sync-info.ready').waitFor()
  }
  assert.ok(await button(start).isDisabled())
  await remote.fill('19')
  await click(play)
  await button('Pause').waitFor()
  if (live) {
    const [u, g] = await app.evaluate(() => Object.values(globalThis.dualTest.states))
    assert.equal(u.operationalMode, 'SYNC_SCRIPT_PLAYING')
    assert.notEqual(g.operationalMode, 'TARGET_SPEED_PLAYING')
    assert.equal(g.syncScriptToken, 'test-glide')
    await app.evaluate(() => {
      globalThis.dualTest.accept = false
    })
    await click(start)
    await win.getByText('Glide start cancelled.', { exact: true }).waitFor()
    assert.ok(await video.evaluate((v) => !v.paused))
    await app.evaluate(() => {
      globalThis.dualTest.accept = true
    })
  }
  await click(start)
  await button('Stop Glide').waitFor()
  await remote.fill('24')
  await card.getByText(/24%/).last().waitFor()
  await win.waitForTimeout(490)
  if (live) assert.equal(await app.evaluate(() => globalThis.dualTest.states.glide.targetSpeed), 24)
  const minus = card.locator('.minus')
  await minus.focus()
  await win.keyboard.down('Space')
  await card.getByText('Holding Stroke −').waitFor()
  await win.keyboard.up('Space')
  await card.locator('.minus:enabled').waitFor()
  if (live)
    assert.equal(await app.evaluate(() => globalThis.dualTest.states.glide.strokeMinusValve), false)
  await position.fill('6200')
  await win.waitForFunction(() => {
    const v = document.querySelector('.media-center video')
    return !v.paused && v.currentTime >= 6.2
  })
  if (live)
    assert.deepEqual(
      await app.evaluate(() =>
        Object.values(globalThis.dualTest.states).map((s) => s.operationalMode),
      ),
      ['SYNC_SCRIPT_PLAYING', 'TARGET_SPEED_PLAYING'],
    )
  await click('Dashboard')
  await button('Open player').waitFor()
  await escapeWindowed(video)
  await click('Open player')
  await button('Stop Glide').waitFor()
  await snap('paired-media' + (live ? '-live' : ''))
  if (!live) {
    await size(945, 700)
    await snap('paired-media-small')
    assert.ok(await win.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
    await size(1360, 910)
  }
  await click('Enter fullscreen')
  await win.locator('.fullscreen .gm-grip').waitFor()
  await win.mouse.move(10, 10)
  await win.waitForTimeout(450)
  await win.locator('.fullscreen .gm-card:not(.expanded)').waitFor()
  await card.hover()
  await button('Stop Glide').waitFor()
  const grip = card.locator('.gm-grip')
  const before = await grip.boundingBox()
  await win.mouse.move(before.x + 8, before.y + 10)
  await win.mouse.down()
  await win.mouse.move(105, 170, { steps: 8 })
  await win.mouse.up()
  const after = await grip.boundingBox()
  assert.ok(after.x < 160 && after.y > 70)
  await card.locator('.gm-pin').click()
  await win.mouse.move(15, 10)
  await snap('paired-full' + (live ? '-live' : ''))
  await click('Stop Glide')
  await button(start).waitFor()
  assert.ok(await video.evaluate((v) => !v.paused))
  await click(start)
  await button('Stop Glide').waitFor()
  await click('Pause')
  await button(live ? 'Resume Ultra' : 'Resume sync').waitFor()
  assert.ok(await button(start).isDisabled())
  if (live)
    assert.deepEqual(
      await app.evaluate(() =>
        Object.values(globalThis.dualTest.states).map((s) => s.operationalMode),
      ),
      ['SYNC_SCRIPT_PAUSED', 'TARGET_SPEED_PAUSED'],
    )
  await escapeFullscreen(video)
  await escapeWindowed(video)
  await click('Enter fullscreen')
  await button('Exit fullscreen').waitFor()
  await click(live ? 'Resume Ultra' : 'Resume sync')
  await button('Pause').waitFor()
  await button(start).waitFor()
  await click(start)
  await button('Stop Glide').waitFor()
  const writesBeforeExit = live ? await app.evaluate(() => globalThis.dualTest.writes.length) : 0
  await card.locator('.gm-pin').focus()
  await escapeFullscreen(video)
  await escapeWindowed(video)
  await button('Stop Glide').waitFor()
  if (live) {
    assert.deepEqual(
      await app.evaluate(() =>
        Object.values(globalThis.dualTest.states).map((s) => s.operationalMode),
      ),
      ['SYNC_SCRIPT_PLAYING', 'TARGET_SPEED_PLAYING'],
    )
    assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), writesBeforeExit)
  }
  await win.locator('header .stop').click()
  await button(play).waitFor()
  assert.ok(await video.evaluate((v) => v.paused && v.currentTime < 0.1))
  if (live) {
    await click(play)
    await button('Pause').waitFor()
    await click(start)
    await button('Stop Glide').waitFor()
    await app.evaluate(() =>
      globalThis.dualTest.events.ultra.enqueue(
        new TextEncoder().encode('event: pause-button-pressed\n\n'),
      ),
    )
    await win.waitForFunction(() => document.querySelector('.media-center video').paused)
    await button('Start Glide').waitFor()
    assert.ok(await button('Start Glide').isDisabled())
    assert.deepEqual(
      await app.evaluate(() =>
        Object.values(globalThis.dualTest.states).map((s) => s.operationalMode),
      ),
      ['SYNC_SCRIPT_PAUSED', 'TARGET_SPEED_PAUSED'],
    )
  }
  await click('Manual Drive')
  await button(live ? 'Start both' : 'Simulate both').waitFor()
  console.log(
    'PASS: paired Media Center, manual Glide, seek, dashboard, fullscreen hover/drag/pin, pause and Escape with ' +
      (live ? 'mock devices' : 'simulation'),
  )
}
async function pairChecks() {
  const button = (name) => win.getByRole('button', { name, exact: true }).first()
  const tap = async (name) =>
    button(name).evaluate((el) => {
      if (el.disabled) throw Error('Disabled ' + el.innerText)
      el.click()
    })
  const header = win.locator('header')
  const menu = header.locator('.badge')
  const end = header.locator('.stop')
  assert.match(await end.getAttribute('class'), /quiet/)
  await menu.click()
  assert.equal(await header.locator('.menu-device').count(), 3)
  await snap('pair-menu')
  await header.getByRole('button', { name: 'Pair two devices', exact: true }).click()
  await win.locator('.pair-setup').waitFor()
  await tap('Back to one device')
  await menu.click()
  await tap('Manage connections')
  await win.locator('.connection-panel').waitFor()
  const network = process.argv.includes('--network')
  const auto = win.getByRole('switch', { name: 'Automatic Network Check' })
  assert.ok(await auto.isDisabled())
  const logsSwitch = win.getByRole('switch', { name: 'Paired timing logs' })
  assert.equal(await logsSwitch.getAttribute('aria-checked'), 'false')
  await logsSwitch.click()
  await win.locator('[aria-label="Paired timing logs"][aria-checked="true"]').waitFor()
  await win.locator('[aria-label="Automatic Network Check"]:enabled').waitFor()
  assert.equal(await auto.getAttribute('aria-checked'), 'false')
  if (network) {
    await auto.click()
    await win.locator('[aria-label="Automatic Network Check"][aria-checked="true"]').waitFor()
    await auto.scrollIntoViewIfNeeded()
    await snap('network-preferences')
  }
  await win.locator('.connection-panel').scrollIntoViewIfNeeded()
  assert.equal(await win.locator('aside').getByText('Paired Mode', { exact: true }).count(), 0)
  await snap('pair-choice')
  await tap('Pair two devices')
  await snap('pair-settings')
  assert.equal(await win.locator('.pair-entry input').count(), 2)
  await tap('Try in simulation')
  await win.locator('.paired-mode').waitFor()
  if (network) assert.deepEqual(fs.readdirSync(path.join(user, 'NetworkChecks', 'Paired')), [])
  assert.equal(await win.locator('h1').innerText(), 'Manual Drive')
  if (fs.existsSync(path.join(out, 'paired.webm'))) await pairedVideoChecks(false)
  await snap('pair-start')
  assert.equal(await win.getByText('Timing preview', { exact: true }).count(), 0)
  await tap('Generator')
  await tap('Top and bottom')
  await win.getByText('Limits and planned timing checked').waitFor()
  assert.equal(await button('Full session').getAttribute('aria-pressed'), 'true')
  await tap('8 seconds')
  await tap('Every third stroke')
  await win.getByText('Limits and planned timing checked').waitFor()
  await snap('paired-generator')
  await tap('Wide travel')
  await win.getByText('Going up · Stroke −').waitFor()
  await tap('8 seconds')
  await snap('preview-direction')
  await tap('Open in studio')
  assert.equal(
    await win.getByLabel('Valve timing', { exact: true }).inputValue(),
    'Travel direction',
  )
  assert.equal(await win.getByLabel('Going up', { exact: true }).inputValue(), 'minus')
  assert.equal(await win.getByLabel('Going down', { exact: true }).inputValue(), 'plus')
  await win.getByLabel('Paired session title').fill('Range exchange')
  await win.getByLabel('Paired session title').blur()
  await snap('paired-studio')
  await tap('8 seconds')
  await win.getByLabel('Paired position', { exact: true }).fill('1020')
  await win
    .getByText(/Stroke \+ open · Moving down/)
    .first()
    .waitFor()
  await tap('Reset')
  await tap('Full session')
  await tap('Play simulation')
  await win.waitForTimeout(160)
  await tap('Dashboard')
  await win.locator('.pair-overview').getByText('Range exchange').waitFor()
  await tap('Pause simulation')
  await tap('Session studio')
  const scrub = win.getByLabel('Paired position', { exact: true })
  assert.ok(+(await scrub.inputValue()) > 0)
  await scrub.fill('62000')
  assert.equal(await win.locator('.pp-list button[aria-pressed=true]').count(), 1)
  await tap('Reset')
  await win.getByLabel('Phase duration', { exact: true }).fill('28')
  await win.getByLabel('Ultra peak speed').fill('12')
  await win.getByLabel('Glide peak speed').fill('14')
  await win.getByLabel('Every N moves').fill('2')
  await tap('Duplicate phase')
  await tap('Move phase up')
  await tap('Remove phase')
  await tap('Save to library')
  await tap('Library')
  await win.getByText('Range exchange', { exact: true }).waitFor()
  await win.locator('.toast').click()
  await snap('paired-library')
  await tap('Open in studio')
  assert.equal(await win.getByLabel('Phase duration', { exact: true }).inputValue(), '28')
  await size(940, 690)
  await snap('paired-editor-small')
  assert.ok(await win.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 2))
  await size(1360, 910)
  await tap('Manual Drive')
  await tap('Simulate both')
  await button('Stop both').waitFor()
  assert.doesNotMatch(await end.getAttribute('class'), /quiet/)
  await tap('Dashboard')
  await win.locator('.pair-overview').waitFor()
  await tap('Open Manual Drive')
  await win.keyboard.press('Escape')
  await button('Simulate both').waitFor()
  await size(940, 690)
  await snap('pair-small')
  assert.ok(await win.locator('main').evaluate((el) => el.scrollWidth <= el.clientWidth + 1))
  await tap('Settings')
  await win.locator('.pair-setup').waitFor()
  await snap('pair-setup-small')
  await mockPair()
  for (const [i, m] of ['ultra', 'glide'].entries())
    await win
      .locator('.pair-entry input')
      .nth(i)
      .fill('mock-' + m)
  await tap('Connect pair')
  await button('Start both').waitFor()
  assert.equal(await win.locator('h1').innerText(), 'Manual Drive')
  await tap('Session studio')
  assert.equal(fs.readdirSync(path.join(user, 'Timing')).length, 0)
  await win.locator('.pp-timing summary').click()
  await win.getByText(/Idle round trips/).waitFor()
  await win.locator('.pp-timing summary').click()
  await tap('Play simulation')
  await win.waitForTimeout(250)
  await tap('Pause simulation')
  await tap('Reset')
  assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), 0)
  await tap('Manual Drive')
  await button('Start both').click()
  await win.getByText('Paired start cancelled.', { exact: true }).waitFor()
  assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), 0)
  await app.evaluate(() => {
    globalThis.dualTest.accept = true
    globalThis.dualTest.cancelWithButton = true
  })
  await tap('Start both')
  await win.waitForTimeout(300)
  assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), 0)
  await app.evaluate(() => {
    globalThis.dualTest.cancelWithButton = false
  })
  await tap('Start both')
  await win.locator('.pair-transport .stop').waitFor()
  await win.getByRole('slider', { name: 'Ultra speed' }).fill('27')
  await win.getByRole('slider', { name: 'Glide speed' }).fill('23')
  await win.waitForTimeout(550)
  assert.deepEqual(
    await app.evaluate(() => [
      globalThis.dualTest.states.ultra.oscillatorTargetSpeed,
      globalThis.dualTest.states.glide.targetSpeed,
    ]),
    [27, 23],
  )
  await win.locator('.pair-valves .minus').focus()
  await win.keyboard.down('Space')
  await win.getByText('Holding Stroke −', { exact: true }).waitFor()
  await win.keyboard.up('Space')
  await win.getByText('Both valves closed', { exact: true }).first().waitFor()
  await menu.click()
  assert.equal(await header.getByText('Running', { exact: true }).count(), 2)
  await snap('pair-running')
  await menu.click()
  await app.evaluate(() =>
    globalThis.dualTest.events.glide.enqueue(
      new TextEncoder().encode('event: pause-button-pressed\n\n'),
    ),
  )
  await button('Start both').waitFor()
  const trace = await app.evaluate(() => globalThis.dualTest.writes)
  assert.ok(trace.includes('oscillate/stop') && trace.includes('target-speed/stop'))
  assert.equal(trace.filter((x) => x === 'valve/stroke-minus').length, 2)
  if (network) await win.getByText('Network report saved', { exact: true }).waitFor()
  const writesBeforeRating = trace.length
  await tap('Rate this pairing')
  await win
    .getByText(/Stroke − × 1 · Last/)
    .first()
    .waitFor()
  await tap('8 out of 10')
  await tap('No')
  await tap('Save rating')
  await win.getByText(/1 exact · 8.0/).waitFor()
  await win.locator('.rating-entry').scrollIntoViewIfNeeded()
  await snap('rating-panel')
  await tap('Close ratings')
  const rating = await win.evaluate(async () => (await window.pulse.load()).data.pairRatings[0])
  assert.equal(rating.holds.minus.count, 1)
  assert.equal(rating.score, 8)
  assert.equal(rating.ultra, 27)
  assert.equal(rating.glide, 23)
  assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), writesBeforeRating)
  await tap('Start both')
  await win.locator('.pair-transport .stop').waitFor()
  await win.keyboard.press('Escape')
  await button('Start both').waitFor()
  assert.equal(await app.evaluate(() => globalThis.dualTest.dialogs), 3)
  await size(1360, 910)
  await tap('Session studio')
  await app.evaluate(() => {
    globalThis.dualTest.accept = false
  })
  await tap('Start both devices')
  await win.getByText('Paired session cancelled.', { exact: true }).waitFor()
  assert.ok(
    !(await app.evaluate(() => globalThis.dualTest.writes.some((v) => v.includes('upload')))),
  )
  await app.evaluate(() => {
    globalThis.dualTest.accept = true
  })
  await tap('Start both devices')
  await button('Pause both').waitFor()
  assert.ok(await scrub.isDisabled())
  await win.locator('header .badge').blur()
  await snap('studio-both-live')
  await tap('Manual Drive')
  await button('Open session').waitFor()
  await tap('Open session')
  await tap('Pause both')
  await button('Resume both').waitFor()
  await scrub.fill('17100')
  await scrub.blur()
  await snap('studio-both-paused')
  await tap('Resume both')
  await button('Pause both').waitFor()
  assert.deepEqual(
    await app.evaluate(() => Object.values(globalThis.dualTest.states).map((s) => s.requestedAt)),
    [17100, 17100],
  )
  assert.equal(
    await app.evaluate(() => globalThis.dualTest.writes.filter((p) => p.includes('upload')).length),
    2,
  )
  await tap('Dashboard')
  await win.keyboard.press('Escape')
  await tap('Session studio')
  await button('Start both devices').waitFor()
  assert.ok(
    await app.evaluate(() =>
      Object.values(globalThis.dualTest.states).every(
        (s) => s.operationalMode === 'SYNC_SCRIPT_PAUSED',
      ),
    ),
  )
  await tap('Start both devices')
  await button('Pause both').waitFor()
  await app.evaluate(() => {
    globalThis.dualTest.clockReplies = { ultra: [568, 160], glide: [33, 35] }
  })
  await win
    .locator('.pp-timing summary')
    .getByText(/1 recovery/)
    .waitFor()
  await button('Pause both').waitFor()
  await win.locator('.pp-timing summary').click()
  await win
    .locator('.pp-timing')
    .getByText(/First check · Ultra 5\d\d ms · Glide \d+ ms/)
    .waitFor()
  await win.locator('.pp-readings').scrollIntoViewIfNeeded()
  await snap('timing-recovered')
  await app.evaluate(() => {
    globalThis.dualTest.delay = 1100
  })
  await win
    .getByText(/VacuGlide 2 did not return a complete timing check/)
    .first()
    .waitFor()
  await win.locator('.pp-slow').waitFor()
  assert.equal(await win.locator('.pp-slow td').last().innerText(), 'Unavailable')
  await win.locator('.pp-readings').scrollIntoViewIfNeeded()
  await snap('timing-stop')
  if (network) await win.getByText('Network report saved', { exact: true }).first().waitFor()
  const timingFolder = path.join(user, 'Timing')
  const logs = fs
    .readdirSync(timingFolder)
    .filter((f) => f.endsWith('.jsonl'))
    .sort()
  assert.ok(logs.length > 0 && logs.length <= 5)
  if (network) {
    const reports = path.join(user, 'NetworkChecks', 'Paired')
    assert.deepEqual(
      fs.readdirSync(reports).sort(),
      logs.map((name) => name.slice(0, -6)),
    )
    const lastReport = path.join(reports, logs.at(-1).slice(0, -6))
    const summary = fs.readFileSync(path.join(lastReport, 'summary.txt'), 'utf8')
    assert.match(summary, /clock check deadline missed/)
    assert.match(summary, /Recovered checks · 1/)
    assert.match(summary, /Failed Studio clock checks/)
    assert.match(summary, /retry\s+glide\s+(pending|cancelled|timeout)/)
    assert.ok(
      fs.readFileSync(path.join(lastReport, 'network.csv'), 'utf8').trim().split('\n').length >= 2,
    )
    assert.match(fs.readFileSync(path.join(lastReport, 'device-requests.csv'), 'utf8'), /,retry,/)
    console.log(
      'PASS: network helper launch, paired report rotation, final clock recovery and deadline captured',
    )
  }
  const rawTiming = fs.readFileSync(path.join(timingFolder, logs.at(-1)), 'utf8')
  assert.doesNotMatch(
    rawTiming,
    /mock-ultra|mock-glide|test-ultra|test-glide|Range exchange|syncScriptToken|x-device-token/,
  )
  const traceRows = rawTiming
    .trim()
    .split('\n')
    .map((x) => JSON.parse(x))
  assert.equal(traceRows[0].mode, 'studio')
  assert.ok(traceRows.some((row) => row.event === 'check' && row.result === 'recovered'))
  assert.ok(traceRows.some((row) => row.event === 'request' && row.attempt === 'retry'))
  assert.equal(traceRows.at(-1).event, 'end')
  assert.equal(traceRows.at(-1).reason, 'deadline')
  for (const { id } of traceRows.filter((row) => row.event === 'request')) {
    assert.equal(
      traceRows.filter((row) => row.id === id && ['reply', 'outstanding'].includes(row.event))
        .length,
      1,
    )
  }
  await app.evaluate(() => {
    globalThis.dualTest.delay = 0
  })
  console.log(
    'PASS: paired live transport with fake devices, cancellation, upload, locked controls, paused seek and stop',
  )
  await tap('Settings')
  if (fs.existsSync(path.join(out, 'paired.webm'))) {
    await pairedVideoChecks(true)
    await tap('Settings')
  }
  await tap('Disconnect pair')
  await button('Pair two devices').waitFor()
  assert.match(await end.getAttribute('class'), /quiet/)
  const beforeLink = await app.evaluate(() => globalThis.dualTest.writes.length)
  await win.getByLabel('Device token', { exact: true }).fill('mock-ultra')
  await win.getByRole('switch', { name: 'Remember token', exact: true }).click()
  await tap('Connect')
  await button('Disconnect').waitFor()
  await tap('Pair two devices')
  assert.equal(await win.locator('.pair-entry input').count(), 1)
  await win.locator('.pair-entry input').fill('mock-glide')
  await win.getByRole('switch', { name: 'Remember new tokens' }).click()
  await tap('Connect pair')
  await button('Start both').waitFor()
  await tap('Settings')
  await tap('Disconnect pair')
  await button('Pair two devices').waitFor()
  await tap('Pair two devices')
  assert.equal(await win.locator('.pair-entry input').count(), 0)
  assert.equal(
    await win.locator('.pair-credential').getByText('Token saved', { exact: true }).count(),
    2,
  )
  await tap('Connect pair')
  await button('Start both').waitFor()
  await tap('Settings')
  await tap('Disconnect pair')
  await button('Pair two devices').waitFor()
  await tap('Manual Drive')
  await button('Start simulation').waitFor()
  assert.equal(await win.locator('.paired-mode').count(), 0)
  assert.equal(await app.evaluate(() => globalThis.dualTest.writes.length), beforeLink)
  await win.reload()
  await win.locator('.hero h2').waitFor()
  assert.equal(await win.locator('.dash .pair-shortcut').count(), 0)
  await tap('Settings')
  await win
    .locator('.connection-panel .pair-shortcut')
    .getByText(/Both tokens saved/)
    .waitFor()
  await snap('saved-pair-shortcut')
  assert.ok(
    await win
      .locator('.pair-shortcut')
      .evaluate(
        (el) =>
          el.getBoundingClientRect().bottom <=
          document.querySelector('.device-choices').getBoundingClientRect().top,
      ),
  )
  await tap('Pair two devices')
  await tap('Try in simulation')
  await tap('Library')
  await win.getByText('Range exchange', { exact: true }).waitFor()
  await tap('Open in studio')
  assert.equal(await win.getByLabel('Every N moves').inputValue(), '2')
  const pairFile = path.join(user, 'range.pair.pulse.json')
  await app.evaluate(
    ({ session }, file) =>
      session.defaultSession.once('will-download', (_, item) => item.setSavePath(file)),
    pairFile,
  )
  await tap('Export pair')
  for (let i = 0; i < 40 && !fs.existsSync(pairFile); i++) await win.waitForTimeout(100)
  assert.equal(JSON.parse(fs.readFileSync(pairFile, 'utf8')).steps[0].every, 2)
  await tap('Library')
  await tap('Remove Range exchange')
  await tap('Remove project')
  assert.equal(await win.getByText('Range exchange', { exact: true }).count(), 0)
  await win.getByLabel('Import paired project').setInputFiles(pairFile)
  await tap('Replace draft')
  assert.equal(await win.getByLabel('Every N moves').inputValue(), '2')
  console.log(
    'PASS: paired prompt, editor, active simulation, library, restart, file round trip and hardware isolation',
  )
  assert.deepEqual(errors, [])
  console.log(
    'PASS: device menu, quiet stop, paired preview, simulated and mock live runs, limits, independent edits, valve release and both stops',
  )
}

async function previewChecks() {
  assert.equal(await app.evaluate(({ app }) => app.getPath('userData')), user)
  await win.evaluate(async () => {
    const { data } = await window.pulse.load()
    data.limits = { ...data.limits, low: 0, high: 100, speed: 100 }
    data.glideLimits = { ...data.limits }
    await window.pulse.save(data)
  })
  await win.reload()
  await win.locator('.hero h2').waitFor()
  await click('Settings')
  await click('Pair two devices')
  await click('Try in simulation')
  await click('Generator')
  await win.getByText(/Ultra up to 100% · Travel 0–100% · Glide up to 100%/).waitFor()
  const button = (name) => win.getByRole('button', { name, exact: true }).first()
  const prompt = win.getByLabel('Paired prompt', { exact: true })
  for (const name of [
    'Top and bottom',
    'Every third stroke',
    'Wide travel',
    'Timed groups',
    'Motor only',
  ]) {
    await click(name)
    await win.getByText('Limits and planned timing checked').waitFor()
    assert.equal(await button('Full session').getAttribute('aria-pressed'), 'true', name)
    const ticks = win.locator('.pp-ticks span')
    assert.equal(
      await ticks.last().innerText(),
      await win.locator('.pp-scrub b').last().innerText(),
    )
    if (name === 'Top and bottom') {
      assert.match(await prompt.inputValue(), /Ultra speed 10%, travel 80–100%/)
      await snap('preview-top')
    }
    if (name === 'Every third stroke') await snap('paired-generator')
    await click('8 seconds')
    assert.equal(await ticks.last().innerText(), '00:08')
    if (name === 'Every third stroke') {
      assert.match(
        await win.locator('.pp-chart').innerText(),
        /0 in view · [1-9]\d* total openings/,
      )
      await win.getByLabel('Paired position', { exact: true }).fill('9000')
      assert.equal(await ticks.first().innerText(), '00:08')
      assert.match(await win.locator('.pp-chart').innerText(), /[1-9]\d* in view/)
    }
    if (name === 'Top and bottom') {
      assert.deepEqual((await win.locator('.pp-axis b').allInnerTexts()).slice(-2), ['× 8', '× 7'])
      await snap('preview-detail')
    }
  }
  await prompt.fill(
    'Ultra speed 50%, travel 80–100%, increase suction at the top, decrease suction at the bottom, Glide speed 15%',
  )
  await click('Generate')
  await win
    .getByText(/no closure gap/)
    .first()
    .waitFor({ state: 'attached' })
  assert.deepEqual(errors, [])
  console.log(
    'PASS: five paired presets, full session default, zoomed counts and custom timing warning',
  )
}

async function run() {
  await launch()
  await size(1360, 910)
  await snap('dashboard')
  console.log('Initial render', await win.title())
  if (process.argv.includes('--pair-previews')) return previewChecks()
  if (process.argv.includes('--paired')) return pairChecks()
  if (process.argv.includes('--glide-pilot')) return glidePilotChecks()
  if (process.argv.includes('--autopilot')) return autopilotChecks()
  if (process.argv.includes('--live')) return liveChecks()
  if (process.argv.includes('--quick')) return
  if (process.argv.includes('--tokens')) return tokenScreen()
  if (process.argv.includes('--words')) return vocabulary()
  if (process.argv.includes('--guide')) return promptGuide()
  if (process.argv.includes('--timeline')) return timeline()
  if (process.argv.includes('--sweep')) return sweep()
  if (process.argv.includes('--glide')) return testGlide()
  await click('Play session')
  await win.waitForTimeout(1200)
  assert.ok((await win.locator('.timebar span').first().innerText()) !== '00:00')
  await click('Manual Drive')
  assert.equal(
    await win.getByRole('switch', { name: 'Run timer' }).getAttribute('aria-checked'),
    'false',
  )
  assert.ok(await win.locator('.now-chip').isVisible())
  await click('Media center')
  assert.ok(await win.locator('.now-chip').isVisible())
  await click('Dashboard')
  await click('Pause')
  await win.keyboard.press('Escape')
  await click('Session studio')
  await win.getByLabel('Session title').fill('Local check')
  await click('Add phase')
  await win.getByLabel('Duration 6').fill('21')
  await snap('studio')
  await click('Save to library')
  const saved = path.join(user, 'saved.pulse.json')
  await app.evaluate(
    ({ session }, target) =>
      session.defaultSession.once('will-download', (_evt, item) => item.setSavePath(target)),
    saved,
  )
  await click('Export')
  await click('PulseDeck project (.pulse.json)')
  for (let i = 0; i < 40 && !fs.existsSync(saved); i++) await win.waitForTimeout(100)
  assert.equal(JSON.parse(fs.readFileSync(saved, 'utf8')).title, 'Local check')
  await click('Library')
  await click('Saved')
  await win.locator('.cover strong').filter({ hasText: 'Local check' }).first().waitFor()
  await click('Generator')
  await click('MCP drafts')
  const config = JSON.parse(await win.getByLabel('MCP configuration').inputValue())
  assert.ok(fs.existsSync(config.mcpServers.pulsedeck.args[0]))
  await click('Close')
  await win.getByLabel('Quick prompt').fill('8 min, 5 phases, smooth, 50% with breaks')
  await click('Generate')
  const generatedTitle = await win.locator('.split h2').last().innerText()
  await snap('generator')
  await click('Open in studio')
  assert.equal(await win.locator('.phase-edit:not(.labels)').count(), 5)
  await click('Settings')
  await click('VacuPump')
  await snap('settings')
  await click('Dashboard')
  await win.getByText('Pressure check', { exact: true }).first().waitFor()
  assert.ok(await win.locator('.alert').isVisible())
  await click('Settings')
  const cap = win.getByRole('slider', { name: 'Vacuum limit', exact: true })
  assert.equal(await cap.inputValue(), '0')
  assert.equal(await cap.getAttribute('step'), '0.5')
  await cap.press('End')
  assert.equal(await cap.inputValue(), '17')
  assert.ok(await win.locator('.vacuum-control .zone-red:visible').first().isVisible())
  await cap.press('Home')
  for (let i = 0; i < 10; i++) await cap.press('ArrowRight')
  assert.equal(await cap.inputValue(), '5')
  assert.equal(await win.locator('.pump-limit strong').first().innerText(), '5.0 inHg')
  await snap('pump-settings')
  await click('Manual Drive')
  const target = win.getByRole('slider', { name: 'Vacuum target', exact: true })
  assert.equal(await win.getByRole('button', { name: 'Open pressure editor' }).count(), 0)
  assert.equal(await target.inputValue(), '0')
  assert.ok(await win.getByRole('button', { name: 'Start simulation' }).isDisabled())
  await cap.press('Home')
  assert.ok(await target.isDisabled())
  for (let i = 0; i < 10; i++) await cap.press('ArrowRight')
  assert.equal(await target.getAttribute('max'), '5')
  await target.fill('2')
  await click('Start simulation')
  assert.equal(
    await win.getByRole('switch', { name: 'Run timer' }).getAttribute('aria-checked'),
    'false',
  )
  await click('Increase vacuum target')
  await win.locator('.pump-target strong').getByText('2.5 inHg').waitFor()
  await snap('manual-pump')
  await click('Dashboard')
  await win.locator('.hero .stats').filter({ hasText: '2.5 inHg target' }).waitFor()
  await click('Open controls')
  await target.press('Home')
  await win.getByRole('button', { name: 'Start simulation' }).waitFor()
  assert.equal(await target.inputValue(), '0')
  await click('Session studio')
  const hold = win.getByLabel('Hold target 2 inHg', { exact: true })
  assert.equal(Number(await hold.inputValue()), 0.5)
  assert.equal(await win.locator('.pump-measured strong').innerText(), '—')
  await hold.fill('6.5')
  await win.getByText(/exceeds the vacuum limit/).waitFor()
  assert.equal(await hold.getAttribute('class'), 'zone-yellow')
  await hold.fill('10.5')
  assert.equal(await hold.getAttribute('class'), 'zone-red')
  await hold.fill('17.5')
  await win.getByText(/Choose a hold target/).waitFor()
  await hold.fill('4.9')
  await win.getByText(/Choose a hold target/).waitFor()
  await hold.fill('5')
  await hold.press('Tab')
  assert.equal(await hold.getAttribute('class'), 'zone-green')
  await win.getByRole('button', { name: 'Play session', exact: true }).waitFor()
  await snap('pump-editor')
  await click('Play session')
  await win.getByLabel('Session position').fill('12000')
  await win.locator('.pump-target strong').getByText('5.0 inHg').waitFor()
  await win.keyboard.press('Escape')
  await click('Settings')
  await click('VacuGlide 2')
  await click('Dashboard')
  await click('Manual Drive')
  await click('Start simulation')
  await win.getByRole('button', { name: 'End run' }).waitFor()
  await click('Settings')
  assert.ok(await win.locator('.now-chip').isVisible())
  await win.keyboard.press('Escape')
  await click('Autoblow AI Ultra')
  await click('Manual Drive')
  await click('Middle')
  await click('Start simulation')
  await click('Low')
  await win.waitForFunction(() =>
    document.querySelector('.drive-values')?.innerText.includes('15–50'),
  )
  assert.equal(await win.getByText('Apply changes', { exact: true }).count(), 0)
  assert.equal(await win.locator('.drive-rail').count(), 0)
  await snap('manual')
  await click('Dashboard')
  await win.locator('.hero h2').filter({ hasText: 'Manual Drive' }).waitFor()
  await snap('overview-drive')
  await click('Open controls')
  await click('End run')
  await win.getByRole('switch', { name: 'Run timer' }).click()
  await win.getByRole('slider', { name: 'Run duration' }).press('Home')
  await click('Start simulation')
  await click('Media center')
  await win.locator('.now-chip').waitFor({ state: 'hidden', timeout: 3200 })
  await click('Manual Drive')
  await win.getByRole('switch', { name: 'Run timer' }).click()
  await click('Dashboard')
  await win.locator('.hero h2').filter({ hasText: generatedTitle }).waitFor()
  await click('Media center')
  const clip = path.join(out, 'clip.webm')
  const pairFile = async (name, len) =>
    win.getByLabel('Pair script file').setInputFiles({
      name,
      mimeType: 'text/csv',
      buffer: Buffer.from('0,0\n1000,65\n' + len + ',0\n'),
    })
  if (fs.existsSync(clip)) {
    const video = path.join(user, 'Evening.webm')
    fs.copyFileSync(clip, video)
    await win.getByLabel('Load local videos').setInputFiles(video)
    await win.getByText('No script paired', { exact: true }).waitFor()
    assert.ok(await win.getByRole('button', { name: 'Play synced', exact: true }).isDisabled())
    assert.ok(
      !(await win
        .locator('.media-center')
        .innerText()
        .then((s) => s.includes('Afterglow'))),
    )
    await pairFile('unrelated.csv', 2000)
    await win.getByText(/Length mismatch/).waitFor()
    assert.ok(await win.getByRole('button', { name: 'Play synced', exact: true }).isDisabled())
    await snap('mismatch')
    await pairFile('short.csv', 2800)
    await click('Fit to video')
    await win.getByText(/All earlier cues keep their exact timestamps/).waitFor()
    await click('Apply fit')
    await win.getByText(/hold at the end/).waitFor()
    await win.getByRole('button', { name: 'Undo fit' }).waitFor()
    await click('Undo fit')
    await win.getByText(/Length mismatch/).waitFor()
    const next = path.join(user, 'Night Drive [4K60] - [Studio].webm')
    fs.copyFileSync(clip, next)
    fs.writeFileSync(
      path.join(user, 'Night Drive.funscript'),
      JSON.stringify({
        metadata: { duration: 3 },
        actions: [
          { at: 0, pos: 0 },
          { at: 1000, pos: 60 },
          { at: 1040, pos: 100 },
          { at: 2300, pos: 0 },
        ],
      }),
    )
    await win.getByLabel('Load local videos').setInputFiles(next)
    await win.locator('.pairing').filter({ hasText: 'Night Drive.funscript' }).waitFor()
    await win.getByText('Matched', { exact: true }).waitFor()
    await win
      .getByText(/Original motion/)
      .first()
      .waitFor()
    await win.getByRole('switch', { name: 'Custom media limits' }).click()
    await win.getByText(/Media limits active/).waitFor()
    await win.getByRole('switch', { name: 'Custom media limits' }).click()
    assert.equal(await win.getByRole('switch', { name: 'Sync playback' }).count(), 0)
    assert.equal(await win.locator('.media-center .reading').count(), 0)
    assert.equal(await win.locator('.media-center .scrubber').count(), 1)
    const sound = () => win.locator('video').evaluate((v) => [v.muted, v.volume])
    const volume = win.getByRole('slider', { name: 'Volume', exact: true })
    assert.deepEqual(await sound(), [false, 0.6])
    await click('Mute')
    assert.deepEqual(await sound(), [true, 0.6])
    await click('Unmute')
    await volume.press('ArrowRight')
    assert.deepEqual(await sound(), [false, 0.61])
    await volume.press('Home')
    assert.equal((await sound())[0], true)
    await click('Unmute')
    assert.deepEqual(await sound(), [false, 0.61])
    await click('Mute')
    await volume.press('End')
    assert.deepEqual(await sound(), [false, 1])
    await volume.press('PageDown')
    const nativeFull = () =>
      app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen())
    await click('Enter fullscreen')
    await win.getByRole('button', { name: 'Exit fullscreen' }).waitFor()
    await snap('fullscreen')
    assert.equal(await nativeFull(), true)
    assert.ok(await win.locator('.screen-status .stop').isVisible())
    assert.ok(
      await win.evaluate(() => {
        const v = document.querySelector('video').getBoundingClientRect()
        return Math.abs(v.width - innerWidth) < 2 && Math.abs(v.height - innerHeight) < 2
      }),
    )
    await win.locator('video').dblclick()
    await win.getByRole('button', { name: 'Enter fullscreen' }).waitFor()
    await win.waitForTimeout(150)
    assert.equal(await nativeFull(), false)
    await win.keyboard.press('f')
    await win.getByRole('button', { name: 'Exit fullscreen' }).waitFor()
    await click('Play synced')
    await win.waitForFunction(() => document.querySelector('video').currentTime > 0.05)
    await click('Exit fullscreen')
    await win.getByRole('button', { name: 'Enter fullscreen' }).waitFor()
    assert.equal(await win.evaluate(() => document.querySelector('video').paused), false)
    await win.waitForTimeout(220)
    assert.ok(await win.evaluate(() => document.querySelector('video').currentTime > 0))
    const slider = win.getByLabel('Video position', { exact: true })
    const bounds = await slider.boundingBox()
    await win.mouse.click(bounds.x + bounds.width * 0.45, bounds.y + 10)
    await win.waitForFunction(() => document.querySelector('video').currentTime >= 1.25)
    await win.locator('main').evaluate((m) => (m.scrollTop = 0))
    await snap('media')
    await click('Dashboard')
    await win.locator('.hero h2').filter({ hasText: 'Night Drive' }).waitFor()
    assert.ok(!(await win.evaluate(() => document.querySelector('video').paused)))
    await click('Pause')
    assert.ok(await win.evaluate(() => document.querySelector('video').paused))
    await click('Media center')
    await win.locator('.pairing').filter({ hasText: 'Night Drive.funscript' }).waitFor()
    await click('Evening.webm')
    await win.getByText(/Length mismatch/).waitFor()
    await click('Night Drive [4K60] - [Studio].webm')
    await win.getByText('Matched', { exact: true }).waitFor()
    await win.keyboard.press('Escape')
    await win.locator('header .stop').click()
  }
  await click('Dashboard')
  await size(960, 690)
  await snap('small')
  await click('Settings')
  // Only this isolated process uses a fake device. Replace transport before entering any token.
  await mockUltra()
  await win.getByLabel('Device token').fill('test-no-real-token')
  await win.getByRole('switch', { name: 'Remember token' }).click()
  await click('Connect')
  await win.getByRole('button', { name: 'Disconnect' }).waitFor()
  await click('Dashboard')
  await click('Start device')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.ok(!(await app.evaluate(() => globalThis.probe.calls.includes('start'))))
  await app.evaluate(() => {
    globalThis.probe.allow = true
  })
  await click('Start device')
  await win.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  await win.keyboard.press('Escape')
  await win.getByRole('button', { name: 'Start device' }).waitFor()
  assert.ok(await app.evaluate(() => globalThis.probe.calls.includes('stop')))
  await click('Manual Drive')
  await click('Start device')
  await win.getByRole('button', { name: 'End run' }).waitFor()
  await win.getByRole('slider', { name: 'Motor speed' }).press('ArrowRight')
  await win.waitForFunction(() =>
    document.querySelector('.drive-values')?.innerText.includes('21%'),
  )
  await click('High')
  await win.waitForFunction(() =>
    document.querySelector('.drive-values')?.innerText.includes('50–85'),
  )
  await click('Media center')
  assert.ok(await win.locator('.now-chip').isVisible())
  await click('Dashboard')
  assert.ok(await win.locator('.hero h2').filter({ hasText: 'Manual Drive' }).isVisible())
  assert.equal(
    await app.evaluate(() => globalThis.probe.calls.filter((x) => x === 'oscillate').length),
    3,
  )
  if (fs.existsSync(clip)) {
    await click('Media center')
    const stops = await app.evaluate(
      () => globalThis.probe.calls.filter((x) => x === 'stop').length,
    )
    await click('Evening.webm')
    assert.ok(await win.getByRole('button', { name: 'Start device', exact: true }).isDisabled())
    await click('Night Drive [4K60] - [Studio].webm')
    await app.evaluate(() => {
      globalThis.probe.allow = false
    })
    await click('Start device')
    await win.getByText('Start cancelled.', { exact: true }).waitFor()
    assert.equal(
      await app.evaluate(() => globalThis.probe.calls.filter((x) => x === 'stop').length),
      stops,
    )
    await app.evaluate(() => {
      globalThis.probe.allow = true
    })
    await click('Start device')
    await win.getByRole('button', { name: 'Pause', exact: true }).waitFor()
    assert.equal(
      await app.evaluate(() => globalThis.probe.calls.filter((x) => x === 'stop').length),
      stops + 1,
    )
    await click('Enter fullscreen')
    await win.getByRole('button', { name: 'Exit fullscreen' }).waitFor()
    await win.waitForTimeout(200)
    const sharedBar = win.getByLabel('Video position', { exact: true })
    await sharedBar.evaluate((el) => el.scrollIntoView({ block: 'center' }))
    const s = await sharedBar.boundingBox()
    await win.mouse.move(s.x + 40, s.y + 10)
    await win.mouse.down()
    await win.mouse.move(s.x + s.width * 0.4, s.y + 10, { steps: 7 })
    await win.mouse.up()
    await win.waitForTimeout(350)
    const probe = await app.evaluate(() => globalThis.probe)
    assert.deepEqual(probe.upload[2], { at: 1040, pos: 100 })
    assert.ok(Math.abs(probe.lastTime - 1200) < 70, JSON.stringify(probe))
    assert.equal(probe.calls.filter((x) => x === 'start').length, 3)
    await sharedBar.focus()
    const video = win.locator('.media-center video')
    await escapeFullscreen(video)
    await escapeWindowed(video)
    assert.deepEqual(
      await app.evaluate(() => globalThis.probe.calls.filter((x) => ['stop', 'start'].includes(x))),
      probe.calls.filter((x) => ['stop', 'start'].includes(x)),
    )
    await win.locator('header .stop').click()
    await win.getByRole('button', { name: 'Start device', exact: true }).waitFor()
    assert.ok(await win.evaluate(() => document.querySelector('video').paused))
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()),
      false,
    )
    console.log('PASS: seek, sound, Escape in both player views and explicit media stop')
  }
  await click('Dashboard')
  await click('Start device')
  await click('Manual Drive')
  const before = await app.evaluate(() => globalThis.probe.calls.filter((x) => x === 'stop').length)
  await click('Start device')
  await win.getByRole('button', { name: 'End run' }).waitFor()
  const after = await app.evaluate(() => globalThis.probe.calls)
  assert.equal(after.filter((x) => x === 'stop').length, before + 1)
  assert.ok(after.lastIndexOf('stop') < after.lastIndexOf('oscillate'))
  if (fs.existsSync(clip)) {
    await click('Media center')
    await click('Start device')
    await win.getByRole('button', { name: 'Pause', exact: true }).waitFor()
    const transfer = await app.evaluate(() => globalThis.probe.calls)
    assert.ok(transfer.lastIndexOf('stop') > transfer.lastIndexOf('oscillate'))
    assert.ok(transfer.lastIndexOf('start') > transfer.lastIndexOf('stop'))
    await click('Dashboard')
    await win.locator('.hero h2').filter({ hasText: 'Night Drive' }).waitFor()
    await click('Pause')
    await click('Media center')
    await win.getByRole('switch', { name: 'Custom media limits' }).click()
  } else await click('End run')
  await click('Settings')
  await click('Disconnect')
  await click('Connect with saved token')
  await win.getByRole('button', { name: 'Disconnect' }).waitFor()
  await click('Forget token')
  await click('Remove saved token')
  await click('Disconnect')
  await click('VacuPump')
  await app.evaluate(({ dialog }) => {
    const state = { operationalMode: 'IDLE', currentVacuumKpa: 0, targetVacuumKpa: 0 }
    const info = {
      deviceType: 'vacupump',
      firmwareVersion: 'mock',
      capabilities: [{ key: 'sync_script', value: '1' }],
    }
    globalThis.pumpProbe = { state, calls: [], allowed: true }
    dialog.showMessageBox = async (_, details) => {
      globalThis.pumpProbe.confirm = details.detail
      return { response: globalThis.pumpProbe.allowed ? 1 : 0 }
    }
    globalThis.fetch = async (url, opts) => {
      const route = new URL(url).pathname.split('/').pop()
      if (opts.headers['x-device-token'] !== 'fake-pump') throw Error('Expected mock credential')
      const endpoint = new URL(url).pathname.split('/vacupump/')[1]
      if (opts.method === 'PUT') globalThis.pumpProbe.calls.push(endpoint)
      if (endpoint.startsWith('manual/')) {
        if (route === 'target') {
          state.targetVacuumKpa = JSON.parse(opts.body).targetVacuumKpa
          if (state.operationalMode === 'MANUAL') state.currentVacuumKpa = state.targetVacuumKpa
        }
        if (route === 'start')
          Object.assign(state, {
            operationalMode: 'MANUAL',
            currentVacuumKpa: state.targetVacuumKpa,
          })
        if (route === 'stop') state.operationalMode = 'IDLE'
        return Response.json(state)
      }
      if (route === 'connected')
        return Response.json({ ...info, connected: true, cluster: 'us-east-1.autoblowapi.com' })
      if (route === 'info') return Response.json(info)
      if (route === 'upload-exercises') {
        globalThis.pumpProbe.exercises = JSON.parse(opts.body).exercises
        Object.assign(state, { syncScriptToken: 'simulated', operationalMode: 'SYNC_PAUSED' })
      }
      if (route === 'start')
        Object.assign(state, {
          operationalMode: 'SYNC_PLAYING',
          targetVacuumKpa: -16.931945,
          currentVacuumKpa: -3.386389,
        })
      if (route === 'stop')
        Object.assign(state, {
          operationalMode: 'SYNC_PAUSED',
          targetVacuumKpa: 0,
          currentVacuumKpa: 0,
        })
      return Response.json(state)
    }
  })
  await win.getByLabel('Device token').fill('fake-pump')
  await click('Connect')
  await win.getByRole('button', { name: 'Disconnect' }).waitFor()
  await click('Manual Drive')
  await target.fill('3')
  await app.evaluate(() => {
    globalThis.pumpProbe.allowed = false
  })
  await click('Start hold')
  await win.getByText('Start cancelled.', { exact: true }).waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.pumpProbe.calls), [])
  await app.evaluate(() => {
    globalThis.pumpProbe.allowed = true
  })
  await click('Start hold')
  await win.getByRole('button', { name: 'Release & stop' }).waitFor()
  assert.ok(await cap.isDisabled())
  assert.ok(await app.evaluate(() => globalThis.pumpProbe.confirm.includes('Timer off')))
  await target.fill('3.5')
  await win.locator('.pump-target strong').getByText('3.50 inHg').waitFor()
  await snap('manual-pump-small')
  await click('Media center')
  await click('Dashboard')
  await win.locator('.hero .stats').filter({ hasText: '3.5 inHg target' }).waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.pumpProbe.calls), [
    'manual/target',
    'manual/start',
    'manual/target',
  ])
  await click('Release & stop')
  await win.locator('.pump-measured strong').getByText('0.00 inHg').waitFor()
  assert.deepEqual(await app.evaluate(() => globalThis.pumpProbe.calls.slice(-2)), [
    'manual/target',
    'manual/stop',
  ])
  await click('Manual Drive')
  await target.fill('2')
  await click('Start hold')
  await win.getByRole('button', { name: 'Release & stop' }).waitFor()
  await win.keyboard.press('Escape')
  await win.locator('.pump-measured strong').getByText('0.00 inHg').waitFor()
  assert.equal(await target.inputValue(), '0')
  await target.fill('1')
  await click('Start hold')
  await win.getByRole('button', { name: 'Release & stop' }).waitFor()
  await click('Session studio')
  await hold.fill('5')
  await app.evaluate(({ BrowserWindow }) => {
    const web = BrowserWindow.getAllWindows()[0].webContents
    const send = web.send.bind(web)
    web.send = (channel, ...args) => {
      if (channel === 'notice' && args[0] === 'handoff') {
        web.send = send
        setTimeout(() => send(channel, ...args), 125)
      } else send(channel, ...args)
    }
  })
  await click('Start device')
  await win.waitForTimeout(300)
  await win.getByRole('button', { name: 'Pause', exact: true }).waitFor()
  const probe = await app.evaluate(() => globalThis.pumpProbe)
  assert.equal(probe.exercises[1].vacuumKpa, -16.931945)
  assert.ok(
    probe.calls.lastIndexOf('manual/stop') < probe.calls.indexOf('sync-script/upload-exercises'),
  )
  assert.equal(probe.calls.filter((route) => route === 'manual/stop').length, 3)
  console.log('PASS: native pump hold, live edits, zero, Escape, navigation and mode handoff')
  assert.ok(probe.confirm.includes('Highest hold target 5.0 inHg (green dial zone)'))
  assert.ok(probe.confirm.includes('Vacuum limit 5.0 inHg'))
  assert.equal(await win.locator('.pump-measured strong').innerText(), '1.00 inHg')
  assert.equal(await win.locator('.pump-target strong').innerText(), '5.00 inHg')
  await app.evaluate(() => {
    globalThis.pumpProbe.state.currentVacuumKpa = -6.772778
  })
  await win.locator('.pump-measured strong').getByText('2.00 inHg').waitFor({ timeout: 2600 })
  await snap('pump-monitor')
  await click('Settings')
  assert.ok(await cap.isDisabled())
  await win.keyboard.press('Escape')
  await win.locator('.pump-measured strong').getByText('0.00 inHg').waitFor()
  await click('Disconnect')
  await click('Autoblow AI Ultra')
  await click('Dashboard')
  await testGlide()
  console.log('PASS: pump dial, limit, hold, upload, target vs measured, refresh and stop')
  console.log(
    'PASS: isolated mock transport, native confirmation, encrypted reconnect, stop, forget',
  )
  assert.ok(
    await win.evaluate(
      () =>
        document.querySelector('main').scrollWidth <=
        document.querySelector('main').clientWidth + 2,
    ),
  )
  await app.close()
  app = undefined
  await launch()
  if (fs.existsSync(clip))
    assert.equal(
      await win.evaluate(async () => (await window.pulse.load()).data.mediaOptions.custom),
      true,
    )
  await click('Library')
  await click('Saved')
  await win.locator('.cover strong').filter({ hasText: 'Local check' }).first().waitFor()
  await click('Settings')
  await click('VacuPump')
  assert.equal(await win.getByRole('slider', { name: 'Vacuum limit' }).inputValue(), '5')
  const original = await win.evaluate(async () => (await window.pulse.load()).data)
  assert.equal(original.limits.vacuum, 16.931945)
  await win.evaluate(async (data) => {
    data.limits.vacuum = 5
    await window.pulse.save(data)
  }, original)
  await win.reload()
  await win.locator('.hero h2').waitFor()
  await click('Settings')
  await click('VacuPump')
  const legacy = win.getByRole('slider', { name: 'Vacuum limit' })
  assert.equal(await legacy.inputValue(), '1.48')
  assert.equal(await win.evaluate(async () => (await window.pulse.load()).data.limits.vacuum), 5)
  await legacy.press('ArrowRight')
  assert.equal(await legacy.inputValue(), '1.5')
  assert.deepEqual(errors, [])
  console.log(
    'PASS: simulation, controls, studio, export, library, generator, MCP configuration, three device modes, import, media, sizing, persistence',
  )
}
run()
  .catch(async (e) => {
    console.error(e)
    if (win && !win.isClosed()) await snap('failed').catch(() => {})
    process.exitCode = 1
  })
  .finally(async () => {
    if (app) await app.close()
  })
