import {
  app,
  BrowserWindow,
  ipcMain,
  globalShortcut,
  dialog,
  safeStorage,
  powerMonitor,
  session,
  shell,
} from 'electron'
import { dirname, join } from 'node:path'
import { readdir, readFile, lstat } from 'node:fs/promises'
import { DatabaseSync } from 'node:sqlite'
import { companion } from './companions.ts'
import { checkLength, compilePlayback } from '../src/sync.ts'
import { pulseLabel, type Stroke, type Automation } from '../src/glide.ts'
import { hasValves } from '../src/profiles.ts'
import { strokeName, ruleLabel } from '../src/glide.ts'
import {
  StrokeBalance,
  programKey,
  programLabel,
  type ValveProgram,
  type ValveLimits,
} from '../src/strokeBalance.ts'
import { valves } from '../src/glide.ts'
import { pilotLibrary } from '../src/autopilot.ts'
import { Controller } from './controller.ts'
import { compilePair, type PairProject } from '../src/pairProject.ts'
import { PairController } from './pair.ts'
import { PairLogs } from './timingLog.ts'
import { PairedNetwork } from './networkCheck.ts'
import {
  offline,
  pairCommands,
  savedRating,
  pairLimits,
  pairModels,
  type PairValues,
  type PairTokens,
  type PairModel,
} from '../src/paired.ts'
import { boundsFor, LiveConfirmations, limitText } from './confirmations.ts'
import type { PulseSetting } from '../src/glide.ts'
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
let pair: PairController | undefined
let ledger: StrokeBalance
let timing: PairLogs
let studioApproval: string | undefined
let pairApproval: PairValues | undefined
const confirmations = new LiveConfirmations()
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
  if (type === 'warning' || device.mode === 'UNREACHABLE' || device.mode.startsWith('ERROR'))
    confirmations.reset()
  if (type === 'stopped' || type === 'handoff') confirmations.endRun()
  if (type === 'button-pausing') ++epoch
  if (type === 'button-resume' && (closing || confirming || Date.now() - lastBeat > 5000)) return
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
function halt(msg: string, pause = false) {
  epoch++
  if (pair) return pair.stop(msg)
  return controller?.stop(msg, false, pause) ?? Promise.resolve()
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
function createController(model: Model, token: string) {
  const c = new Controller(model, token, (...args) => {
    if (pair?.owns(c)) pair.changed()
    else if (controller === c) notice(...args)
  })
  if (model === 'glide') c.balance = ledger
  return c
}
function disconnect() {
  pair?.close()
  pair = undefined
  studioApproval = undefined
  pairApproval = undefined
  confirmations.reset()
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
  // Flush after hardware has stopped. An unavailable drive must not block exit.
  await Promise.race([timing.flush(), new Promise((resolve) => setTimeout(resolve, 1500))])
  win.destroy()
}
async function init() {
  app.setAppUserModelId('PulseDeck.Desktop')
  const helperDir = app.isPackaged
    ? dirname(app.getPath('exe'))
    : join(app.getAppPath(), 'release', 'PulseDeck')
  const network = new PairedNetwork(
    app.getPath('userData'),
    join(helperDir, 'PulseDeck Network Check.exe'),
  )
  network.notify = () => pair?.diagnosticsChanged()
  timing = new PairLogs(app.getPath('userData'), app.getVersion(), network)
  await timing.load()
  timing.reportFailure = () => pair?.changed()
  db = new DatabaseSync(join(app.getPath('userData'), 'pulse.sqlite'))
  db.exec(
    'PRAGMA secure_delete=ON; CREATE TABLE IF NOT EXISTS store (key TEXT PRIMARY KEY,value TEXT NOT NULL);',
  )
  ledger = new StrokeBalance(JSON.parse(get('stroke-balance') || 'null'), (state) => {
    put('stroke-balance', JSON.stringify(state))
    if (win && !win.isDestroyed() && !win.webContents.isDestroyed())
      win.webContents.send('balance-notice', state)
  })
  handle('valve-balance', (limits?: ValveLimits, reset = false) => {
    if (limits) {
      const glide = pair?.glide ?? (controller?.model === 'glide' ? controller : undefined)
      check(
        !linking &&
          !closing &&
          !confirming &&
          (!pair || pair.idle) &&
          (!reset || !!glide) &&
          (!glide ||
            (!glide.active &&
              !glide.loading &&
              !glide.uncertain &&
              !offline(glide.device) &&
              valves(glide.device) === 'closed')),
        'Stop playback and verify both valves before changing limits.',
      )
      ledger.configure(limits, reset === true)
      confirmations.reset()
      pairApproval = undefined
      studioApproval = undefined
    }
    return ledger.state
  })
  handle('pilot-valves', (program: ValveProgram) => {
    if (closing || linking || confirming || Date.now() - lastBeat > 5000 || (!pair && !controller))
      throw Error('Valve controls unavailable.')
    if (pair) pair.updatePilotValves(program)
    else controller!.updatePilotValves(program)
  })
  handle('pilot-pulse', async (side: Stroke, manual = false) => {
    if (closing || linking || confirming || Date.now() - lastBeat > 5000) return false
    return pair
      ? pair.pilotPulse(side, manual === true)
      : (controller?.pilotPulse(side, manual === true) ?? false)
  })
  confirmations.everyStart = JSON.parse(get('app') || 'null')?.confirmEveryStart === true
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
  // Electron sees keys before the player does. Keep the native stop shortcut
  // in sync with the one shown in the header, including during background video.
  let mediaShortcuts = false
  ipcMain.on('media-shortcuts', (e, enabled) => {
    if (e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame)
      mediaShortcuts = enabled === true
  })
  win.webContents.on('before-input-event', (_, input) => {
    if (
      input.key === 'Escape' &&
      input.type === 'keyDown' &&
      !input.isAutoRepeat &&
      !mediaShortcuts &&
      !win.isFullScreen() &&
      (controller || pair)
    )
      stopNow()
  })
  win.webContents.on('render-process-gone', () => void shutdown())
  win.on('unresponsive', stopNow)
  win.on('blur', () => {
    controller?.releaseManualHold()
    pair?.glide.releaseManualHold()
  })
  ipcMain.on('stroke-held', (e) => {
    if (e.sender === win.webContents && e.senderFrame === win.webContents.mainFrame) {
      controller?.strokeHeld()
      pair?.glide.strokeHeld()
    }
  })
  const lock = () => {
    studioApproval = undefined
    pairApproval = undefined
    confirmations.reset()
    stopNow()
  }
  powerMonitor.on('suspend', lock)
  powerMonitor.on('lock-screen', lock)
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
    if ((controller?.active || pair?.active) && Date.now() - lastBeat > 5000)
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
      autopilot: pilotLibrary(data.autopilot),
      glidePilot: pilotLibrary(data.glidePilot),
      pairedPilot: pilotLibrary(data.pairedPilot),
      pairedProjects: data.pairedProjects,
      pairRatings: data.pairRatings?.map(savedRating),
      favorites: data.favorites,
      history: data.privateMode ? [] : data.history.slice(0, 100),
      limits: data.limits,
      mediaOptions: data.mediaOptions,
      glideMedia: data.glideMedia,
      glideLimits: data.glideLimits,
      pumpLimits: data.pumpLimits,
      uploadNoticeShown: data.uploadNoticeShown === true,
      confirmEveryStart: data.confirmEveryStart === true,
      privateMode: data.privateMode,
      reduce: data.reduce,
    }
    const s = JSON.stringify(copy)
    check(s.length < 50000000, 'Library full. Export and remove some sessions.')
    put('app', s)
    if (confirmations.everyStart !== copy.confirmEveryStart) {
      pairApproval = undefined
      studioApproval = undefined
    }
    confirmations.everyStart = copy.confirmEveryStart === true
  })
  handle('forget', (model: Model) => {
    check(Object.hasOwn(models, model), 'Invalid model.')
    db.prepare('DELETE FROM store WHERE key=?').run('key-' + model)
  })
  handle('pair-log-setting', async (enabled?: boolean) => {
    if (enabled === undefined) return timing.enabled
    check(
      typeof enabled === 'boolean' && !linking && !closing && !confirming && (!pair || pair.idle),
      'Finish the paired run before changing logging.',
    )
    try {
      await timing.configure(enabled)
      pair?.changed()
      return timing.enabled
    } catch {
      throw Error('Unable to change paired timing logs. Check folder permissions.')
    }
  })
  handle('pair-network-setting', async (enabled?: boolean) => {
    if (enabled === undefined) return timing.enabled && network.enabled
    check(
      typeof enabled === 'boolean' && !linking && !closing && !confirming && (!pair || pair.idle),
      'Finish the paired run before changing network checks.',
    )
    check(!enabled || timing.enabled, 'Turn on paired timing logs first.')
    try {
      await network.configure(enabled)
      pair?.diagnosticsChanged()
      return network.enabled
    } catch {
      throw Error(
        'Unable to change network checks. Check the Network Check installation and folder permissions.',
      )
    }
  })
  handle('pair-network-open', async () => {
    try {
      if (await shell.openPath(await network.directory())) throw Error()
    } catch {
      throw Error('Could not open the local network reports folder.')
    }
  })
  handle('pair-log-open', async () => {
    try {
      const error = await shell.openPath(await timing.directory())
      if (error) throw Error()
    } catch {
      throw Error('Could not open the local timing folder.')
    }
  })
  handle('pair-link', async (tokens: PairTokens, remember = false) => {
    check(
      !pair &&
        !linking &&
        !confirming &&
        !closing &&
        !controller?.active &&
        !controller?.loading &&
        !controller?.uncertain &&
        controller?.model !== 'pump',
      'Stop playback or disconnect VacuPump before pairing.',
    )
    linking = true
    const initial = controller
    const ticket = ++epoch
    const created: Controller[] = []
    try {
      const members = {} as Record<PairModel, Controller>
      for (const model of pairModels) {
        if (initial?.model === model) {
          members[model] = initial
          continue
        }
        let token = tokens[model]
        if (!token && get('key-' + model))
          token = safeStorage.decryptString(Buffer.from(get('key-' + model), 'base64'))
        check(
          typeof token === 'string' && !!token.trim(),
          'Enter a token for ' + models[model] + '.',
        )
        const member = createController(model, token)
        members[model] = member
        created.push(member)
      }
      await Promise.all(
        pairModels.map(async (m) => {
          try {
            if (members[m] !== initial) await members[m].connect()
            await members[m].pairPreflight()
          } catch (e) {
            throw Error(models[m] + ' · ' + (e as Error).message)
          }
        }),
      )
      check(ticket === epoch && controller === initial && !closing, 'Pair connection cancelled.')
      // Save only newly entered credentials after both identities and states pass.
      if (remember === true) {
        const save = pairModels.filter(
          (m) => initial?.model !== m && tokens[m]?.trim() && !get('key-' + m),
        )
        if (save.length) {
          check(safeStorage.isEncryptionAvailable(), 'Encrypted token storage unavailable.')
          db.exec('BEGIN')
          try {
            for (const m of save)
              put('key-' + m, safeStorage.encryptString(tokens[m].trim()).toString('base64'))
            db.exec('COMMIT')
          } catch (error) {
            db.exec('ROLLBACK')
            throw error
          }
        }
      }
      const joined = new PairController(
        members.ultra,
        members.glide,
        (state) => {
          if (pair !== joined) return
          if (
            state.phase === 'fault' ||
            offline(state.ultra) ||
            offline(state.glide) ||
            !state.ultra.events ||
            !state.glide.events
          ) {
            pairApproval = undefined
            studioApproval = undefined
            confirmations.reset()
          }
          if (!win.isDestroyed() && !win.webContents.isDestroyed())
            win.webContents.send('pair-notice', state)
        },
        () => {
          ++epoch
        },
        timing,
      )
      const hotkey = initial?.device.hotkey ?? globalShortcut.register(key, stopNow)
      for (const m of pairModels) members[m].device.hotkey = hotkey
      controller = undefined
      confirmations.reset()
      pairApproval = undefined
      pair = joined
      for (const member of created) member.watch()
      return joined.snapshot()
    } catch (e) {
      for (const member of created) member.close()
      throw e
    } finally {
      linking = false
    }
  })
  handle('pair-unlink', async () => {
    const current = pair
    if (!current || linking || confirming || closing) throw Error('Pair is busy.')
    linking = true
    try {
      await halt('Disconnected both devices.')
      check(current === pair && current.idle, 'Verify both stops before disconnecting.')
      disconnect()
    } finally {
      linking = false
    }
  })
  handle('pair-studio', async (project: PairProject, at: number, resume: boolean) => {
    const current = pair
    if (!current || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Pair unavailable.')
    check(
      typeof resume === 'boolean' && (resume ? current.paused : current.idle),
      'Stop both before switching sessions.',
    )
    const readLimits = () => {
      const data = JSON.parse(get('app') || 'null') as Saved | null
      if (!data) throw Error('Check saved device limits.')
      return pairLimits(data)
    }
    const limits = readLimits()
    const program = compilePair(project, limits)
    check(
      Number.isSafeInteger(at) && at >= 0 && at < program.end,
      'Choose a time within the paired session.',
    )
    const ticket = ++epoch
    const valid = () =>
      current === pair &&
      ticket === epoch &&
      !closing &&
      Date.now() - lastBeat < 5000 &&
      JSON.stringify(limits) === JSON.stringify(readLimits())
    confirming = true
    try {
      if (confirmations.everyStart || studioApproval !== program.identity) {
        const count = program.events.filter((e) => e.start >= at)
        const minus = count.filter((e) => e.side === 'minus').length
        const answer = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Paired Session Studio',
          message: resume ? 'Resume both devices?' : 'Start both devices?',
          detail: [
            'From ' + clock(at) + ' of ' + clock(program.end) + ' · AI Ultra + VacuGlide 2',
            'Ultra limit ' +
              limits.ultra.speed +
              '% · Travel ' +
              limits.ultra.low +
              '–' +
              limits.ultra.high +
              '% · Glide limit ' +
              limits.glide.speed +
              '%',
            'Planned requests · Stroke − ×' +
              minus +
              ' · Stroke + ×' +
              (count.length - minus) +
              (count.length
                ? ' · Up to ' + count.reduce((n, e) => Math.max(n, e.end - e.start), 0) + ' ms each'
                : ''),
            '',
            'PulseDeck sends two motor scripts to Autoblow (stored for 9 days) and sets both sync offsets to zero. Valve timing follows estimated script time. Late requests can be skipped. Actual position and suction are not measured.',
            '',
            'Hardware timing is unverified. Test without body contact and keep both power controls in reach. A network failure can leave a motor running or a valve open.',
          ].join('\n'),
          buttons: ['Cancel', resume ? 'Resume both' : 'Start both'],
          defaultId: 0,
          cancelId: 0,
        })
        check(answer.response === 1, 'Paired session cancelled.')
      }
      check(valid(), 'Paired start cancelled.')
      await current.playStudio(program, at, resume, valid)
      if (valid() && current.active && !confirmations.everyStart) studioApproval = program.identity
      return current.snapshot()
    } catch (error) {
      studioApproval = undefined
      throw error
    } finally {
      confirming = false
    }
  })
  handle(
    'pair-media',
    async (plan: Plan, limits: Limits, at: number, videoMs: number, original: boolean) => {
      const current = pair
      if (!current?.idle || linking || confirming || closing || Date.now() - lastBeat > 5000)
        throw Error('Stop both before starting a paired video.')
      const end = checkLength(duration(plan), videoMs)
      check(
        typeof original === 'boolean' && Number.isSafeInteger(at) && at >= 0 && at < end,
        'Check the video position.',
      )
      compilePlayback(plan, limits, 'ultra', videoMs, original)
      const scope = boundsFor('ultra', limits, { plan, videoMs, original })
      const ticket = ++epoch
      const valid = () =>
        pair === current && ticket === epoch && !closing && Date.now() - lastBeat < 5000
      confirming = true
      try {
        if (confirmations.needs(scope)) {
          const answer = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'Paired Media Center',
            message: 'Start video sync on AI Ultra?',
            detail: [
              'VacuGlide 2 stays off until you start it separately.',
              'From ' + clock(at) + ' of ' + clock(end) + ' · ' + limitText(scope),
              original
                ? 'Original motion may use full speed and travel.'
                : 'Review the media limits before starting.',
              '',
              'PulseDeck uploads the Ultra script to Autoblow for up to 9 days. The video stays local.',
              'Test without body contact and keep both power controls within reach. A network failure can prevent a stop.',
            ].join('\n'),
            buttons: ['Cancel', 'Start Ultra'],
            defaultId: 0,
            cancelId: 0,
          })
          check(answer.response === 1, 'Video start cancelled.')
        }
        check(valid(), 'Video start cancelled.')
        await current.playMedia(plan, limits, at, videoMs, original, valid)
        if (valid() && current.videoRunning) confirmations.started(scope)
        return current.snapshot()
      } finally {
        confirming = false
      }
    },
  )
  handle('pair-media-seek', async (at: number) => {
    if (!pair?.videoRunning || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Paired video unavailable.')
    await pair.seekMedia(at)
  })
  handle('pair-media-glide', async (action: 'start' | 'edit' | 'stop', speed: number) => {
    const current = pair
    if (!current?.videoRunning || !['start', 'edit', 'stop'].includes(action))
      throw Error('Paired video unavailable.')
    if (action !== 'stop' && (linking || confirming || closing || Date.now() - lastBeat > 5000))
      throw Error('Wait for the paired video.')
    const readLimits = () => pairLimits(JSON.parse(get('app') || 'null') as Saved).glide
    if (action === 'stop') {
      await current.mediaGlide(action, 0)
      return current.snapshot()
    }
    const limits = readLimits()
    const drive = { speed, seconds: 0, low: 0, high: 100 }
    validateDrive(drive, limits, 'glide')
    const scope = boundsFor('glide', limits, { drive })
    const ticket = epoch
    if (action === 'start') {
      confirming = true
      try {
        if (confirmations.needs(scope)) {
          const answer = await dialog.showMessageBox(win, {
            type: 'warning',
            title: 'Paired Media Center',
            message: 'Start VacuGlide 2 at ' + speed + '%?',
            detail:
              'Manual speed up to ' +
              limits.speed +
              '% with hold-to-adjust valves. Pressure is not measured. AI Ultra will keep following the video. Pausing or ending playback requests both stops.\n\nTest without body contact and keep both power controls within reach. Verify the Ultra screw-on vacuum cap. Network failure can prevent a stop.',
            buttons: ['Cancel', 'Start Glide'],
            defaultId: 0,
            cancelId: 0,
          })
          check(answer.response === 1, 'Glide start cancelled.')
        }
        check(
          ticket === epoch &&
            current === pair &&
            current.videoRunning &&
            !closing &&
            Date.now() - lastBeat < 5000 &&
            limits.speed === readLimits().speed,
          'Glide start cancelled.',
        )
      } finally {
        confirming = false
      }
    }
    await current.mediaGlide(action, speed, limits)
    if (
      action === 'start' &&
      ticket === epoch &&
      current === pair &&
      current.videoRunning &&
      current.snapshot().media?.glide
    )
      confirmations.started(scope)
    return current.snapshot()
  })
  handle('pair-pause', async () => {
    const current = pair
    if (!current || closing) throw Error('Pair unavailable.')
    ++epoch
    await current.pauseStudio()
    return current.snapshot()
  })
  handle('pair-start', async (values: PairValues) => {
    const current = pair
    if (!current?.idle || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Pair unavailable.')
    const data = JSON.parse(get('app') || 'null') as Saved | null
    if (!data) throw Error('Check saved device limits.')
    const limits = pairLimits(data)
    pairCommands(values, limits)
    const approved = pairApproval
    const needs =
      confirmations.everyStart ||
      !approved ||
      (values.pilot ? programKey(values.pilot) : '') !==
        (approved.pilot ? programKey(approved.pilot) : '') ||
      (!!values.pilot && Boolean(values.seconds) !== Boolean(approved.seconds)) ||
      limits.ultra.speed > approved.ultra ||
      limits.glide.speed > approved.glide ||
      limits.ultra.low < approved.low ||
      limits.ultra.high > approved.high ||
      (approved.seconds !== 0 && (values.seconds === 0 || values.seconds > approved.seconds))
    const ticket = ++epoch
    confirming = true
    try {
      if (needs) {
        const r = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Confirm Paired Mode',
          message: values.pilot ? 'Start Autopilot on both devices?' : 'Start both devices?',
          detail:
            'AI Ultra · ' +
            values.ultra +
            '% speed · ' +
            values.low +
            '–' +
            values.high +
            '% travel\nVacuGlide 2 · ' +
            values.glide +
            '% speed · ' +
            (values.pilot
              ? programLabel(values.pilot) +
                ' · Automatic speed changes. You can adjust either valve live (100–1000 ms per press or every 6–12 seconds).'
              : 'Manual valve buttons') +
            '\n' +
            (values.seconds
              ? 'Shared timer · ' + values.seconds + ' seconds'
              : 'Timer off · Runs until stopped') +
            '\n\nLive limits · Ultra ' +
            limits.ultra.speed +
            '%, travel ' +
            limits.ultra.low +
            '–' +
            limits.ultra.high +
            '% · Glide ' +
            limits.glide.speed +
            '%.' +
            '\n\nSeparate network commands can start or stop at different times. A failure can leave a motor running or a valve open. Test without body contact and keep both power controls in reach. Only the Ultra screw-on vacuum cap has clearance inside the machine.',
          buttons: ['Cancel', 'Start both'],
          defaultId: 0,
          cancelId: 0,
        })
        check(r.response === 1, 'Paired start cancelled.')
      }
      check(
        current === pair && ticket === epoch && !closing && Date.now() - lastBeat < 5000,
        'Paired start cancelled.',
      )
      await current.start(values, limits)
      if (
        current === pair &&
        ticket === epoch &&
        current.active &&
        needs &&
        !confirmations.everyStart
      ) {
        pairApproval = {
          ultra: limits.ultra.speed,
          glide: limits.glide.speed,
          low: limits.ultra.low,
          high: limits.ultra.high,
          seconds: values.seconds,
          pilot: values.pilot,
        }
      }
      return current.snapshot()
    } finally {
      confirming = false
    }
  })
  handle('pair-edit', async (values: PairValues) => {
    if (!pair || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Pair unavailable.')
    await pair.edit(values)
  })
  handle('pair-stroke', async (side: Stroke | null) => {
    if (side === null) return pair?.stroke(null)
    if (!pair || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Pair unavailable.')
    return pair.stroke(side)
  })
  handle('link', async (model: Model, token: string, remember: boolean) => {
    check(
      Object.hasOwn(models, model) && !controller && !pair && !linking && !closing,
      'Disconnect your device before linking.',
    )
    linking = true
    try {
      if (!token && get('key-' + model))
        token = safeStorage.decryptString(Buffer.from(get('key-' + model), 'base64'))
      const c = createController(model, token)
      const device = await c.connect()
      if (remember) {
        check(safeStorage.isEncryptionAvailable(), 'Encrypted token storage unavailable.')
        put('key-' + model, safeStorage.encryptString(token).toString('base64'))
      }
      device.hotkey = globalShortcut.register(key, stopNow)
      confirmations.reset()
      controller = c
      c.watch()
      return snapshot(device)
    } finally {
      linking = false
    }
  })
  handle('unlink', async () => {
    check(!linking && !pair, 'Use Disconnect pair in Paired Mode.')
    await halt('Disconnected.')
    disconnect()
  })
  handle('fullscreen', (enabled: boolean) => {
    check(typeof enabled === 'boolean', 'Invalid fullscreen setting.')
    win.setFullScreen(enabled)
    return win.isFullScreen()
  })
  handle('stop', async (pause = false) => {
    await halt(pause === true ? 'Paused.' : 'Stopped.', pause === true)
    return controller ? snapshot(controller.device) : undefined
  })
  handle('automation', async (setting: PulseSetting) => {
    const c = controller
    if (!c || !c.gliding || closing || confirming || Date.now() - lastBeat > 5000)
      throw Error('Start VacuGlide Manual Drive first.')
    const ticket = epoch
    if (confirmations.needsPreset(setting)) {
      confirming = true
      try {
        const r = await dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Confirm vacuum automation',
          message: 'Enable automatic valve pulses?',
          detail:
            pulseLabel(setting) +
            '. The motor keeps running. Pressure is not measured. A connection failure can leave a valve open. Keep the physical power control accessible.',
          buttons: ['Cancel', 'Enable automation'],
          defaultId: 0,
          cancelId: 0,
        })
        if (r.response !== 1) return false
      } finally {
        confirming = false
      }
    }
    if (
      ticket !== epoch ||
      controller !== c ||
      !c.gliding ||
      closing ||
      Date.now() - lastBeat > 5000
    )
      return false
    confirmations.selectPreset(setting)
    return true
  })
  handle('stroke', async (side: Stroke | null, level?: Automation) => {
    const c = controller
    if (side === null) return c?.stroke(null)
    if (!c || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Device unavailable.')
    if (level && level !== 'off')
      check(confirmations.permitsPulse({ side, level }), 'Confirm this automation setting first.')
    return c.stroke(side, level)
  })
  handle('drive', async (drive: Drive, limits?: Limits, buttonResume = false) => {
    const c = controller
    if (!c || linking || confirming || closing || Date.now() - lastBeat > 5000)
      throw Error('Device unavailable.')
    const glidePilot = 'glidePilot' in drive && drive.glidePilot
    const pilot = ('autopilot' in drive && drive.autopilot) || !!glidePilot
    if (pilot)
      check(
        c.model === (glidePilot ? 'glide' : 'ultra') && !pair && c.device.events,
        'Autopilot needs the button connection. Reconnect before starting.',
      )
    if (buttonResume) check(pilot && limits && c.canResumePilot, 'Autopilot is no longer paused.')
    if (!limits) return snapshot(await c.drive(drive))
    validateDrive(drive, limits, c.model)
    const ticket = ++epoch
    confirming = true
    try {
      const pump = 'targetInHg' in drive
      const scope = boundsFor(c.model, limits, { drive })
      const automation = glidePilot
        ? 'Autopilot · Automatic speed changes · ' +
          programLabel(glidePilot) +
          '. You can adjust either valve live (100–1000 ms per press or every 6–12 seconds)'
        : !pump && drive.automation
          ? pulseLabel(drive.automation)
          : 'Off'
      const setting = pump
        ? drive.targetInHg.toFixed(1) + ' inHg (' + zone(drive.targetInHg) + ' dial zone)'
        : drive.speed +
          '%' +
          (c.model === 'ultra' ? ' · ' + drive.low + '–' + drive.high + '% travel' : '')
      if (confirmations.needs(scope)) {
        const r = await dialog.showMessageBox(win, {
          type: 'warning',
          title: pilot ? 'Confirm Autopilot' : 'Confirm Manual Drive',
          message:
            (pilot ? 'Start Autopilot on ' : 'Start ') + models[c.model] + ' at ' + setting + '?',
          detail:
            limitText(scope) +
            '\n' +
            (confirmations.everyStart
              ? ''
              : 'PulseDeck remembers this approval until you disconnect.\n') +
            (c.active ? 'This will stop current playback.\n\n' : '') +
            (drive.seconds
              ? 'The computer will request a stop after ' + drive.seconds + ' seconds. '
              : pump
                ? 'Timer off. Vacuum is held until released. '
                : 'Timer off. The motor will run until stopped. ') +
            (pump
              ? 'Target changes apply during this hold. Stop requests release, which may fail if the connection drops. Keep the emergency release button and hose lever within reach. Test without body contact first.'
              : c.model === 'glide'
                ? 'Vacuum automation · ' +
                  automation +
                  '. Speed changes and stroke controls apply live. Pressure is not measured. A connection failure can leave the motor running or a valve open. Keep the physical power control accessible and test without body contact first.'
                : (pilot
                    ? 'Autopilot changes speed and travel automatically. The finisher uses your selected maximum. '
                    : 'Slider changes apply automatically during this run. ') +
                  'A network or app failure can leave the motor running. Keep the physical power control in reach and test without body contact first.'),
          buttons: ['Cancel', 'Start device'],
          defaultId: 0,
          cancelId: 0,
        })

        check(r.response === 1, 'Start cancelled.')
      }
      check(
        ticket === epoch && controller === c && Date.now() - lastBeat < 5000,
        'Start cancelled.',
      )
      if (buttonResume) check(c.canResumePilot, 'Autopilot is no longer paused.')
      await takeOver(c, ticket)
      const started = await c.drive(drive, limits)
      if (ticket === epoch && controller === c && c.active) confirmations.started(scope)
      return snapshot(started)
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
    async (
      plan: Plan,
      limits: Limits,
      at: number,
      videoMs?: number,
      original = false,
      buttonResume = false,
    ) => {
      const end = videoMs === undefined ? duration(plan) : checkLength(duration(plan), videoMs)
      check(at >= 0 && at < end, 'Seek inside the paired timeline.')
      const c = controller
      check(c && !linking && !confirming && !closing, 'Device unavailable.')
      if (!c) return
      if (buttonResume) check(c.canResumeFromButton, 'This playback is no longer paused.')
      check(c.model !== 'pump' || c.device.pumpSync, pumpSyncIssue)
      compilePlayback(plan, limits, c.model, videoMs, original)
      const ticket = ++epoch
      confirming = true
      try {
        const pump = c.model === 'pump'
        const valvePhases = plan.phases.flatMap((s) => (s.valve ? [s.valve] : []))
        const valveNotice = hasValves(plan)
          ? '\n\nPulseDeck will also operate ' +
            [...new Set(valvePhases.map((v) => strokeName(v.side)))].join(' and ') +
            ' in ' +
            valvePhases.length +
            ' phase(s). Longest opening requested is ' +
            Math.max(...valvePhases.map((v) => v.openMs)) +
            ' ms. These commands need the PC and network. A failure can leave a valve open.' +
            (plan.glideRules
              ? '\n' + ruleLabel(plan.glideRules) + '. Pressure is not measured.'
              : '')
          : ''
        const details = pump
          ? 'Highest hold target ' +
            vacuumLabel(peakVacuum(plan)) +
            ' (' +
            zone(inches(peakVacuum(plan))) +
            ' dial zone)' +
            '. Keep both physical release methods accessible.'
          : original && videoMs !== undefined && plan.points
            ? 'Original motion. Dashboard limits do not apply. The script may use the full device speed' +
              (c.model === 'glide' ? '' : ' and travel') +
              '. Keep the physical power control accessible.'
            : 'Keep the physical power control accessible.'
        const scope = boundsFor(c.model, limits, { plan, videoMs, original })
        if (confirmations.needs(scope)) {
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
              limitText(scope) +
              '\n' +
              details +
              valveNotice +
              '\n\nThe device may continue on network loss. Verify the physical stop without body contact first. Only continue with sole control of the device.' +
              (confirmations.everyStart
                ? ''
                : '\n\nPulseDeck remembers this approval until you disconnect.'),
            buttons: ['Cancel', 'Start device'],
            defaultId: 0,
            cancelId: 0,
          })

          check(r.response === 1, 'Start cancelled.')
        }
        check(ticket === epoch && controller === c, 'Start cancelled.')
        check(Date.now() - lastBeat < 5000, 'App not responding. Try again.')
        await takeOver(c, ticket)
        const started = await c.start(plan, limits, at, videoMs, original, buttonResume)
        if (ticket === epoch && controller === c && c.active) confirmations.started(scope)
        return snapshot(started)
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
