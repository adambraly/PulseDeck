import { useEffect, useMemo, useRef, useState } from 'react'
import type { PairProject } from './pairProject.ts'
import { type Device, type Saved, type Plan, type Limits } from './engine.ts'
import { valves, type Stroke } from './glide.ts'
import {
  initialPair,
  offline,
  pairLimits,
  pairCommands,
  type PairState,
  type PairTokens,
  type PairValues,
} from './paired.ts'

export type PairApi = {
  pairMedia: (
    plan: Plan,
    limits: Limits,
    at: number,
    videoMs: number,
    original: boolean,
  ) => Promise<PairState>
  pairMediaGlide: (action: 'start' | 'edit' | 'stop', speed: number) => Promise<PairState>
  pairMediaSeek: (at: number) => Promise<void>
  pairLogSetting: (enabled?: boolean) => Promise<boolean>
  openTimingFolder: () => Promise<void>
  pairNetworkSetting: (enabled?: boolean) => Promise<boolean>
  openNetworkFolder: () => Promise<void>
  pairLink: (tokens: PairTokens, remember: boolean) => Promise<PairState>
  pairStudio: (project: PairProject, at: number, resume: boolean) => Promise<PairState>
  pairPause: () => Promise<PairState>
  pairStart: (v: PairValues) => Promise<PairState>
  pairUnlink: () => Promise<void>
  pairEdit: (v: PairValues) => Promise<void>
  pairStroke: (side: Stroke | null) => Promise<void>
  pairListen: (fn: (state: PairState) => void) => void
}
export function usePair(
  data: Saved,
  single: Device | null,
  occupied: boolean,
  linked: (saved: Array<'ultra' | 'glide'>) => void,
  note: (m: string) => void,
  fail: (e: unknown) => void,
  videoPlaying: boolean,
  sandbox: ReturnType<typeof import('./useBalance.ts').useBalance>,
) {
  const api = window.pulse
  const limits = useMemo(() => pairLimits(data), [data.limits, data.glideLimits])
  const [values, setValues] = useState(() => initialPair(limits))
  const [state, setState] = useState<PairState | null>(null)
  const [trial, setTrial] = useState(false)
  const [sim, setSim] = useState(0)
  const [elapsed, setElapsed] = useState(0)
  const [pending, setPending] = useState(false)
  const [requesting, setRequesting] = useState(false)
  const [editing, setEditing] = useState(false)
  const [held, setHeld] = useState<Stroke | null>(null)
  const [logEnabled, setLogEnabled] = useState<boolean>()
  const [networkEnabled, setNetworkEnabled] = useState<boolean>()
  const [changingLog, setChangingLog] = useState(false)
  useEffect(() => {
    void api.pairLogSetting().then(setLogEnabled).catch(fail)
    void api.pairNetworkSetting().then(setNetworkEnabled).catch(fail)
  }, [])
  async function setLogging(value: boolean) {
    setChangingLog(true)
    try {
      setLogEnabled(await api.pairLogSetting(value))
      setNetworkEnabled(await api.pairNetworkSetting())
    } catch (error) {
      fail(error)
    } finally {
      setChangingLog(false)
    }
  }
  async function setNetwork(value: boolean) {
    setChangingLog(true)
    try {
      setNetworkEnabled(await api.pairNetworkSetting(value))
    } catch (error) {
      fail(error)
    } finally {
      setChangingLog(false)
    }
  }
  const openReports = () => void api.openNetworkFolder().catch(fail)
  const openLogs = () => void api.openTimingFolder().catch(fail)
  const lastPair = useRef<PairState | null>(null)
  const latest = useRef(-1)
  const receiving = useRef(false)
  const sequence = useRef(0)
  const sending = useRef(false)
  const holding = useRef<Stroke | null>(null)
  const renewal = useRef(0)
  const accept = (s: PairState) => {
    if (!receiving.current || s.sequence <= latest.current) return
    lastPair.current = s
    latest.current = s.sequence
    setState(s)
  }
  useEffect(() => {
    api.pairListen(accept)
  }, [])
  const live = !!state
  const studio = state?.studio
  const studioBusy = requesting || !!studio
  const paused = !!studio && state?.phase === 'paused'
  const running = !!studio && state?.phase === 'running'
  const playing =
    !!sim || (!studio && !state?.media && !state?.values?.pilot && state?.phase === 'running')
  const fault = state?.phase === 'fault'
  const stopping = state?.phase === 'stopping'
  const engaged = live || trial || pending
  const mediaActive = engaged && videoPlaying
  const busy =
    studioBusy ||
    pending ||
    stopping ||
    state?.phase === 'starting' ||
    !!state?.media ||
    !!state?.values?.pilot ||
    (engaged && occupied)
  function simulate() {
    if (single || occupied || engaged) return false
    linked([])
    setTrial(true)
    return true
  }
  function endTrial() {
    if (!playing && !live && !busy) setTrial(false)
  }
  const since = sim || state?.since || 0
  const enabled =
    live &&
    state.ultra.events &&
    state.glide.events &&
    !offline(state.ultra) &&
    !offline(state.glide)
  const canLink = !occupied && !sim && !pending && !live && single?.model !== 'pump'
  const changed =
    !!state?.values &&
    (['ultra', 'glide', 'low', 'high'] as const).some((k) => values[k] !== state.values![k])
  const [mediaSpeed, selectSpeed] = useState(() => Math.min(20, limits.glide.speed))
  const [trialSpeed, setTrialSpeed] = useState(0)
  const [glideTask, setGlideTask] = useState<'start' | 'edit' | 'stop' | null>(null)
  const glideTicket = useRef(0)
  const speed = Math.min(mediaSpeed, limits.glide.speed)
  const applied = mediaActive ? (live ? (state.media?.glide ?? 0) : trialSpeed) : 0
  const adjusting = glideTask ?? state?.media?.adjusting
  const activeVideo = mediaActive && (live ? !!state.media && state.phase === 'running' : trial)
  const arm =
    !held &&
    !fault &&
    ((playing && !busy && !editing && !changed) ||
      (activeVideo && applied > 0 && speed === applied && !adjusting))
  useEffect(() => {
    if (!activeVideo) {
      ++glideTicket.current
      setGlideTask(null)
      setTrialSpeed(0)
    }
  }, [activeVideo])
  async function glideCommand(action: 'start' | 'edit' | 'stop') {
    if (!activeVideo || (action !== 'stop' && (adjusting || held || fault))) return
    if (action === 'stop') release()
    if (!live) {
      setTrialSpeed(action === 'stop' ? 0 : speed)
      return
    }
    const ticket = ++glideTicket.current
    setGlideTask(action)
    try {
      const result = await api.pairMediaGlide(action, action === 'stop' ? 0 : speed)
      if (ticket === glideTicket.current) accept(result)
    } catch (err) {
      if (ticket === glideTicket.current) {
        if (action === 'edit') selectSpeed(applied)
        fail(err)
      }
    } finally {
      if (ticket === glideTicket.current) setGlideTask(null)
    }
  }
  useEffect(() => {
    if (!activeVideo || !applied || applied === speed || adjusting || held || fault) return
    if (!live) {
      setTrialSpeed(speed)
      return
    }
    const id = window.setTimeout(() => void glideCommand('edit'), 150)
    return () => window.clearTimeout(id)
  }, [activeVideo, applied, speed, adjusting, held, fault, live])
  const remote = {
    speed,
    selectSpeed,
    applied,
    adjusting,
    activeVideo,
    start: () => void glideCommand('start'),
    stop: () => void glideCommand('stop'),
  }
  async function playMedia(plan: Plan, limits: Limits, at: number, end: number, original: boolean) {
    const result = await api.pairMedia(plan, limits, at, end, original)
    accept(result)
    if (!lastPair.current?.media || lastPair.current.phase !== 'running')
      throw Error('Video start interrupted.')
  }
  const block = occupied || (!!single && !live)
  const message = state?.message || ''
  function release() {
    if (!holding.current) return
    holding.current = null
    clearInterval(renewal.current)
    if (live) void api.pairStroke(null).catch(fail)
    else {
      sandbox.cancel()
      setHeld(null)
    }
  }
  function hold(side: Stroke) {
    if (!arm || holding.current) return
    holding.current = side
    setHeld(side)
    if (!live) {
      const finish = () => {
        holding.current = null
        setHeld(null)
      }
      if (!sandbox.simulate(side, 0, 'hold', finish)) finish()
    }
    if (live) {
      renewal.current = window.setInterval(() => api.strokeHeld(), 300)
      void api
        .pairStroke(side)
        .catch(fail)
        .finally(() => {
          holding.current = null
          clearInterval(renewal.current)
          setHeld(null)
        })
    }
  }
  useEffect(() => {
    if (!playing && !activeVideo) release()
    window.addEventListener('blur', release)
    return () => {
      window.removeEventListener('blur', release)
      release()
    }
  }, [playing, live, activeVideo])
  useEffect(() => {
    if (!since) {
      setElapsed(0)
      return
    }
    const tick = () => {
      const time = Math.max(0, Date.now() - since)
      setElapsed(time)
      if (sim && values.seconds && time >= values.seconds * 1000) {
        setSim(0)
        note('Paired simulation finished.')
      }
    }
    tick()
    const timer = setInterval(tick, 150)
    return () => clearInterval(timer)
  }, [since, sim, values.seconds])
  useEffect(() => {
    if (playing || busy) return
    setValues((old) => ({
      ...old,
      ultra: Math.min(old.ultra, limits.ultra.speed),
      glide: Math.min(old.glide, limits.glide.speed),
      low: limits.ultra.low,
      high: limits.ultra.high,
      seconds: Math.min(old.seconds, limits.ultra.minutes * 60, limits.glide.minutes * 60),
    }))
  }, [limits])
  useEffect(() => {
    if (!live || !playing || !changed || busy || held || editing) return
    const timer = setTimeout(() => {
      if (sending.current || holding.current) return
      sending.current = true
      setEditing(true)
      api
        .pairEdit(values)
        .catch(async (e) => {
          fail(e)
          await api.stop().catch(fail)
        })
        .finally(() => {
          sending.current = false
          setEditing(false)
        })
    }, 150)
    return () => clearTimeout(timer)
  }, [values, live, playing, changed, busy, held, editing])
  async function link(tokens: PairTokens, remember: boolean) {
    if (!canLink) return false
    setPending(true)
    latest.current = -1
    receiving.current = true
    try {
      const result = await api.pairLink(tokens, remember)
      linked(
        remember
          ? (['ultra', 'glide'] as const).filter((m) => single?.model !== m && !!tokens[m].trim())
          : [],
      )
      setTrial(false)
      accept(result)
      note('Both devices connected. Motors are idle.')
      return true
    } catch (e) {
      receiving.current = false
      setState(null)
      fail(e)
      return false
    } finally {
      setPending(false)
    }
  }
  async function unlink() {
    if (!live || busy || playing || fault) return
    setPending(true)
    try {
      await api.pairUnlink()
      receiving.current = false
      setState(null)
      note('Pair disconnected. Back in simulation.')
    } catch (e) {
      fail(e)
    } finally {
      setPending(false)
    }
  }
  async function stop() {
    ++sequence.current
    release()
    if (!live) {
      setSim(0)
      return true
    }
    try {
      await api.stop()
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }
  async function playStudio(project: PairProject, at: number) {
    if (
      !live ||
      !enabled ||
      occupied ||
      requesting ||
      playing ||
      fault ||
      pending ||
      stopping ||
      (studio && !paused)
    )
      return
    setRequesting(true)
    note('')
    try {
      accept(await api.pairStudio(project, Math.floor(at), paused))
    } catch (e) {
      fail(e)
    } finally {
      setRequesting(false)
    }
  }
  async function pauseStudio() {
    if (!running || requesting) return
    setRequesting(true)
    try {
      accept(await api.pairPause())
    } catch (e) {
      fail(e)
    } finally {
      setRequesting(false)
    }
  }
  async function start() {
    if ((!live && !trial) || block || busy || playing || fault || (live && !enabled)) return
    const ticket = ++sequence.current
    try {
      pairCommands(values, limits)
      if (!live) {
        setSim(Date.now())
        return
      }
      setPending(true)
      const result = await api.pairStart(values)
      if (ticket === sequence.current) accept(result)
    } catch (e) {
      fail(e)
    } finally {
      setPending(false)
    }
  }
  async function pilotDrive(values: PairValues, start: boolean) {
    if (!values.pilot || !engaged || fault) throw Error('Autopilot unavailable.')
    pairCommands(values, limits)
    if (trial) return
    if (!live || !enabled) throw Error('Check both device connections.')
    if (start) {
      accept(await api.pairStart(values))
      if (!lastPair.current?.values?.pilot || lastPair.current.phase !== 'running')
        throw Error('Paired start interrupted.')
    } else await api.pairEdit(values)
  }
  function change(patch: Partial<PairValues>) {
    if (busy || held || fault) return
    setValues((old) => ({ ...old, ...patch }))
  }
  return {
    state,
    remote,
    playMedia,
    pilotDrive,
    mediaActive,
    logEnabled,
    setLogging,
    changingLog,
    openLogs,
    openReports,
    networkEnabled,
    setNetwork,
    studio,
    studioBusy,
    requesting,
    paused,
    running,
    playStudio,
    pauseStudio,
    live,
    trial,
    simulate,
    endTrial,
    sim: !!sim,
    elapsed,
    playing,
    fault,
    stopping,
    busy,
    engaged,
    values,
    change,
    limits,
    canLink,
    link,
    unlink,
    stop,
    start,
    arm,
    hold,
    release,
    held,
    editing: editing || changed,
    block,
    enabled,
    message,
    valve: state ? valves(state.glide) : (held ?? 'closed'),
  }
}
