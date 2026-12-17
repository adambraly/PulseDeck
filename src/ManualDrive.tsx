import { useState, useEffect, useRef } from 'react'
import { Gauge, Timer, MoveHorizontal, Play, Square, ChevronRight } from 'lucide-react'
import { DeviceArt } from './visuals.tsx'
import { Range, Dual, Switch } from './ui.tsx'
import { models, clamp, clock, type Drive } from './engine.ts'
import type { Deck } from './useDeck.ts'

export function ManualDrive({ d }: { d: Deck }) {
  const { limits: l, drivePlaying: playing, device, applied, model } = d
  const ultra = model === 'ultra',
    min = ultra ? 1 : 5
  const [settings, edit] = useState<Drive>({
    speed: Math.min(20, l.speed),
    low: l.low,
    high: l.high,
    seconds: 0,
  })
  const { speed, low, high, seconds } = settings
  const locked = d.busy || !!d.warning
  const change = (patch: Partial<Drive>) => edit({ ...settings, ...patch })
  const current = playing && applied ? applied : settings
  const diff =
    playing && applied && (applied.low !== low || applied.high !== high || applied.speed !== speed)
  const [duration, setDuration] = useState(30)
  const [drag, stage] = useState(false)
  // Coalesce drag samples and serialize writes. Never start a run on a slider event.
  const latest = useRef({ settings, send: d.drive })
  latest.current = { settings, send: d.drive }
  const pending = !!diff && !d.updating && !locked
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(
      () => void latest.current.send(latest.current.settings, true),
      drag ? 220 : 95,
    )
    return () => clearTimeout(timer)
  }, [pending, drag])
  const width = l.high - l.low
  const band = Math.max(10, Math.round(width * 0.5))
  function choose(start: number) {
    change({ low: start, high: start + band })
  }
  if (d.pump)
    return (
      <div className="panel stack">
        <DeviceArt model={model} />
        <h2>Pressure control</h2>
        <p>
          VacuPump uses pressure holds and releases. Manual Drive is available for the Ultra and
          VacuGlide 2.
        </p>
        <button className="primary fit" onClick={() => d.go(1)}>
          Open pressure editor <ChevronRight />
        </button>
      </div>
    )
  return (
    <div className="stack">
      <section className="panel drive-heading">
        <DeviceArt model={model} />
        <div className="stack">
          <small className="eyebrow">
            {playing ? (device ? 'Running' : 'Simulating') : 'Ready'} · {models[model]}
          </small>
          <div className="drive-values">
            <strong>{current.speed}%</strong> speed{' '}
            {ultra && (
              <>
                <span />
                <strong>
                  {current.low}–{current.high}%
                </strong>{' '}
                travel
              </>
            )}
          </div>
        </div>
      </section>
      <div className="split">
        <section
          className="panel stack"
          onPointerDown={() => stage(true)}
          onPointerUp={() => stage(false)}
          onPointerCancel={() => stage(false)}
        >
          <h2>
            <Gauge />
            Movement
          </h2>
          {l.speed < min ? (
            <p>Raise your speed limit to at least {min}% in Settings for this model.</p>
          ) : (
            <Range
              name="Motor speed"
              min={min}
              max={l.speed}
              value={speed}
              disabled={locked || l.speed === min}
              on={(speed) => change({ speed })}
            />
          )}
          {ultra && (
            <>
              <Dual
                low={low}
                high={high}
                disabled={locked}
                on={(a, b) =>
                  change({ low: clamp(a, l.low, l.high - 10), high: clamp(b, l.low + 10, l.high) })
                }
              />
              <div className="zones">
                <button disabled={locked} onClick={() => choose(l.low)}>
                  Low
                </button>
                <button
                  disabled={locked}
                  onClick={() => choose(l.low + Math.floor((width - band) / 2))}
                >
                  Middle
                </button>
                <button disabled={locked} onClick={() => choose(l.high - band)}>
                  High
                </button>
                <button disabled={locked} onClick={() => change({ low: l.low, high: l.high })}>
                  Full range
                </button>
              </div>
            </>
          )}
          <small>
            {playing ? (diff || d.updating ? 'Updating… ' : 'Live changes on. ') : ''}Uses your{' '}
            {l.speed}% speed limit
            {ultra ? ' and ' + l.low + '–' + l.high + '% allowed travel' : ''}. Adjust limits on
            Dashboard before starting.
          </small>
        </section>
        <section className="panel stack">
          <div className="apart">
            <h2>
              <Timer />
              Run timer
            </h2>
            <div className="row">
              <small>{seconds ? 'On' : 'Off'}</small>
              <Switch
                name="Run timer"
                disabled={locked || playing}
                checked={!!seconds}
                on={(b) => change({ seconds: b ? duration : 0 })}
              />
            </div>
          </div>
          <div className="run-display">
            <span className="countdown">
              {clock(
                seconds
                  ? playing
                    ? Math.ceil((seconds * 1000 - d.driveAt) / 1000) * 1000
                    : seconds * 1000
                  : playing
                    ? d.driveAt
                    : 0,
              )}
            </span>
            <small>
              {seconds ? 'remaining' : playing ? 'elapsed · no timer' : 'no time limit'}
            </small>
          </div>
          {seconds > 0 && (
            <Range
              name="Run duration"
              min={1}
              max={Math.min(300, l.minutes * 60)}
              unit=" sec"
              value={seconds}
              on={(seconds) => {
                setDuration(seconds)
                change({ seconds })
              }}
              disabled={locked || playing}
            />
          )}
          <p>
            {device
              ? (seconds
                  ? 'The computer requests a stop when the timer expires. '
                  : 'Runs until you stop it or start another mode. ') +
                'Keep power within reach. Network loss may prevent a stop.'
              : 'Simulation previews the controls without moving a device.'}
          </p>
          <div className="spacer" />
          <div className="row wrap">
            {playing ? (
              <button className="stop" onClick={() => void d.stop()}>
                <Square fill="currentColor" size={14} />
                End run
              </button>
            ) : (
              <button
                className="primary"
                disabled={locked || l.speed < min || d.seeking}
                onClick={() => void d.drive(settings)}
              >
                <Play fill="currentColor" />
                {device ? 'Start device' : 'Start simulation'}
              </button>
            )}
          </div>
        </section>
      </div>
      <div className="info">
        <MoveHorizontal />
        <p>
          Slider changes apply automatically during a run. Browsing other screens keeps the run
          active. Select Stop or start another mode to end it.
        </p>
      </div>
    </div>
  )
}
