import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, Gauge, Wind } from 'lucide-react'
import type { Deck } from './useDeck.ts'
import {
  type PulseSetting,
  pulseLabel,
  pulses,
  strokeName,
  valveLabel,
  type Automation,
  type Stroke,
} from './glide.ts'

const levels: Automation[] = ['off', 'low', 'medium', 'high']
const directions: Stroke[] = ['minus', 'plus']
type Press = { side: Stroke; source: string; finish: () => void }

export function GlideRemote({
  d,
  speed,
  onSpeed,
  waiting,
  setAdjusting,
  transport,
}: {
  d: Deck
  speed: number
  onSpeed: (value: number) => void
  waiting: boolean
  setAdjusting: (value: boolean) => void
  transport: (setting?: PulseSetting) => ReactNode
}) {
  const [level, setLevel] = useState<Automation>('off')
  const [direction, setDirection] = useState<Stroke>('minus')
  const [pressed, setPressed] = useState<Press>()
  const current = useRef<Press | undefined>(undefined)
  const run = d.drivePlaying
  const [checking, setChecking] = useState(false)
  const locked = checking || d.busy || !!d.warning
  const visible = d.page === 6 && !d.dialog
  const ready = run && !locked && !waiting && !d.balanceState?.uncertain
  const live = !!d.device
  const timing = level === 'off' ? null : pulses[level]
  const program: PulseSetting | undefined = level === 'off' ? undefined : { level, side: direction }
  const limit = d.limits.speed
  const trigger = useRef<() => void>(() => {})

  function release(source?: string) {
    const held = current.current
    if (held && (!source || source === held.source)) held.finish()
  }
  async function select(next: Automation, side: Stroke) {
    if (locked || (next === level && side === direction)) return
    release('auto')
    setLevel('off')
    if (next !== 'off' && live && run) {
      setChecking(true)
      try {
        if (!(await window.pulse.automation({ level: next, side }))) return
      } catch (error) {
        d.fail(error)
        return
      } finally {
        setChecking(false)
      }
    }
    setDirection(side)
    setLevel(next)
  }
  function start(side: Stroke, source: string, program: Automation = 'off') {
    if (!ready || current.current || (source !== 'auto' && !visible)) return
    if (source !== 'auto') setLevel('off')
    let ended = false
    let timer: number | undefined
    function complete() {
      clearInterval(timer)
      if (current.current !== press) return
      current.current = undefined
      setPressed(undefined)
      setAdjusting(false)
    }
    const press: Press = {
      side,
      source,
      finish: () => {
        if (ended) return
        ended = true
        clearInterval(timer)
        if (live) void window.pulse.stroke(null).catch(d.fail)
        else {
          d.balance.cancel()
          complete()
        }
      },
    }
    current.current = press
    setPressed(press)
    setAdjusting(true)
    if (live) {
      // The main process times each pulse. A manual hold alone renews its lease.
      if (source !== 'auto') timer = window.setInterval(() => window.pulse.strokeHeld(), 300)
      void window.pulse
        .stroke(side, program)
        .catch((error) => {
          setLevel('off')
          d.fail(error)
        })
        .finally(complete)
    } else if (
      !d.balance.simulate(
        side,
        program === 'off' ? 0 : pulses[program].width,
        program === 'off' ? 'hold' : 'manual-pulse',
        complete,
      )
    )
      complete()
  }

  // Timed pulses belong to the running drive. A manual hold requires a
  // visible control so we never depend on receiving a lost pointer/key up.
  trigger.current = () => {
    if (level !== 'off') start(direction, 'auto', level)
  }
  useEffect(() => {
    if (!run || !timing || locked) return
    const timer = window.setInterval(() => trigger.current(), timing.interval)
    return () => clearInterval(timer)
  }, [run, timing, direction, locked])
  useEffect(() => {
    if (!run) {
      release()
      setLevel('off')
    }
    return () => release()
  }, [run])
  useEffect(() => {
    function releaseHold() {
      if (current.current?.source !== 'auto') release()
    }
    function visibility() {
      if (document.hidden) releaseHold()
    }
    if (!visible) releaseHold()
    window.addEventListener('blur', releaseHold)
    document.addEventListener('visibilitychange', visibility)
    return () => {
      window.removeEventListener('blur', releaseHold)
      document.removeEventListener('visibilitychange', visibility)
    }
  }, [visible])

  const status = d.warning
    ? 'Check device'
    : d.device
      ? valveLabel(d.device)
      : pressed
        ? 'Simulating ' + strokeName(pressed.side)
        : run
          ? 'Simulating'
          : 'Ready'
  return (
    <section className="panel glide-remote" aria-label="VacuGlide 2 remote">
      <div className="apart">
        <h2>
          <Gauge />
          Remote control
        </h2>
        <small role="status">{status}</small>
      </div>
      <div className="glide-speed">
        <input
          type="range"
          min={0}
          max={limit}
          step={1}
          value={speed}
          disabled={locked || !!pressed}
          aria-label="Motor speed"
          aria-orientation="vertical"
          aria-valuetext={speed ? speed + ' percent' : 'Stopped'}
          onChange={(e) => onSpeed(e.currentTarget.valueAsNumber)}
          style={{ '--speed': (speed / limit) * 100 + '%' } as React.CSSProperties}
        />
        <strong>Speed {speed}%</strong>
        <small>{waiting ? 'Updating…' : 'Limit ' + limit + '% · Slide to 0 to stop'}</small>
      </div>
      <details className="glide-automation">
        <summary>
          <Wind size={17} /> Vacuum automation
          <span>{level === 'off' ? 'Off' : (direction === 'plus' ? '+ ' : '− ') + level}</span>
          <ChevronDown size={15} />
        </summary>
        <div className="glide-presets" role="group" aria-label="Automation frequency">
          {levels.map((value) => (
            <button
              key={value}
              disabled={locked || (!!pressed && pressed.source !== 'auto')}
              aria-pressed={level === value}
              onClick={() => void select(value, direction)}
            >
              {value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
        </div>
        <div className="glide-direction">
          <small>Pulse direction</small>
          <div className="glide-presets" role="group" aria-label="Pulse direction">
            {directions.map((side) => (
              <button
                key={side}
                disabled={locked}
                aria-label={'Pulse ' + strokeName(side)}
                aria-pressed={side === direction}
                onClick={() => void select(level, side)}
              >
                {strokeName(side)}
              </button>
            ))}
          </div>
        </div>
        <small>
          {program
            ? pulseLabel(program) + ' while running.'
            : 'Choose a level to pulse the selected valve during a run.'}{' '}
          Pulses continue when you switch screens or apps. Holding a stroke button turns automation
          off. Timing is approximate.
        </small>
      </details>
      <div className="glide-hold" role="group" aria-label="Adjust stroke length">
        {directions.map((side) => (
          <button
            key={side}
            aria-pressed={pressed?.side === side}
            disabled={
              !ready ||
              !visible ||
              (!!pressed && (pressed.side !== side || pressed.source === 'auto'))
            }
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              if (e.button !== 0 || !e.isPrimary || current.current) return
              e.currentTarget.setPointerCapture(e.pointerId)
              start(side, 'pointer' + e.pointerId)
            }}
            onPointerUp={(e) => release('pointer' + e.pointerId)}
            onPointerCancel={(e) => release('pointer' + e.pointerId)}
            onLostPointerCapture={(e) => release('pointer' + e.pointerId)}
            onPointerMove={(e) => {
              if (e.buttons === 0) release('pointer' + e.pointerId)
            }}
            onKeyDown={(e) => {
              if (e.key === ' ' || e.key === 'Enter') {
                e.preventDefault()
                if (!e.repeat) start(side, 'key' + e.key)
              }
            }}
            onKeyUp={(e) => release('key' + e.key)}
            onBlur={() => {
              if (current.current?.side === side && current.current.source !== 'auto') release()
            }}
          >
            {strokeName(side)}
          </button>
        ))}
      </div>
      <small>
        {run
          ? 'Hold to adjust stroke length. Release to close the valve.'
          : 'Start a run to use the hold buttons.'}
      </small>
      {transport(program)}
    </section>
  )
}
