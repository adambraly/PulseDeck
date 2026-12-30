import { useEffect, useMemo, useRef, useState } from 'react'
import type { Limits, MotorDrive, Saved } from './engine.ts'
import {
  advance,
  withGlide,
  pilotProgram,
  type PilotMode,
  fitPilot,
  leaveOverride,
  newCourse,
  openers,
  pilotLibrary,
  pilotCommand,
  pilotView,
  sameTarget,
  type Flight,
  type Opening,
  type PilotSettings,
  type PilotProfile,
} from './autopilot.ts'

function randomSeed() {
  return crypto.getRandomValues(new Uint32Array(1))[0]
}

// The scheduler belongs to the playback owner, independent of which page is open.
export function usePilot(
  data: Saved,
  limits: Limits,
  patch: (v: Partial<Saved>) => void,
  running: boolean,
  paused: boolean,
  blocked: boolean,
  send: (d: MotorDrive, glide?: number) => Promise<boolean>,
  mode: PilotMode,
  glideCap: number,
) {
  const [at, setAt] = useState(0)
  const [flight, setFlight] = useState<Flight | null>(null)
  const [preview, setPreview] = useState(() => newCourse(randomSeed()))
  const field = mode === 'paired' ? 'pairedPilot' : mode === 'glide' ? 'glidePilot' : 'autopilot'
  const savedLibrary = data[field]
  const library = useMemo(() => pilotLibrary(savedLibrary), [savedLibrary])
  const settings = useMemo(
    () => fitPilot(library?.current, limits, glideCap),
    [library, limits, glideCap],
  )
  const profiles = library?.profiles ?? []
  const hidden = !!library?.hidePreview
  const active = running || paused
  const course = active && flight ? flight : preview
  const time = active ? at : 0
  const end = settings.minutes * 60000
  const view = useMemo(
    () =>
      withGlide(
        pilotView(
          mode === 'glide' ? { ...settings, area: 'Full' } : settings,
          limits,
          course,
          time,
        ),
        mode,
        settings,
        course,
        time,
        end,
      ),
    [settings, limits, course, time, mode, end],
  )
  const current = running && flight ? flight.applied : view.target
  const waiting = running && !sameTarget(current, view.target)
  const [editing, setEditing] = useState(false)
  const buttonKey = useRef('')
  const key = JSON.stringify([settings, limits])

  function change(delta: Partial<PilotSettings>, saved: PilotProfile[] = profiles) {
    const current = fitPilot(
      {
        ...settings,
        ...delta,
        minutes: active ? settings.minutes : (delta.minutes ?? settings.minutes),
      },
      limits,
      glideCap,
    )
    if (
      active &&
      (current.cadence !== settings.cadence || current.direction !== settings.direction)
    )
      setFlight((f) => f && { ...f, pulseOrigin: time })
    patch({ [field]: { current, profiles: saved, hidePreview: hidden } })
  }
  function chooseOpening(opening: Opening) {
    if (active || blocked) return
    if (opening === 'Random') {
      const seed = randomSeed()
      const count = openers.length - 1
      // Avoid showing the same result twice when the user asks to reshuffle.
      const repeat =
        settings.opening === 'Random' && openers[1 + (seed % count)] === view.block.name
      setPreview(newCourse(repeat ? seed + 1 : seed))
    }
    change({ opening })
  }
  function togglePreview() {
    // This preference is visual only. Keep it out of profiles and the resume key.
    patch({ [field]: { current: settings, profiles, hidePreview: !hidden } })
  }
  function commandFor(target: Flight['applied'], seconds: number): MotorDrive {
    return mode === 'glide'
      ? { speed: target.speed, low: 0, high: 100, glidePilot: pilotProgram(settings), seconds }
      : pilotCommand(target, seconds)
  }
  function prepare() {
    const time = paused ? at : 0
    const seconds = end ? Math.ceil((end - time) / 1000) : 0
    const command = commandFor(view.target, seconds)
    return { command, time, initial: { ...course, seconds, applied: view.target } }
  }
  function started(initial: Flight) {
    setFlight(initial)
    // Prepare a fresh draw for the next start even if this run hands off
    // directly to another playback mode. The active flight keeps its seed.
    if (!paused) setPreview(newCourse(randomSeed()))
    buttonKey.current = ''
  }
  function reset() {
    setFlight(null)
    setAt(0)
    buttonKey.current = ''
  }
  function freeze(time: number) {
    setAt(time)
    setFlight((f) => f && leaveOverride(f, time))
    buttonKey.current = key
  }
  function skip() {
    if (!running || view.override || blocked) return
    setFlight((f) => f && advance(f, at))
  }
  function override() {
    if (!running || blocked) return
    setFlight(
      (f) => f && (f.overrideAt === undefined ? { ...f, overrideAt: at } : leaveOverride(f, at)),
    )
  }
  // Never enqueue a backlog after slow replies. Recompute the latest desired
  // target only after the preceding edit has been acknowledged.
  const latest = useRef({ send, flight, view })
  latest.current = { send, flight, view }
  const { low, high, speed, glideSpeed } = view.target
  useEffect(() => {
    if (!running || blocked || editing) return
    if (view.done) {
      setFlight((f) => f && advance(f, at))
      return
    }
    if (!waiting) return
    const timer = setTimeout(
      async () => {
        const { send, flight, view } = latest.current
        if (!flight || view.done || sameTarget(flight.applied, view.target)) return
        setEditing(true)
        try {
          if (await send(commandFor(view.target, flight.seconds), view.target.glideSpeed))
            setFlight((f) => f && { ...f, applied: view.target })
        } finally {
          setEditing(false)
        }
      },
      view.override ? 0 : 130,
    )
    return () => clearTimeout(timer)
  }, [running, blocked, editing, low, high, speed, glideSpeed, view.done, view.override, waiting])
  return {
    mode,
    glideCap,
    limits,
    settings,
    change,
    chooseOpening,
    hidden,
    togglePreview,
    profiles,
    running,
    paused,
    active,
    current,
    course,
    view,
    at: time,
    setAt,
    end,
    prepare,
    started,
    reset,
    freeze,
    skip,
    override,
    waiting: waiting || editing,
    buttonReady: buttonKey.current === key,
  }
}
