import {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  dialog,
  safeStorage,
  powerMonitor,
  session,
} from 'electron'
import { join } from 'node:path'
import { readdir, readFile, lstat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { companion } from './companions.ts'
import { checkLength, compilePlayback } from '../src/sync.ts'
import { Controller } from './controller.ts'
import { peakVacuum, vacuumLabel, inches, zone, pumpSyncIssue } from '../src/pressure.ts'
import {
  models,
  check,
  duration,
  clock,
  validate,
  uid,
  type Device,
  type Limits,
  type Drive,
  validateDrive,
  type Model,
  type Plan,
  type Saved,
} from '../src/engine.ts'
let win: BrowserWindow, db: DatabaseSync, controller: Controller | undefined
let linking = false,
  closing = false,
  approvedClose = false,
  confirming = false,
  epoch = 0,
  lastBeat = 0
const key = 'CommandOrControl+Shift+Space'
// IPC replies and independent notifications may arrive in different orders.
let sequence = 0
const snapshot = (device: Device): Device => ({ ...device, sequence: ++sequence })
const notice = (type: string, device: Device, message?: string) => {
  if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
    win.webContents.send('notice', type, snapshot(device), message)
}
const get = (k: string) => (db.prepare('SELECT value FROM store WHERE key=?').get(k) as any)?.value
const put = (k: string, v: string) =>
  db.prepare('INSERT OR REPLACE INTO store VALUES(?,?)').run(k, v)
function handle(channel: string, fn: (...args: any[]) => unknown) {
  ipcMain.handle(channel, async (event, ...args) => {
    if (event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame)
      throw Error('Access denied.')
    return fn(...args)
  })
}
function halt(msg: string) {
  epoch++
  return controller?.stop(msg) ?? Promise.resolve()
}
// Do not interrupt an active run when the user browses, validation fails or
// a confirmation is declined. A new run waits for a verified idle device.
async function takeOver(c: Controller, ticket: number) {
  if (c.active) await c.stop('Previous playback stopped.', true)
  else notice('handoff', c.device)
  check(
    ticket === epoch &&
      c === controller &&
      !closing &&
      !c.uncertain &&
      Date.now() - lastBeat < 5000,
    'Switch cancelled.',
  )
}
function stopNow() {
  void halt('Stopped with shortcut.').catch(() => {})
}
function disconnect() {
  controller?.close()
  controller = undefined
  globalShortcut.unregister(key)
}
async function shutdown() {
  if (approvedClose || closing) return
  closing = true
  try {
    await halt('Exiting.')
  } catch {
    const r = await dialog.showMessageBox(win, {
      type: 'warning',
      title: 'Check your device',
      message: 'Stop unconfirmed. Use the physical power or emergency release control now.',
      buttons: ['Keep open', 'I checked the device • Exit'],
      defaultId: 0,
      cancelId: 0,
    })
    if (r.response !== 1) {
      closing = false
      return
    }
  }
  approvedClose = true
  disconnect()
  win.destroy()
}
async function init() {
  app.setAppUserModelId('PulseDeck.Desktop')
  db = new DatabaseSync(join(app.getPath('userData'), 'pulse.sqlite'))
  db.exec(
    'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY,value TEXT NOT NULL);',
  )
  session.defaultSession.setPermissionRequestHandler((_, __, cb) => cb(false))
  win = new BrowserWindow({
    width: 1380,
    height: 940,
    minWidth: 940,
    minHeight: 690,
    backgroundColor: '#0b0b10',
    icon: join(__dirname, 'icon.png'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      sandbox: true,
      nodeIntegration: false,
      contextIsolation: true,
      preload: join(__dirname, 'preload.cjs'),
      backgroundThrottling: false,
      devTools: !app.isPackaged,
    },
  })
  win.removeMenu()
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  win.webContents.on('will-navigate', (event) => event.preventDefault())
  win.webContents.on('before-input-event', (_, input) => {
    if (input.key === 'Escape' && input.type === 'keyDown' && controller) stopNow()
  })
  win.webContents.on('render-process-gone', () => void shutdown())
  win.on('unresponsive', stopNow)
  powerMonitor.on('suspend', stopNow)
  powerMonitor.on('lock-screen', stopNow)
  win.on('close', (event) => {
    if (!approvedClose) {
      event.preventDefault()
      void shutdown()
    }
  })
  win.once('ready-to-show', () => win.show())
  ipcMain.on('heartbeat', (e) => {
    if (e.sender === win.webContents) lastBeat = Date.now()
  })
  setInterval(() => {
    if (controller?.active && Date.now() - lastBeat > 5000)
      void halt('App heartbeat lost.').catch(() => {})
  }, 1200).unref()
  handle('drafts', async () => {
    const folder = join(app.getPath('appData'), 'PulseDeck', 'Drafts')
    const dir = await readdir(folder, { withFileTypes: true }).catch(() => [])
    const files = await Promise.all(
      dir
        .filter((f) => f.isFile() && /^[0-9a-f-]{36}\.pulse\.json$/.test(f.name))
        .slice(0, 500)
        .map(async (f) => {
          try {
            const file = join(folder, f.name)
            const st = await lstat(file)
            if (!st.isFile() || st.size > 64000) return
            const data = JSON.parse(await readFile(file, 'utf8'))
            const plan: Plan = {
              id: uid(),
              title: data.title,
              theme:
                Number.isInteger(data.theme) && data.theme >= 0 && data.theme < 6 ? data.theme : 0,
              phases: data.phases,
            }
            validate(plan)
            return { plan, time: st.mtimeMs }
          } catch {
            return
          }
        }),
    )
    const plans = files
      .filter((f) => !!f)
      .sort((a, b) => b.time - a.time)
      .slice(0, 30)
      .map((f) => f.plan)
    const config = JSON.stringify(
      { mcpServers: { pulsedeck: { command: 'node', args: [join(__dirname, 'planner.cjs')] } } },
      null,
      2,
    )
    return { plans, config }
  })
  handle('load', () => ({
    data: JSON.parse(get('app') || 'null'),
    remembered: Object.keys(models).filter((m) => get('key-' + m)),
  }))
  handle('save', (data: Saved) => {
    const copy: Saved = {
      plans: data.plans,
      favorites: data.favorites,
      history: data.privateMode ? [] : data.history.slice(0, 100),
      limits: data.limits,
      mediaOptions: data.mediaOptions,
      privateMode: data.privateMode,
      reduce: data.reduce,
    }
    const s = JSON.stringify(copy)
    check(s.length < 50000000, 'Library full. Export and remove some sessions.')
    put('app', s)
  })
  handle('forget', (model: Model) => {
    check(Object.hasOwn(models, model), 'Invalid model.')
    db.prepare('DELETE FROM store WHERE key=?').run('key-' + model)
  })
  handle('link', async (model: Model, token: string, remember: boolean) => {
    check(
      Object.hasOwn(models, model) && !controller && !linking,
      'Disconnect your device before linking.',
    )
    linking = true
    try {
      if (!token && get('key-' + model))
        token = safeStorage.decryptString(Buffer.from(get('key-' + model), 'base64'))
      const c = new Controller(model, token, (...args) => {
        if (controller === c) notice(...args)
      })
      const device = await c.connect()
      if (remember) {
        check(safeStorage.isEncryptionAvailable(), 'Encrypted token storage unavailable.')
        put('key-' + model, safeStorage.encryptString(token).toString('base64'))
      }
      device.hotkey = globalShortcut.register(key, stopNow)
      controller = c
      c.watch()
      return snapshot(device)
    } finally {
      linking = false
    }
  })
  handle('unlink', async () => {
    await halt('Disconnected.')
    disconnect()
  })
  handle('fullscreen', (enabled: boolean) => {
    check(typeof enabled === 'boolean', 'Invalid fullscreen setting.')
    win.setFullScreen(enabled)
    return win.isFullScreen()
  })
  handle('stop', async () => {
    await halt('Stopped.')
    return controller ? snapshot(controller.device) : undefined
  })
  handle('drive', async (drive: Drive, limits?: Limits) => {
    const c = controller
    if (!c || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Device unavailable.')
    if (!limits) return snapshot(await c.drive(drive))
    validateDrive(drive, limits, c.model)
    const ticket = ++epoch
    confirming = true
    try {
      const pump = 'targetInHg' in drive
      const setting = pump
        ? drive.targetInHg.toFixed(1) + ' inHg (' + zone(drive.targetInHg) + ' dial zone)'
        : drive.speed +
          '%' +
          (c.model === 'ultra' ? ' · ' + drive.low + '–' + drive.high + '% travel' : '')
      const r = await dialog.showMessageBox(win, {
        type: 'warning',
        title: 'Confirm Manual Drive',
        message: 'Start ' + models[c.model] + ' at ' + setting + '?',
        detail:
          (c.active ? 'This will stop current playback.\n\n' : '') +
          (drive.seconds
            ? 'The computer will request a stop after ' + drive.seconds + ' seconds. '
            : pump
              ? 'Timer off. Vacuum is held until released. '
              : 'Timer off. The motor will run until stopped. ') +
          (pump
            ? 'Your vacuum limit is ' +
              vacuumLabel(limits.vacuum) +
              '. Target changes apply during this hold. Stop requests release, which may fail if the connection drops. Keep the emergency release button and hose lever within reach. Test without body contact first.'
            : 'Slider changes apply automatically during this run. A network or app failure can leave the motor running. Keep the physical power control in reach and test without body contact first.'),
        buttons: ['Cancel', 'Start device'],
        defaultId: 0,
        cancelId: 0,
      })
      check(
        r.response === 1 && ticket === epoch && controller === c && Date.now() - lastBeat < 5000,
        'Start cancelled.',
      )
      await takeOver(c, ticket)
      return snapshot(await c.drive(drive, limits))
    } finally {
      confirming = false
    }
  })
  handle('companion', companion)
  handle('seek', async (at: number) => {
    const c = controller
    if (!c || closing || confirming || Date.now() - lastBeat > 5000)
      throw Error('Device unavailable.')
    return snapshot(await c.seek(at))
  })
  handle(
    'start',
    async (plan: Plan, limits: Limits, at: number, videoMs?: number, original = false) => {
      const end = videoMs === undefined ? duration(plan) : checkLength(duration(plan), videoMs)
      check(at >= 0 && at < end, 'Seek inside the paired timeline.')
      const c = controller
      check(c && !confirming && !closing, 'Device unavailable.')
      if (!c) return
      check(c.model !== 'pump' || c.device.pumpSync, pumpSyncIssue)
      compilePlayback(plan, limits, c.model, videoMs, original)
      const ticket = ++epoch
      confirming = true
      try {
        const pump = c.model === 'pump'
        const details = pump
          ? 'Highest hold target ' +
            vacuumLabel(peakVacuum(plan)) +
            ' (' +
            zone(inches(peakVacuum(plan))) +
            ' dial zone)' +
            ' · Vacuum limit ' +
            vacuumLabel(limits.vacuum) +
            '. Keep both physical release methods accessible.'
          : original && videoMs !== undefined && plan.points
            ? 'Original motion. Dashboard limits do not apply. The script may use the full device speed and travel. Keep the physical power control accessible.'
            : 'Speed ceiling ' +
              limits.speed +
              '% of script rate. Keep the physical power control accessible.'
        const r = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Confirm live playback',
          message: 'Start your ' + models[c.model] + ' for ' + clock(end - at) + '?',
          detail:
            (c.active ? 'Starting this will end current playback.\n\n' : '') +
            (videoMs === undefined
              ? ''
              : 'Video sync · ' +
                clock(videoMs) +
                ' video / ' +
                clock(duration(plan)) +
                ' script. Seeking can change remaining time.\n\n') +
            details +
            '\n\nThis sends the motion plan to Autoblow. Scripts are retained for 9 days. The device may continue on network loss. Verify the physical stop without body contact first.\n\nOnly continue with sole control of the device.',
          buttons: ['Cancel', 'Start device'],
          defaultId: 0,
          cancelId: 0,
        })
        check(r.response === 1 && ticket === epoch && controller === c, 'Start cancelled.')
        check(Date.now() - lastBeat < 5000, 'App not responding. Try again.')
        await takeOver(c, ticket)
        return snapshot(await c.start(plan, limits, at, videoMs, original))
      } finally {
        confirming = false
      }
    },
  )
  await win.loadFile(join(__dirname, 'index.html'))
}
if (!app.requestSingleInstanceLock()) app.quit()
else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore()
      win.focus()
    }
  })
  app.whenReady().then(init)
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => {
    globalShortcut.unregisterAll()
    db?.close()
  })
}
