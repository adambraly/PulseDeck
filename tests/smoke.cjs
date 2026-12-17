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
      '--no-first-run',
    ],
    timeout: 18000,
  })
  win = await app.firstWindow({ timeout: 15000 })
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].hide())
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
  await win.screenshot({ path: path.join(out, name + '.png') })
}
const size = (width, height) =>
  app.evaluate(
    ({ BrowserWindow }, [x, y]) => BrowserWindow.getAllWindows()[0].setContentSize(x, y),
    [width, height],
  )
async function run() {
  await launch()
  await size(1360, 910)
  await snap('dashboard')
  console.log('Initial render', await win.title())
  if (process.argv.includes('--quick')) return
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
  assert.equal(Number(await hold.inputValue()), 0.3)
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
  await win.locator('.hero h2').filter({ hasText: 'Afterglow' }).waitFor()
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
  }
  await click('Dashboard')
  await size(960, 690)
  await snap('small')
  await click('Settings')
  // Only this isolated process uses a fake device. Replace transport before entering any token.
  await app.evaluate(({ dialog }) => {
    const state = { operationalMode: 'ONLINE_CONNECTED', motorTemperature: 30 }
    const info = {
      deviceType: 'autoblow-ultra',
      firmwareVersion: '1.11',
      firmwareStatus: 'UP_TO_DATE',
    }
    globalThis.probe = { calls: [], allow: false }
    dialog.showMessageBox = async () => ({ response: globalThis.probe.allow ? 1 : 0 })
    globalThis.fetch = async (url, options) => {
      const endpoint = new URL(url).pathname.split('/').pop()
      globalThis.probe.calls.push(endpoint)
      if (endpoint === 'stream')
        return new Response(
          new ReadableStream({
            start(controller) {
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
        Object.assign(state, {
          operationalMode: 'OSCILLATOR_PLAYING',
          oscillatorLowPoint: minY,
          oscillatorHighPoint: maxY,
          oscillatorTargetSpeed: speed,
        })
      }
      if (endpoint === 'stop') state.operationalMode = 'SYNC_SCRIPT_PAUSED'
      return Response.json(state)
    }
  })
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
    await win.keyboard.press('Escape')
    await win.getByRole('button', { name: 'Enter fullscreen' }).waitFor()
    await win.getByRole('button', { name: 'Start device', exact: true }).waitFor()
    assert.ok(await win.evaluate(() => document.querySelector('video').paused))
    assert.equal(
      await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen()),
      false,
    )
    console.log('PASS: one seek timeline, preserved timing, sound, fullscreen and Escape stop')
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
  await click('Connect')
  await win.getByRole('button', { name: 'Disconnect' }).waitFor()
  await click('Forget token')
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
