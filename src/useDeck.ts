import { manualCeiling, pumpSyncIssue } from './pressure.ts'
import { usePlaylist } from './usePlaylist.ts'
import { seekVideo, checkLength, blockReason, compilePlayback, readPlan } from './sync.ts'
import { useState, useRef, useEffect, useMemo } from 'react'
import {
  factory,
  defaults,
  compile,
  uid,
  validate,
  duration,
  clamp,
  check,
  type Saved,
  type Drive,
  validateDrive,
  type Plan,
  type Model,
  type Device,
  type Limits,
} from './engine.ts'
declare global {
  interface Window {
    pulse: {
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
      ) => Promise<Device>
      drive: (settings: Drive, limits?: Limits) => Promise<Device>
      seek: (at: number) => Promise<Device>
      companion: (
        file: File,
      ) => Promise<{ name: string; text: string } | { problem: string } | null>
      stop: () => Promise<Device | undefined>
      fullscreen: (enabled: boolean) => Promise<boolean>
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
]
const blank: Saved = {
  limits: defaults,
  plans: [],
  history: [],
  privateMode: true,
  favorites: [],
  reduce: false,
}
const api = window.pulse
export function exportFile(name: string, data: string) {
  const a = document.createElement('a')
  a.download = name.replace(/[\\/:*?"<>|]/g, '-')
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/octet-stream' }))
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
type Mode = 'session' | 'media' | 'drive'
export function useDeck() {
  const [page, navigate] = useState(0),
    [data, setData] = useState<Saved>(blank),
    [ready, setReady] = useState(false),
    [remembered, setRemembered] = useState<string[]>([])
  const [model, setModel] = useState<Model>('ultra'),
    [device, setDevice] = useState<Device | null>(null)
  const [plan, setPlan] = useState<Plan>(factory[0]),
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
  const pump = model === 'pump',
    limits = data.limits
  const list = [...data.plans, ...factory].filter((p) => !!p.pump === pump)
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
  const adjust = (next: Partial<Limits>) => {
    if (!playing && !drivePlaying && !(pump && mediaPlaying) && !busy && !warning) {
      if (next.vacuum !== undefined && pumpTarget > manualCeiling(next.vacuum)) setPumpTarget(0)
      patch({ limits: { ...limits, ...next } })
    }
  }
  const favorite = (id: string) =>
    patch({
      favorites: data.favorites.includes(id)
        ? data.favorites.filter((f) => f !== id)
        : [id, ...data.favorites],
    })
  const playlist = usePlaylist(pump, note)
  const { item: clip, media } = playlist
  const inMedia = page === 3
  const [driveAt, setDriveAt] = useState(0),
    [applied, setApplied] = useState<Drive>()
  const [updating, setUpdating] = useState(false),
    [seeking, setSeeking] = useState(false)
  const [paused, setPaused] = useState<Mode | null>(null)
  const mediaOptions = useMemo(
    () => data.mediaOptions ?? { custom: false, speed: 40, low: 15, high: 85 },
    [data.mediaOptions],
  )
  const setMediaOptions = (options: NonNullable<Saved['mediaOptions']>) => {
    if (!mediaLocked) patch({ mediaOptions: options })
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
      pump
        ? { ...limits, offset: playlist.offset }
        : {
            ...defaults,
            minutes: 120,
            offset: playlist.offset,
            speed: mediaOptions.custom ? mediaOptions.speed : 100,
            low: mediaOptions.custom ? mediaOptions.low : 0,
            high: mediaOptions.custom ? mediaOptions.high : 100,
          },
    [pump, limits, playlist.offset, mediaOptions],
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
    const issue = manualOnly ? pumpSyncIssue : blockReason(clip, pump)
    if (issue || !track) return { issue }
    try {
      return { payload: compilePlayback(track, mediaLimits, model, mediaEnd, original), issue: '' }
    } catch (e) {
      return { issue: (e as Error).message }
    }
  }, [clip, pump, track, mediaLimits, model, mediaEnd, original, manualOnly])
  const locked = playing || busy || !!warning
  const mediaLocked = mediaPlaying || busy || !!warning || playlist.loading
  const deviceLocked = !!owner || busy || !!warning || playlist.loading
  const liveSeek = !device || !pump
  const go = (next: number) => navigate(next)
  const mark = (b: boolean) => {
    u.busy = b
    setBusy(b)
  }
  function setTime(mode: Mode, t: number) {
    if (mode === u.owner) u.time = t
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
                { title: plan.title, ms, time: Date.now(), live: u.live },
                ...d.history,
              ].slice(0, 100),
            },
      )
    u.elapsed = 0
  }
  function clear() {
    record()
    setSessionAt(0)
    setPaused((p) => (p === 'session' ? null : p))
  }
  // The route is only a view. One owner drives the clock, stop path and hardware.
  function release(reset = false) {
    const old = u.owner
    if (!old) return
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
    u.stamp = performance.now()
    u.base = t
    u.owner = mode
    setTime(mode, t)
    setPaused(null)
    setOwner(mode)
  }
  async function stop(reset = true) {
    if (u.queued) return false
    const ticket = ++u.epoch
    const old = u.owner
    const needsStop = u.live && (u.busy || !!warning || !!old)
    if (old) release(reset)
    else if (reset) {
      const target = paused ?? (inMedia ? 'media' : page === 6 ? 'drive' : 'session')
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
        const stopped = await api.stop()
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
  async function drive(settings: Drive, update = false) {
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
  async function play(mode: 'session' | 'media' = 'session') {
    if (u.owner === mode) return stop(false)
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
      if (u.live) {
        const d = await api.start(
          isMedia ? track! : plan,
          isMedia ? mediaLimits : limits,
          start,
          isMedia ? mediaEnd : undefined,
          isMedia && original,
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
      if (u.live) {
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
  function interrupted(why: string) {
    if (u.owner === 'media' && !u.seeking) {
      void stop(false)
      note(why)
    }
  }
  function shortcut() {
    if (u.owner) return stop(u.owner === 'drive')
    if (page === 6) return note('Select Start in Manual Drive.')
    return play(inMedia ? 'media' : 'session')
  }
  function pick(p: Plan, dest = 0) {
    if (locked) return note('Stop playback before loading another session.')
    try {
      validate(p)
      check(!!p.pump === pump, 'Select the matching device type in Settings.')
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
    setTime('session', 0)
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
    if (pump !== (m === 'pump')) {
      clear()
      setPlan(m === 'pump' ? factory.at(-1)! : factory[0])
    }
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
      if (keep) setRemembered([...new Set([...remembered, model])])
      note('Connected. Each live start requires confirmation.')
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
      u.live = false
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
    await api.forget(model)
    setRemembered(remembered.filter((m) => m !== model))
    note('Saved credential removed.')
  }
  const action = useRef({ shortcut, stop, release })
  action.current = { shortcut, stop, release }
  useEffect(() => {
    api
      .load()
      .then(({ data, remembered }) => {
        if (data) setData(data)
        setRemembered(remembered)
        setReady(true)
      })
      .catch(fail)
    api.heartbeat()
    const ping = setInterval(() => api.heartbeat(), 1000)
    api.listen((type, d, message) => {
      if (!u.live || !observe(d)) return
      if (type === 'handoff') {
        action.current.release()
        return
      }
      if (type === 'stopped' || type === 'warning') {
        action.current.release()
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
        void action.current.stop()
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
        owner === 'drive'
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
  }, [owner, applied?.seconds, mediaEnd, sessionEnd])
  const now = owner ?? (paused === 'media' && !clip ? null : paused)
  const nowAt = now === 'media' ? playlist.at : now === 'drive' ? driveAt : sessionAt
  const nowEnd =
    now === 'media' ? mediaEnd : now === 'drive' ? (applied?.seconds ?? 0) * 1000 : sessionEnd
  const nowTitle =
    now === 'drive' ? 'Manual Drive' : now === 'media' ? (clip?.name ?? 'Media Center') : plan.title
  const nowPage = now === 'drive' ? 6 : now === 'media' ? 3 : 1
  return {
    page,
    go,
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
    ready,
    at: sessionAt,
    playing,
    busy,
    locked,
    prepared,
    toast,
    note,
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
    seeking,
    interrupted,
    inMedia,
  }
}
export type Deck = ReturnType<typeof useDeck>
