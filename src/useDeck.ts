import { useBalance, useSimulatedWindows, type BalanceApi } from './useBalance.ts'
import { pilotProgram } from './autopilot.ts'
import { cadenceMs, pulseSide, pilotAction, type ValveProgram } from './strokeBalance.ts'
import { strokeName, valveWindows } from './glide.ts'
import { usePilot } from './usePilot.ts'
import { usePairProject } from './usePairProject.ts'
import type { Stroke, Automation, PulseSetting } from './glide.ts'
import { compatible } from './profiles.ts'
import { starterPlans } from './recipes.ts'
import { manualCeiling, pumpSyncIssue } from './pressure.ts'
import { usePair, type PairApi } from './usePair.ts'
import { usePlaylist } from './usePlaylist.ts'
import { seekVideo, checkLength, blockReason, compilePlayback, readPlan } from './sync.ts'
import { useState, useRef, useEffect, useLayoutEffect, useMemo } from 'react'
import {
  defaults,
  factory,
  compile,
  uid,
  validate,
  duration,
  clamp,
  check,
  type Saved,
  type Drive,
  type MotorDrive,
  validateDrive,
  type Plan,
  type Model,
  type Device,
  type Limits,
} from './engine.ts'
declare global {
  interface Window {
    pulse: PairApi &
      BalanceApi & {
        drafts: () => Promise<{ plans: Plan[]; config: string }>
        load: () => Promise<{ data: Saved | null; remembered: string[] }>
        save: (s: Saved) => Promise<void>
        link: (model: Model, token: string, remember: boolean) => Promise<Device>
        unlink: () => Promise<void>
        forget: (m: Model) => Promise<void>
        start: (
          p: Plan,
          l: Limits,
          at: number,
          videoMs?: number,
          original?: boolean,
          buttonResume?: boolean,
        ) => Promise<Device>
        drive: (settings: Drive, limits?: Limits, buttonResume?: boolean) => Promise<Device>
        automation: (setting: PulseSetting) => Promise<boolean>
        stroke: (side: Stroke | null, pulse?: Automation) => Promise<void>
        strokeHeld: () => void
        seek: (at: number) => Promise<Device>
        companion: (
          file: File,
        ) => Promise<{ name: string; text: string } | { problem: string } | null>
        stop: (pause?: boolean) => Promise<Device | undefined>
        fullscreen: (enabled: boolean) => Promise<boolean>
        mediaShortcuts: (enabled: boolean) => void
        heartbeat: () => void
        listen: (fn: (type: string, device: Device, message?: string) => void) => void
      }
  }
}
export const pages = [
  'Dashboard',
  'Session studio',
  'Generator',
  'Media center',
  'Library',
  'Settings',
  'Manual Drive',
  'Autopilot',
]
const blank: Saved = {
  limits: defaults,
  plans: [],
  history: [],
  privateMode: true,
  favorites: [],
  reduce: false,
}
function limitsFor(data: Saved, model: Model) {
  if (model === 'pump') return { ...(data.pumpLimits ?? data.limits), vacuum: data.limits.vacuum }
  return model === 'glide' ? (data.glideLimits ?? data.limits) : data.limits
}
const api = window.pulse
export function exportFile(name: string, data: string) {
  const a = document.createElement('a')
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
type Mode = 'session' | 'media' | 'drive' | 'autopilot'
export function useDeck() {
  const [page, navigate] = useState(0),
    [data, setData] = useState<Saved>(blank),
    [ready, setReady] = useState(false),
    [remembered, setRemembered] = useState<string[]>([])
  const [usingSavedToken, setUsingSavedToken] = useState(false)
  const [model, setModel] = useState<Model>('ultra'),
    [device, setDevice] = useState<Device | null>(null)
  const drafts = useRef<Partial<Record<Model, Plan>>>({})
  const [plan, setPlan] = useState<Plan>(() => starterPlans('ultra', defaults)[0]),
    [sessionAt, setSessionAt] = useState(0),
    [owner, setOwner] = useState<Mode | null>(null),
    [busy, setBusy] = useState(false)
  const [toast, setToast] = useState(''),
    [warning, setWarning] = useState(''),
    [dialog, show] = useState('')
  const ui = useRef({
    epoch: 0,
    sequence: 0,
    owner: null as Mode | null,
    updating: false,
    busy: false,
    time: 0,
    base: 0,
    stamp: 0,
    live: false,
    stop: false,
    seeking: false,
    queued: false,
    elapsed: 0,
  })
  const u = ui.current,
    delay = useRef(0)
  function observe(next: Device) {
    if (next.sequence !== undefined && next.sequence <= u.sequence) return false
    if (next.sequence !== undefined) u.sequence = next.sequence
    setDevice(next)
    return true
  }
  const pump = model === 'pump'
  const limits = useMemo(
    () => limitsFor(data, model),
    [model, data.limits, data.pumpLimits, data.glideLimits],
  )
  const starters = useMemo(() => starterPlans(model, limits), [model, limits])
  const oldFavorites = factory.filter((p) => data.favorites.includes(p.id) && compatible(p, model))
  const list = [...data.plans.filter((p) => compatible(p, model)), ...starters, ...oldFavorites]
  const note = (msg: string) => {
    setToast(msg)
    clearTimeout(delay.current)
    delay.current = window.setTimeout(() => setToast(''), 4300)
  }
  const fail = (e: unknown) =>
    note(
      (e as Error).message?.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '') ||
        'Operation failed.',
    )
  const patch = (s: Partial<Saved>) => setData((d) => ({ ...d, ...s }))
  const [pumpTarget, setPumpTarget] = useState(0)
  const balance = useBalance(fail)
  const pair = usePair(
    data,
    device,
    !!owner || busy || !!warning,
    (saved) => {
      if (saved.length) setRemembered((list) => Array.from(new Set([...list, ...saved])))
      u.live = false
      bookmark.current = null
      setDevice(null)
      setUsingSavedToken(false)
      setPaused(null)
      setPumpTarget(0)
    },
    note,
    fail,
    owner === 'media',
    balance,
  )
  const pairedProject = usePairProject(
    pair.limits,
    pair.engaged,
    pair.playing || (pair.busy && !pair.studioBusy) || pair.fault,
    pair,
    data,
    patch,
    note,
    navigate,
  )
  const adjust = (next: Partial<Limits>) => {
    if (
      !pair.engaged &&
      !playing &&
      !drivePlaying &&
      owner !== 'autopilot' &&
      !(pump && mediaPlaying) &&
      !busy &&
      !warning
    ) {
      if (next.vacuum !== undefined && pumpTarget > manualCeiling(next.vacuum)) setPumpTarget(0)
      const updated = { ...limits, ...next }
      if (pump) patch({ pumpLimits: updated, limits: { ...data.limits, vacuum: updated.vacuum } })
      else if (model === 'glide') patch({ glideLimits: updated })
      else
        patch({
          limits: updated,
          glideLimits: data.glideLimits ?? data.limits,
          pumpLimits: data.pumpLimits ?? data.limits,
        })
    }
  }
  const favorite = (id: string) =>
    patch({
      favorites: data.favorites.includes(id)
        ? data.favorites.filter((f) => f !== id)
        : [id, ...data.favorites],
    })
  const mediaModel = pair.engaged ? 'ultra' : model
  const mediaPump = mediaModel === 'pump'
  const playlist = usePlaylist(mediaModel, note)
  const { item: clip, media } = playlist
  const inMedia = page === 3
  const [driveAt, setDriveAt] = useState(0),
    [applied, setApplied] = useState<Drive>()
  const [updating, setUpdating] = useState(false),
    [seeking, setSeeking] = useState(false)
  const [paused, setPaused] = useState<Mode | null>(null)
  const bookmark = useRef<{
    mode: 'session' | 'media'
    plan: Plan
    url?: string
    limits: string
  } | null>(null)
  const mediaOptions = useMemo(
    () =>
      (mediaModel === 'glide' ? data.glideMedia : undefined) ??
      data.mediaOptions ?? { custom: false, speed: 40, low: 15, high: 85 },
    [mediaModel, data.mediaOptions, data.glideMedia],
  )
  const setMediaOptions = (options: NonNullable<Saved['mediaOptions']>) => {
    if (!mediaLocked)
      patch(
        mediaModel === 'glide'
          ? { glideMedia: options }
          : { mediaOptions: options, glideMedia: data.glideMedia ?? mediaOptions },
      )
  }
  const playing = owner === 'session',
    mediaPlaying = owner === 'media',
    drivePlaying = owner === 'drive'
  const sessionEnd = duration(plan)
  const track = clip?.link?.plan
  const original = !!track?.points && !mediaOptions.custom
  const mediaEnd = clip?.ms ?? 0
  const mediaLimits = useMemo(
    () =>
      mediaPump
        ? { ...limits, offset: playlist.offset }
        : {
            ...defaults,
            minutes: 120,
            offset: playlist.offset,
            speed: mediaOptions.custom ? mediaOptions.speed : 100,
            low: mediaOptions.custom ? mediaOptions.low : 0,
            high: mediaOptions.custom ? mediaOptions.high : 100,
          },
    [mediaPump, limits, playlist.offset, mediaOptions],
  )
  const manualOnly = pump && device?.pumpSync === false
  const prepared = useMemo(() => {
    if (manualOnly) return { issue: pumpSyncIssue }
    try {
      return { payload: compile(plan, limits, model), issue: '' }
    } catch (e) {
      return { issue: (e as Error).message }
    }
  }, [plan, limits, model, manualOnly])
  const mediaPrepared = useMemo(() => {
    const issue = manualOnly ? pumpSyncIssue : blockReason(clip, mediaPump)
    if (issue || !track) return { issue }
    try {
      return {
        payload: compilePlayback(track, mediaLimits, mediaModel, mediaEnd, original),
        issue: '',
      }
    } catch (e) {
      return { issue: (e as Error).message }
    }
  }, [clip, mediaPump, track, mediaLimits, mediaModel, mediaEnd, original, manualOnly])
  const locked = playing || busy || !!warning || pair.engaged
  const pilotAvailable = pair.engaged || !pump
  const pilotMode = pair.engaged ? 'paired' : model === 'glide' ? 'glide' : 'ultra'
  const pilotLimits = useMemo(
    () =>
      pair.engaged
        ? {
            ...pair.limits.ultra,
            minutes: Math.min(pair.limits.ultra.minutes, pair.limits.glide.minutes),
          }
        : limits,
    [pair.engaged, pair.limits, limits],
  )
  const [pulsing, setPulsing] = useState(false)
  const [mutedPulses, mutePulses] = useState(false)
  const pilot = usePilot(
    data,
    pilotLimits,
    patch,
    owner === 'autopilot',
    paused === 'autopilot',
    busy || !!warning || !pilotAvailable || pulsing || pair.fault,
    editPilot,
    pilotMode,
    pair.limits.glide.speed,
  )
  const liveGlide = pair.engaged
    ? pair.live && !pairedProject.playing
    : !!(device && model === 'glide')
  const balanceState = liveGlide ? balance.real : balance.sim
  const pilotBlocked =
    busy ||
    !!warning ||
    pair.fault ||
    pair.stopping ||
    (pair.engaged &&
      (pair.playing ||
        pair.studioBusy ||
        pairedProject.playing ||
        pair.mediaActive ||
        (!pair.live && !pair.trial)))
  const simulation = useMemo(() => {
    if (pair.engaged) return pairedProject.playing ? pairedProject.timeline?.events : undefined
    if (device || model !== 'glide') return
    if (playing) return valveWindows(plan)
    if (mediaPlaying && track) return valveWindows(track)
  }, [
    pair.engaged,
    pairedProject.playing,
    pairedProject.timeline,
    device,
    model,
    playing,
    plan,
    mediaPlaying,
    track,
  ])
  useSimulatedWindows(
    simulation,
    pair.engaged ? pairedProject.at : mediaPlaying ? playlist.at : sessionAt,
    balance,
    pair.engaged,
  )
  const otherPairMode =
    pair.engaged && (pair.playing || pair.studioBusy || pairedProject.playing || pilot.running)
  const mediaBusy =
    busy ||
    (pair.engaged &&
      (pair.stopping || (!!pair.state?.media && !mediaPlaying) || (!pair.live && !pair.trial)))
  const mediaLocked = mediaPlaying || mediaBusy || !!warning || playlist.loading
  const deviceLocked = !!owner || busy || !!warning || playlist.loading || pair.engaged
  const liveSeek = !device || !mediaPump
  const [pairSetup, setPairSetup] = useState(false)
  const canOpenPair = pair.canLink && !deviceLocked
  const go = (next: number) => {
    setPairSetup(false)
    navigate(next)
  }
  const openPairSetup = () => {
    if (!canOpenPair) return
    setPairSetup(true)
    navigate(5)
  }
  const mark = (b: boolean) => {
    u.busy = b
    setBusy(b)
  }
  function setTime(mode: Mode, t: number) {
    if (mode === u.owner) u.time = t
    if (mode === 'autopilot') pilot.setAt(t)
    if (mode === 'drive') setDriveAt(t)
    if (mode === 'media') playlist.setTime(t)
    if (mode === 'session') setSessionAt(t)
  }
  function record() {
    const ms = Math.floor(u.elapsed)
    if (ms > 0)
      setData((d) =>
        d.privateMode
          ? d
          : {
              ...d,
              history: [
                { title: plan.title, ms, time: Date.now(), live: u.live, model },
                ...d.history,
              ].slice(0, 100),
            },
      )
    u.elapsed = 0
  }
  function clear() {
    if (paused === 'autopilot') {
      pilot.reset()
      setPaused(null)
    }
    record()
    setSessionAt(0)
    setPaused((p) => (p === 'session' ? null : p))
  }
  // The route is only a view. One owner drives the clock, stop path and hardware.
  function release(reset = false) {
    const old = u.owner
    if (!old) return
    bookmark.current = null
    if (old === 'autopilot') {
      balance.cancel()
      if (reset) pilot.reset()
      else pilot.freeze(u.base + performance.now() - u.stamp)
    }
    if (!reset && u.live && model === 'ultra' && (old === 'session' || old === 'media')) {
      const movie = old === 'media'
      const source = movie ? track : plan
      const time = movie
        ? (media.current?.currentTime ?? 0) * 1000
        : u.base + performance.now() - u.stamp
      const end = movie ? mediaEnd : sessionEnd
      if (source && time >= 0 && Math.round(time) < end && !u.seeking) {
        setTime(old, Math.round(time))
        bookmark.current = {
          mode: old,
          plan: source,
          url: movie ? clip?.url : undefined,
          limits: JSON.stringify(movie ? mediaLimits : limits),
        }
      }
    }
    if (old === 'session') u.elapsed += Math.max(0, u.time - u.base)
    u.owner = null
    setOwner(null)
    u.seeking = false
    setSeeking(false)
    if (old === 'media') media.current?.pause()
    if (old === 'drive') setPumpTarget(0)
    if (old === 'drive' || reset) {
      setTime(old, 0)
      if (old === 'session') record()
      if (old === 'media' && media.current?.readyState) media.current.currentTime = 0
      setPaused(null)
    } else setPaused(old)
  }
  function begin(mode: Mode, t: number) {
    release()
    bookmark.current = null
    u.stamp = performance.now()
    u.base = t
    u.owner = mode
    setTime(mode, t)
    setPaused(null)
    setOwner(mode)
  }
  async function stop(reset = true) {
    if (pair.engaged) {
      const ticket = ++u.epoch
      if (u.owner === 'media' || u.owner === 'autopilot') release(reset)
      else if (reset && paused === 'autopilot') {
        pilot.reset()
        setPaused(null)
      } else if (reset && (paused === 'media' || inMedia) && !otherPairMode) {
        playlist.reset()
        setPaused(null)
      }
      pairedProject.stop()
      mark(true)
      try {
        return await pair.stop()
      } finally {
        if (ticket === u.epoch) mark(false)
      }
    }
    if (u.queued) return false
    const ticket = ++u.epoch
    const old = u.owner
    const needsStop =
      u.live && (u.busy || !!warning || !!old || !!bookmark.current || paused === 'autopilot')
    if (reset) bookmark.current = null
    if (old) release(reset)
    else if (reset) {
      const target = paused ?? (inMedia ? 'media' : page === 6 ? 'drive' : 'session')
      if (target === 'autopilot') pilot.reset()
      if (target === 'drive') setPumpTarget(0)
      if (target === 'session') clear()
      else setTime(target, 0)
      if (target === 'media' && media.current?.readyState) media.current.currentTime = 0
      setPaused(null)
    }
    if (needsStop) {
      u.stop = true
      mark(true)
      try {
        const stopped = await api.stop(!reset && (!!bookmark.current || old === 'autopilot'))
        if (stopped && u.live) observe(stopped)
        setWarning('')
      } catch (e) {
        fail(e)
        return false
      } finally {
        if (ticket === u.epoch) {
          mark(false)
          u.stop = false
        }
      }
    } else mark(false)
    return ticket === u.epoch
  }
  function pilotPair(d: MotorDrive, glide?: number) {
    if (glide === undefined) throw Error('Missing paired Glide speed.')
    return {
      ultra: d.speed,
      glide,
      low: d.low,
      high: d.high,
      seconds: d.seconds,
      pilot: pilotProgram(pilot.settings),
    }
  }
  async function startPilot(buttonResume = false) {
    if (pilotBlocked) return
    if (!pilotAvailable || u.busy || u.owner === 'autopilot' || u.updating || u.seeking || warning)
      return
    const { command, time, initial } = pilot.prepare()
    if (pilot.end && time >= pilot.end) return stop()
    if (
      buttonResume &&
      (!pilot.buttonReady ||
        !pilot.paused ||
        dialog ||
        u.owner ||
        document.querySelector('dialog[open]'))
    )
      return
    const ticket = ++u.epoch
    mark(true)
    try {
      if (pair.engaged) {
        await pair.pilotDrive(pilotPair(command, initial.applied.glideSpeed), true)
        if (ticket !== u.epoch) return
      } else if (u.live) {
        validateDrive(command, limits, model)
        const d = await api.drive(command, limits, buttonResume)
        if (ticket !== u.epoch) return
        observe(d)
      }
      begin('autopilot', time)
      if (!pilot.paused) mutePulses(false)
      pilot.started(initial)
    } catch (e) {
      if (ticket === u.epoch) fail(e)
    } finally {
      if (ticket === u.epoch) mark(false)
    }
  }
  async function editPilot(command: MotorDrive, glide?: number) {
    if (!pilotAvailable || u.owner !== 'autopilot' || u.busy || u.updating || warning) return false
    const ticket = u.epoch
    u.updating = true
    setUpdating(true)
    try {
      if (pair.engaged) {
        await pair.pilotDrive(pilotPair(command, glide), false)
        if (ticket !== u.epoch || u.owner !== 'autopilot') return false
      } else if (u.live) {
        validateDrive(command, limits, model)
        const status = await api.drive(command)
        if (ticket !== u.epoch || u.owner !== 'autopilot') return false
        observe(status)
      }
      return true
    } catch (e) {
      if (ticket === u.epoch && u.owner === 'autopilot') {
        await stop()
        fail(e)
      }
      return false
    } finally {
      u.updating = false
      setUpdating(false)
    }
  }
  function changePilotValves(delta: Partial<ValveProgram>) {
    if (pilotMode === 'ultra' || u.busy || warning || pair.fault) return
    const program = { ...pilotProgram(pilot.settings), ...delta }
    if (program.cadence !== pilot.settings.cadence) mutePulses(false)
    if (pilot.running && liveGlide) {
      const ticket = u.epoch
      void api.pilotValves(program).catch(async (e) => {
        if (ticket !== u.epoch || u.owner !== 'autopilot') return
        await stop()
        fail(e)
      })
    }
    pilot.change(program)
  }
  async function triggerPilot(side: Stroke, manual = true) {
    if (
      u.owner !== 'autopilot' ||
      pilotMode === 'ultra' ||
      pulsing ||
      u.busy ||
      u.updating ||
      warning ||
      pair.fault ||
      (!manual && (mutedPulses || pilot.view.override || pilot.waiting))
    )
      return
    const ticket = u.epoch
    u.updating = true
    setPulsing(true)
    try {
      if (liveGlide) {
        const sent = await api.pilotPulse(side, manual)
        if (!sent && manual && ticket === u.epoch)
          note(strokeName(side) + ' skipped. Check valve status and timing limits.')
      } else
        await new Promise<void>((resolve) => {
          if (
            !balance.simulate(
              side,
              pilot.settings.width,
              pilotAction(manual, pair.engaged),
              resolve,
            )
          )
            resolve()
        })
    } catch (e) {
      if (ticket === u.epoch && u.owner === 'autopilot') {
        await stop()
        fail(e)
      }
    } finally {
      u.updating = false
      setPulsing(false)
    }
  }
  const lastPulse = useRef(0)
  useEffect(() => {
    if (!pilot.running || pilotMode === 'ultra') {
      lastPulse.current = pilot.at
      return
    }
    const interval = cadenceMs[pilot.settings.cadence]
    if (!interval) return
    const origin = pilot.course.pulseOrigin ?? 0
    const index = Math.floor((pilot.at - origin) / interval)
    const due = origin + index * interval
    if (index < 1 || due <= lastPulse.current) return
    if (pilot.at - due >= 350 || mutedPulses || pilot.view.override || u.busy || pulsing) {
      lastPulse.current = due
      return
    }
    // Allow a simultaneous motor update to finish, without replaying late cues.
    if (pilot.waiting || u.updating) return
    lastPulse.current = due
    if (!pilot.end || pilot.at + pilot.settings.width < pilot.end)
      void triggerPilot(pulseSide(pilot.settings, index), false)
  }, [pilot.at, pilot.running, pilotMode])
  // A queued effect from the 'starting' render can run after begin() has
  // claimed the new run. Match its rendered owner as well as the live one.
  useEffect(() => {
    if (
      pair.live &&
      owner === 'autopilot' &&
      u.owner === owner &&
      (!pair.state?.values?.pilot || pair.state.phase !== 'running')
    ) {
      ++u.epoch
      release(true)
      mark(false)
      if (pair.message) note(pair.message)
    }
  }, [pair.live, pair.state?.phase, !!pair.state?.values?.pilot, owner])
  async function drive(settings: Drive, update = false) {
    if (pair.engaged) return note('Return to one device in Settings before starting playback.')
    if (u.busy || u.seeking || warning || u.updating || update !== (u.owner === 'drive')) return
    const ticket = update ? u.epoch : ++u.epoch
    if (update) {
      u.updating = true
      setUpdating(true)
    } else {
      note('')
      mark(true)
    }
    try {
      validateDrive(settings, limits, model)
      if (u.live) {
        const status = await api.drive(settings, update ? undefined : limits)
        if (ticket !== u.epoch) return
        observe(status)
      }
      if (!update) begin('drive', 0)
      setApplied(settings)
    } catch (e) {
      if (ticket === u.epoch) {
        if (update && u.owner === 'drive') await stop()
        fail(e)
      }
    } finally {
      if (update) {
        u.updating = false
        setUpdating(false)
      } else if (ticket === u.epoch) mark(false)
    }
  }
  function deviceButton(pausing: boolean) {
    if (pausing) {
      // Stop the local clock immediately. The controller independently stops
      // the motor, verifies the device and then clears busy via its notice.
      if (u.owner === 'media' || u.owner === 'session' || u.owner === 'autopilot') {
        ++u.epoch
        release(false)
        mark(true)
      }
      return
    }
    if (paused === 'autopilot') {
      void startPilot(true)
      return
    }
    const saved = bookmark.current
    if (
      !saved ||
      paused !== saved.mode ||
      u.owner ||
      u.busy ||
      u.seeking ||
      warning ||
      dialog ||
      model !== 'ultra'
    )
      return
    const movie = saved.mode === 'media'
    const position = movie ? playlist.at : sessionAt
    if (
      saved.plan !== (movie ? track : plan) ||
      (movie && saved.url !== clip?.url) ||
      saved.limits !== JSON.stringify(movie ? mediaLimits : limits) ||
      Math.round(position) >= (movie ? mediaEnd : sessionEnd)
    ) {
      bookmark.current = null
      return note('Playback changed. Review it in PulseDeck before resuming.')
    }
    void play(saved.mode, true)
  }
  async function play(mode: 'session' | 'media' = 'session', buttonResume = false) {
    if (pair.engaged && mode !== 'media') return
    if (u.owner === mode) return stop(false)
    if (otherPairMode) return note('Stop the other paired run before starting a video.')
    if (pair.engaged && (mediaBusy || pair.fault || (pair.live && !pair.enabled)))
      return note('Check both device connections first.')
    if (u.busy || u.seeking || u.updating || warning) return
    const isMedia = mode === 'media'
    if (isMedia && playlist.loading) return
    const reason = isMedia ? mediaPrepared.issue : prepared.issue
    if (reason) return note(reason)
    if (u.live && device && (device.mode.startsWith('ERROR') || device.mode === 'UNREACHABLE'))
      return note('Check your device and reconnect before starting.')
    const video = media.current
    const pos = isMedia ? playlist.at : sessionAt,
      end = isMedia ? mediaEnd : sessionEnd
    const start = Math.round(pos) >= end ? 0 : Math.round(pos)
    const ticket = ++u.epoch
    mark(true)
    let started = false
    try {
      if (isMedia) {
        if (!video || video.src !== clip?.url || video.error || !Number.isFinite(video.duration))
          throw Error('Choose a playable local video.')
        check(track, 'Pair a script before playing.')
        checkLength(duration(track!), Math.round(video.duration * 1000))
        await seekVideo(video, start)
        if (ticket !== u.epoch) return
        video.playbackRate = 1
      }
      if (isMedia && pair.live) {
        await pair.playMedia(track!, mediaLimits, start, mediaEnd, original)
        if (ticket !== u.epoch) return
        started = true
      } else if (u.live) {
        const d = await api.start(
          isMedia ? track! : plan,
          isMedia ? mediaLimits : limits,
          start,
          isMedia ? mediaEnd : undefined,
          isMedia && original,
          buttonResume,
        )
        if (ticket !== u.epoch) return
        started = true
        observe(d)
      }
      release()
      if (isMedia && video) await startVideo(video)
      if (ticket !== u.epoch) {
        if (isMedia && u.owner !== 'media') video?.pause()
        return
      }
      begin(mode, start)
    } catch (e) {
      if (ticket === u.epoch) {
        if (isMedia) video?.pause()
        if (started) await stop(false)
        fail(e)
      }
    } finally {
      if (ticket === u.epoch) mark(false)
    }
  }
  function startVideo(video: HTMLVideoElement) {
    return Promise.race([
      video.play(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(Error('Video start timed out.')), 2000),
      ),
    ])
  }
  function seek(t: number) {
    if (u.busy || warning) return
    const target = clamp(Math.round(t), 0, sessionEnd)
    if (u.owner === 'session') {
      if (u.live) return note('Pause before seeking this session.')
      if (target >= sessionEnd) return void stop()
      u.elapsed += Math.max(0, u.time - u.base)
      u.base = target
      u.stamp = performance.now()
    }
    setTime('session', target)
  }
  async function seekMedia(t: number) {
    if (u.busy || warning || u.seeking || playlist.loading) return
    const moving = u.owner === 'media'
    if (moving && !liveSeek) return note('Pause before seeking a pressure session.')
    const target = clamp(Math.round(t), 0, mediaEnd)
    if (moving && target >= mediaEnd) return stop()
    const video = media.current
    if (!video || !Number.isFinite(video.duration)) return
    if (!moving) {
      setTime('media', target)
      video.currentTime = target / 1000
      return
    }
    const ticket = ++u.epoch
    u.seeking = true
    setSeeking(true)
    try {
      video.pause()
      await seekVideo(video, target)
      if (ticket !== u.epoch) return
      if (pair.live) {
        await api.pairMediaSeek(target)
        if (ticket !== u.epoch) return
      } else if (u.live) {
        const d = await api.seek(target)
        if (ticket !== u.epoch) return
        observe(d)
      }
      setTime('media', target)
      u.base = target
      await startVideo(video)
      if (ticket !== u.epoch && u.owner !== 'media') video.pause()
    } catch (e) {
      if (ticket === u.epoch) {
        await stop(false)
        fail(e)
      }
    } finally {
      if (ticket === u.epoch) {
        u.seeking = false
        setSeeking(false)
      }
    }
  }
  // Remote stop, watchdog and hardware buttons must also stop the local video.
  useEffect(() => {
    if (
      pair.live &&
      owner === 'media' &&
      u.owner === owner &&
      (!pair.state?.media || pair.state.phase !== 'running')
    ) {
      ++u.epoch
      release(false)
      mark(false)
      if (pair.message) note(pair.message)
    }
  }, [pair.live, pair.state?.phase, !!pair.state?.media, owner])
  useEffect(() => {
    if (
      paused === 'autopilot' &&
      pair.engaged &&
      (pair.playing || pair.studioBusy || pairedProject.playing)
    ) {
      pilot.reset()
      setPaused(null)
    }
  }, [paused, pair.engaged, pair.playing, pair.studioBusy, pairedProject.playing])
  function interrupted(why: string) {
    if (u.owner === 'media' && !u.seeking) {
      void stop(false)
      note(why)
    }
  }
  function shortcut() {
    if (pair.engaged && u.owner === 'autopilot') return stop(false)
    if (pair.engaged && page === 7 && pilot.paused) return startPilot()
    if (pair.engaged) {
      if (u.owner === 'media' || (inMedia && !otherPairMode)) return play('media')
      if (pair.running) void pair.pauseStudio()
      else if (pair.studioBusy) return
      else if (pair.playing) void pair.stop()
      else if (page === 1 || pairedProject.playing) pairedProject.toggle()
      return
    }
    if (u.owner) return stop(u.owner === 'drive')
    if (page === 7) return pilot.paused ? startPilot() : note('Select Start in Autopilot.')
    if (page === 0 && pilot.paused) return startPilot()
    if (page === 6) return note('Select Start in Manual Drive.')
    return play(inMedia ? 'media' : 'session')
  }
  function pick(p: Plan, dest = 0) {
    if (locked) return note('Stop playback before loading another session.')
    try {
      validate(p)
      check(compatible(p, model), 'Select the matching device type in Settings.')
    } catch (e) {
      return fail(e)
    }
    clear()
    setPlan(p)
    go(dest)
  }
  function update(p: Plan) {
    if (locked) return
    setPlan(p)
    // Keep the timeline and highlighted row in place during Studio edits.
    setTime('session', Math.min(sessionAt, duration(p)))
  }
  function save(p = plan) {
    try {
      validate(p)
      const saved = {
        ...p,
        title: p.title.trim(),
        id: p.id.startsWith('factory') || p.id === 'pump-rest' ? uid() : p.id,
      }
      patch({ plans: [saved, ...data.plans.filter((item) => item.id !== saved.id)] })
      setPlan(saved)
      note('Saved to library.')
    } catch (e) {
      fail(e)
    }
  }
  async function importFile(f: File, dest = 1) {
    try {
      check(f.size <= 16000000, 'Import a file smaller than 16 MB.')
      const raw = await f.text()
      const p = readPlan(f.name, raw)
      if (u.owner === 'session' || u.busy) return
      pick(p, dest)
    } catch (e) {
      fail(e)
    }
  }
  function exportPlan(format: string) {
    try {
      validate(plan)
      check(compatible(plan, model), 'Check the selected device.')
      if (format === 'project')
        return exportFile(plan.title + '.pulse.json', JSON.stringify(plan, null, 2))
      const result = compile(plan, limits, model)
      if (result.exercises)
        return exportFile(plan.title + '.exercises.json', JSON.stringify(result))
      if (format === 'csv')
        return exportFile(
          plan.title + '.csv',
          result.actions.map((a) => a.at + ',' + a.pos).join('\n') + '\n',
        )
      exportFile(
        plan.title + '.funscript',
        JSON.stringify({ version: '1.0', inverted: false, range: 100, ...result }),
      )
    } catch (e) {
      fail(e)
    }
  }
  function switchModel(m: Model) {
    if (deviceLocked || device) return
    if (m === model) return
    drafts.current[model] = plan
    clear()
    setPlan(drafts.current[m] ?? starterPlans(m, limitsFor(data, m))[0])
    setPumpTarget(0)
    setModel(m)
  }
  async function connect(token: string, keep: boolean) {
    if (deviceLocked || device) return
    u.queued = true
    mark(true)
    try {
      const d = await api.link(model, token.trim(), keep)
      clear()
      setPumpTarget(0)
      u.live = true
      observe(d)
      setUsingSavedToken(keep || !token.trim())
      if (keep) setRemembered((old) => [...new Set([...old, model])])
      bookmark.current = null
      if (!data.uploadNoticeShown) patch({ uploadNoticeShown: true })
      note(
        'Connected. ' +
          (data.confirmEveryStart
            ? 'Confirm every live start. '
            : 'Confirm the first live start. ') +
          (data.uploadNoticeShown
            ? ''
            : 'Autoblow stores uploaded scripts for 9 days. Videos stay local.'),
      )
    } catch (e) {
      fail(e)
    } finally {
      u.queued = false
      mark(false)
    }
  }
  async function disconnect() {
    if (u.owner && !(await stop())) return
    mark(true)
    try {
      await api.unlink()
      clear()
      setPumpTarget(0)
      bookmark.current = null
      u.live = false
      setUsingSavedToken(false)
      setDevice(null)
      setWarning('')
      note('Returned to simulation.')
    } catch (e) {
      fail(e)
    } finally {
      mark(false)
    }
  }
  async function forget() {
    if (u.busy || !remembered.includes(model)) return
    try {
      await api.forget(model)
      setRemembered((old) => old.filter((m) => m !== model))
      setUsingSavedToken(false)
      note('Saved token removed from this PC.')
    } catch (error) {
      fail(error)
    }
  }
  const now = owner ?? (paused === 'media' && !clip ? null : paused)
  // Keep a playing or paused video intact while browsing. A separate Studio
  // or Manual Drive run keeps its stop shortcut even when viewing the player.
  const mediaShortcuts = !otherPairMode && (now === 'media' || (inMedia && !owner))
  useLayoutEffect(() => api.mediaShortcuts(mediaShortcuts), [mediaShortcuts])
  const action = useRef({ shortcut, stop, release, deviceButton, mediaShortcuts })
  action.current = { shortcut, stop, release, deviceButton, mediaShortcuts }
  useEffect(() => {
    api
      .load()
      .then(({ data, remembered }) => {
        if (data) {
          setData(data)
          setPlan(starterPlans('ultra', limitsFor(data, 'ultra'))[0])
        }
        setRemembered(remembered)
        setReady(true)
      })
      .catch(fail)
    api.heartbeat()
    const ping = setInterval(() => api.heartbeat(), 1000)
    api.listen((type, d, message) => {
      if (!u.live || !observe(d)) return
      if (type === 'button-pausing' || type === 'button-resume') {
        action.current.deviceButton(type === 'button-pausing')
        return
      }
      if (type === 'handoff') {
        action.current.release(u.owner === 'autopilot')
        return
      }
      if (type === 'stopped' || type === 'warning') {
        action.current.release(u.owner === 'autopilot')
        if (!u.stop) {
          ++u.epoch
          mark(false)
        }
        setWarning(type === 'warning' ? message || 'Check physical controls.' : '')
      }
      if (message && type !== 'warning' && !u.stop) note(message)
    })
    function key(e: KeyboardEvent) {
      if (e.repeat) return
      if (e.key === 'Escape') {
        if (!action.current.mediaShortcuts) void action.current.stop()
        show('')
        return
      }
      if (
        e.code === 'Space' &&
        !e.ctrlKey &&
        !e.altKey &&
        !document.querySelector('dialog[open]') &&
        !(e.target as Element).closest('input,select,textarea,button')
      ) {
        e.preventDefault()
        void action.current.shortcut()
      }
    }
    window.addEventListener('keydown', key)
    return () => {
      clearInterval(ping)
      window.removeEventListener('keydown', key)
    }
  }, [])
  useEffect(() => {
    if (ready) api.save(data).catch(fail)
  }, [data, ready])
  useEffect(() => {
    if (!owner) return
    const tick = setInterval(() => {
      if (u.owner !== owner || u.seeking) return
      const video = media.current
      const end =
        owner === 'autopilot'
          ? pilot.end || Infinity
          : owner === 'drive'
            ? applied?.seconds
              ? applied.seconds * 1000
              : Infinity
            : owner === 'media'
              ? mediaEnd
              : sessionEnd
      const elapsed =
        owner === 'media' && video ? video.currentTime * 1000 : u.base + performance.now() - u.stamp
      setTime(owner, Math.min(end, elapsed))
      if (elapsed >= end || (owner === 'media' && video?.ended)) void action.current.stop()
    }, 70)
    return () => clearInterval(tick)
  }, [owner, applied?.seconds, mediaEnd, sessionEnd, pilot.end])
  const nowAt =
    now === 'autopilot'
      ? pilot.at
      : now === 'media'
        ? playlist.at
        : now === 'drive'
          ? driveAt
          : sessionAt
  const nowEnd =
    now === 'autopilot'
      ? pilot.end
      : now === 'media'
        ? mediaEnd
        : now === 'drive'
          ? (applied?.seconds ?? 0) * 1000
          : sessionEnd
  const nowTitle =
    now === 'autopilot'
      ? pilot.view.override
        ? 'Finisher'
        : pilot.hidden
          ? 'Autopilot'
          : pilot.view.block.name
      : now === 'drive'
        ? 'Manual Drive'
        : now === 'media'
          ? (clip?.name ?? 'Media Center')
          : plan.title
  const nowPage = now === 'autopilot' ? 7 : now === 'drive' ? 6 : now === 'media' ? 3 : 1
  return {
    page,
    pilot,
    startPilot,
    pilotAvailable,
    pilotBlocked,
    triggerPilot,
    changePilotValves,
    pulsing,
    mutedPulses: pilot.active && mutedPulses,
    mutePulses,
    balance,
    balanceState,
    liveGlide,
    go,
    pairSetup,
    canOpenPair,
    openPairSetup,
    plan,
    data,
    patch,
    device,
    model,
    pump,
    switchModel,
    limits,
    adjust,
    remembered,
    usingSavedToken,
    ready,
    at: sessionAt,
    playing,
    pair,
    pairedProject,
    busy: busy || pair.engaged,
    starting: busy,
    locked,
    prepared,
    toast,
    note,
    fail,
    warning,
    dialog,
    show,
    connect,
    disconnect,
    forget,
    play,
    stop,
    seek,
    list,
    starters,
    pick,
    save,
    update,
    exportPlan,
    importFile,
    favorite,
    owner,
    now,
    nowAt,
    nowEnd,
    nowTitle,
    nowPage,
    driveAt,
    drivePlaying,
    pumpTarget,
    setPumpTarget,
    mediaPlaying,
    mediaEnd,
    mediaModel,
    mediaBusy,
    otherPairMode,
    mediaLocked,
    deviceLocked,
    updating,
    mediaLimits,
    mediaOptions,
    setMediaOptions,
    original,
    mediaPrepared,
    seekMedia,
    applied,
    drive,
    playlist,
    reason: prepared.issue,
    liveSeek,
    manualOnly,
    seeking,
    interrupted,
    mediaShortcuts,
    inMedia,
  }
}
export type Deck = ReturnType<typeof useDeck>
