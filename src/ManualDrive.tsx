import { useState, useEffect, useRef } from 'react'
import { Gauge, Timer, MoveHorizontal, Play, Square, Plus, Minus } from 'lucide-react'
import { DeviceArt } from './visuals.tsx'
import { Range, Dual, Switch } from './ui.tsx'
import { VacuumLimit } from './Pump.tsx'
import { manualCeiling, STEP_INHG, zone } from './pressure.ts'
import { models, clamp, clock, type Drive, type MotorDrive } from './engine.ts'
import type { Deck } from './useDeck.ts'

function VacuumTarget({ d, waiting }: { d: Deck; waiting: boolean }) {
  const ceiling = manualCeiling(d.limits.vacuum)
  const value = d.pumpTarget
  const locked = d.busy || !!d.warning || !!d.device?.releasing || ceiling === 0
  function choose(target: number) {
    if (locked) return
    const next = clamp(target, 0, ceiling)
    d.setPumpTarget(next)
    if (next === 0 && d.drivePlaying) void d.stop()
  }
  return (
    <section className={'panel stack hold-panel zone-' + zone(value)}>
      <div className="apart">
        <h2>
          <Gauge />
          Vacuum target
        </h2>
        <small>
          {d.device?.releasing
            ? 'Releasing…'
            : d.drivePlaying
              ? waiting
                ? 'Updating…'
                : d.device
                  ? 'Holding'
                  : 'Simulating'
              : 'Manual Drive'}
        </small>
      </div>
      <div className="hold-stepper">
        <button
          className="secondary"
          aria-label="Decrease vacuum target"
          disabled={locked || !value}
          onClick={() => choose(value - STEP_INHG)}
        >
          <Minus />
        </button>
        <span>
          <strong>{value.toFixed(1)}</strong> inHg
        </span>
        <button
          className="secondary"
          aria-label="Increase vacuum target"
          disabled={locked || value >= ceiling}
          onClick={() => choose(value + STEP_INHG)}
        >
          <Plus />
        </button>
      </div>
      <div className="range hold-control">
        <input
          type="range"
          min={0}
          step={STEP_INHG}
          max={ceiling || STEP_INHG}
          value={value}
          onChange={(e) => choose(e.currentTarget.valueAsNumber)}
          disabled={locked}
          aria-label="Vacuum target"
          aria-valuetext={value.toFixed(1) + ' inHg'}
          style={{ '--p': (ceiling ? (value / ceiling) * 100 : 0) + '%' } as React.CSSProperties}
        />
        <div className="apart">
          <small>0 · Release</small>
          <small>{ceiling.toFixed(1)} inHg</small>
        </div>
      </div>
      <p>
        {!ceiling
          ? 'Set a vacuum limit below to enable the target.'
          : d.drivePlaying
            ? 'Changes apply automatically. Set the target to zero to release and end the hold.'
            : 'Choose a target in 0.5 inHg steps. The hold starts only when you press Start.'}
      </p>
      <VacuumLimit d={d} />
    </section>
  )
}

export function ManualDrive({ d }: { d: Deck }) {
  const { limits: l, drivePlaying: playing, device, applied, model } = d
  const ultra = model === 'ultra',
    min = ultra ? 1 : 5
  const [settings, edit] = useState<MotorDrive>({
    speed: Math.min(20, l.speed),
    low: l.low,
    high: l.high,
    seconds: 0,
  })
  const { speed, low, high, seconds } = settings
  const locked = d.busy || !!d.warning
  const change = (patch: Partial<MotorDrive>) => edit({ ...settings, ...patch })
  const current = playing && applied && 'speed' in applied ? applied : settings
  const command: Drive = d.pump ? { targetInHg: d.pumpTarget, seconds } : settings
  const diff =
    playing &&
    applied &&
    ('targetInHg' in applied
      ? d.pumpTarget > 0 && d.pumpTarget !== applied.targetInHg
      : applied.low !== low || applied.high !== high || applied.speed !== speed)
  const [duration, setDuration] = useState(30)
  const [drag, stage] = useState(false)
  // Coalesce drag samples and serialize writes. Never start a run on a slider event.
  const latest = useRef({ settings: command, send: d.drive })
  latest.current = { settings: command, send: d.drive }
  const pending = !!diff && !d.updating && !locked
  useEffect(() => {
    if (!pending) return
    const timer = setTimeout(
      () => void latest.current.send(latest.current.settings, true),
      d.pump ? 180 : drag ? 220 : 95,
    )
    return () => clearTimeout(timer)
  }, [pending, drag, d.pump, d.pumpTarget])
  const width = l.high - l.low
  const band = Math.max(10, Math.round(width * 0.5))
  function choose(start: number) {
    change({ low: start, high: start + band })
  }
  return (
    <div className="stack">
      {!d.pump && (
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
      )}
      <div className="split">
        {d.pump ? (
          <VacuumTarget d={d} waiting={!!diff || d.updating} />
        ) : (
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
                    change({
                      low: clamp(a, l.low, l.high - 10),
                      high: clamp(b, l.low + 10, l.high),
                    })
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
        )}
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
            {d.pump
              ? seconds
                ? 'When the timer ends, PulseDeck requests release and checks the sensor.'
                : 'The target stays active while you browse. Release it here or press Esc to stop.'
              : device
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
                {d.pump ? 'Release & stop' : 'End run'}
              </button>
            ) : (
              <button
                className="primary"
                disabled={
                  locked ||
                  (d.pump ? !d.pumpTarget || !!device?.releasing : l.speed < min) ||
                  d.seeking
                }
                onClick={() => void d.drive(command)}
              >
                <Play fill="currentColor" />
                {device ? (d.pump ? 'Start hold' : 'Start device') : 'Start simulation'}
              </button>
            )}
          </div>
        </section>
      </div>
      <div className="info">
        <MoveHorizontal />
        <p>
          {d.pump
            ? 'Stop requests zero vacuum before turning off the motor. Check the pump display. If release fails or you feel discomfort, use the emergency release button or the hose lever immediately.'
            : 'Slider changes apply automatically during a run. Browsing other screens keeps the run active. Select Stop or start another mode to end it.'}
        </p>
      </div>
    </div>
  )
}
