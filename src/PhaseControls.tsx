import { useState } from 'react'
import { Gauge, Wind, Repeat2 } from 'lucide-react'
import { regionBounds, type Region } from './recipes.ts'
import { clock, intensity, phase, uid, type Phase } from './engine.ts'
import { peakSpeed } from './profiles.ts'
import { pulseTiming, strokeName, valveLabel, type Stroke, type ValveTiming } from './glide.ts'
import { fromInches, vacuumLabel } from './pressure.ts'
import { HoldInput, VacuumLimit } from './Pump.tsx'
import type { Deck } from './useDeck.ts'
import { Dual, Range } from './ui.tsx'

type Row = { d: Deck; s: Phase; i: number; edit: (index: number, patch: Partial<Phase>) => void }
export function StudioLimits({ d }: { d: Deck }) {
  return (
    <div className={'studio-limits ' + d.model}>
      {d.pump ? (
        <VacuumLimit d={d} />
      ) : (
        <Range
          name="Speed limit"
          value={d.limits.speed}
          min={1}
          disabled={d.deviceLocked}
          on={(speed) => d.adjust({ speed })}
        />
      )}
      {d.model === 'ultra' && (
        <Dual
          low={d.limits.low}
          high={d.limits.high}
          disabled={d.deviceLocked}
          on={(low, high) => d.adjust({ low, high })}
        />
      )}
      {d.model === 'glide' && (
        <div className="stroke-key">
          <Wind size={17} />
          <span>Stroke − · More suction</span>
          <span>Stroke + · Less suction</span>
          <small>{d.device ? valveLabel(d.device) : 'Simulated valves'}</small>
        </div>
      )}
    </div>
  )
}

export function MotorOptions({ d, s, i, edit }: Row) {
  const n = i + 1,
    v = s.valve,
    off = s.shape === 'Break'
  const peak = peakSpeed(s, d.limits.speed)
  const timing = v ? pulseTiming(s.secs, v) : undefined
  const changeValve = (patch: Partial<ValveTiming>) => edit(i, { valve: { ...v!, ...patch } })
  return (
    <>
      <input
        type="number"
        aria-label={'Speed ' + n}
        disabled={off}
        min={0}
        max={d.limits.speed}
        step="any"
        title={
          s.fixedSpeed
            ? 'Peak speed as a percentage of full script speed'
            : 'Scales with the speed limit until edited'
        }
        value={peak}
        aria-invalid={peak > d.limits.speed}
        onFocus={(e) => e.target.select()}
        onChange={(e) =>
          edit(i, { level: Math.max(0, Math.min(100, Number(e.target.value))), fixedSpeed: true })
        }
      />
      {d.model === 'glide' ? (
        <>
          <select
            className={v ? 'valve-choice ' + v.side : ''}
            aria-label={'Valve ' + n}
            value={v?.side ?? 'closed'}
            disabled={off}
            onChange={(e) => {
              const side = e.target.value as Stroke | 'closed'
              edit(i, {
                valve:
                  side === 'closed'
                    ? undefined
                    : { openMs: 300, closedSecs: 0, delaySecs: 0, ...v, side },
              })
            }}
          >
            <option value="closed">Closed</option>
            <option value="minus">Stroke −</option>
            <option value="plus">Stroke +</option>
          </select>
          {v && (
            <div className={'valve-fields pulse-fields ' + v.side}>
              <label>
                First pulse (s)
                <input
                  aria-label={'Valve delay ' + n}
                  type="number"
                  min={0}
                  max={s.secs - 1}
                  value={v.delaySecs}
                  onChange={(e) => changeValve({ delaySecs: Number(e.target.value) })}
                />
              </label>
              <label>
                Open for (ms)
                <input
                  aria-label={'Valve open ' + n}
                  type="number"
                  min={1}
                  max={(s.secs - v.delaySecs) * 1000}
                  value={v.openMs || ''}
                  onChange={(e) => changeValve({ openMs: Number(e.target.value) })}
                />
              </label>
              <label>
                Closed gap (s)
                <input
                  aria-label={'Valve closed ' + n}
                  type="number"
                  min={0}
                  max={3600}
                  step="0.001"
                  value={v.closedSecs}
                  onChange={(e) => changeValve({ closedSecs: Number(e.target.value) })}
                />
              </label>
              <label>
                Max pulses
                <input
                  aria-label={'Pulse limit ' + n}
                  title="Leave blank for all complete pulses that fit. A zero gap always gives one pulse."
                  type="number"
                  min={1}
                  max={10000}
                  placeholder="Auto"
                  value={v.maxPulses ?? ''}
                  onChange={(e) =>
                    changeValve({
                      maxPulses: e.target.value === '' ? undefined : Number(e.target.value),
                    })
                  }
                />
              </label>
              <strong className="pulse-count">
                {timing ? strokeName(v.side) + ' × ' + timing.count : 'Check timing'}
              </strong>
              <span className="pulse-explanation">
                {timing?.explanation ??
                  'Check the delay, opening, gap and limit. Each pulse must fit inside the phase.'}
              </span>
            </div>
          )}
        </>
      ) : (
        <UltraTravel d={d} s={s} i={i} edit={edit} />
      )}
      {(s.dip || s.recovery) && (
        <div className="motion-details">
          {s.recovery && (
            <span>
              {s.shape === 'Heartbeat'
                ? 'Slower motion for ' + Math.round(100 * s.recovery) + '% of each pulse pair'
                : 'Ease off for the last ' + Number((s.secs * s.recovery).toFixed(1)) + ' s'}
              <button
                type="button"
                className="textbtn"
                aria-label={'Remove countdown from phase ' + n}
                onClick={() => edit(i, { recovery: undefined })}
              >
                Remove
              </button>
            </span>
          )}
          {s.dip && (
            <span>
              Brief slowdown at {Number((s.secs * s.dip).toFixed(1))} s
              <button
                type="button"
                className="textbtn"
                aria-label={'Remove slowdown from phase ' + n}
                onClick={() => edit(i, { dip: undefined })}
              >
                Remove
              </button>
            </span>
          )}
        </div>
      )}
    </>
  )
}

function UltraTravel({ d, s, i, edit }: Row) {
  const rules = d.plan.ultraRules
  const low = rules?.low ?? d.limits.low,
    high = rules?.high ?? d.limits.high
  const onHold = s.shape === 'Break'
  const n = i + 1
  const target = s.travel ?? { low, high }
  const bounds = (band: Region) =>
    regionBounds(band, { ...d.limits, low, high }, 0) ?? { low, high }
  const preset = (['low', 'middle', 'high'] as const).find(
    (key) => bounds(key).low === s.travel?.low && bounds(key).high === s.travel?.high,
  )
  const peak = peakSpeed(s, d.limits.speed)
  const min = Number(
    (
      Math.min(
        intensity(s, 0, rules?.minSpeed),
        intensity(s, 1, rules?.minSpeed),
        intensity(s, 1 / 12, rules?.minSpeed),
      ) * (s.fixedSpeed ? 1 : d.limits.speed / 100)
    ).toFixed(2),
  )
  const speeds =
    s.dip || s.recovery
      ? 'Peak target of ' + peak + '%'
      : min === peak
        ? 'Steady at ' + peak + '%'
        : s.shape === 'Rise'
          ? 'Builds from ' + min + '% toward ' + peak + '%'
          : s.shape === 'Fall'
            ? 'Slows from ' + peak + '% toward ' + min + '%'
            : (s.shape === 'Pulse' ? 'Switches' : 'Varies') +
              ' between ' +
              min +
              '% and ' +
              peak +
              '%'
  const bad =
    target.low < low ||
    target.high > high ||
    target.high - target.low < 10 ||
    target.low < d.limits.low ||
    target.high > d.limits.high
  return (
    <>
      <select
        aria-label={'Travel ' + n}
        value={onHold ? 'default' : !s.travel ? 'default' : (preset ?? 'custom')}
        disabled={onHold}
        onChange={(e) => {
          const key = e.target.value
          edit(i, {
            travel:
              key === 'default' && rules?.low === undefined
                ? undefined
                : key === 'default' || key === 'custom'
                  ? { low, high }
                  : bounds(key as Region),
          })
        }}
      >
        <option value="default">{onHold ? 'Hold' : 'Full range'}</option>
        <option value="low">Low</option>
        <option value="middle">Middle</option>
        <option value="high">High</option>
        <option value="custom">Custom</option>
      </select>
      {onHold ? (
        <small className="travel-hold">Hold the last position for {s.secs} s.</small>
      ) : (
        <div className="valve-fields travel-fields">
          <label>
            From (%)
            <input
              type="number"
              aria-label={'Travel start ' + n}
              min={low}
              max={target.high - 10}
              value={target.low}
              onChange={(e) => edit(i, { travel: { ...target, low: Number(e.target.value) } })}
            />
          </label>
          <label>
            To (%)
            <input
              type="number"
              aria-label={'Travel end ' + n}
              min={target.low + 10}
              max={high}
              value={target.high}
              onChange={(e) => edit(i, { travel: { ...target, high: Number(e.target.value) } })}
            />
          </label>
          <div className="travel-explanation">
            {bad ? (
              <span>
                Use a span of at least 10 points within {Math.max(low, d.limits.low)}–
                {Math.min(high, d.limits.high)}%.
              </span>
            ) : (
              <>
                <strong>
                  Travel {target.low}–{target.high}% · {target.high - target.low} points
                </strong>
                <span>
                  {speeds} over {s.secs} s.
                </span>
              </>
            )}
          </div>
        </div>
      )}
    </>
  )
}

export function PumpGenerator({ d }: { d: Deck }) {
  const [target, setTarget] = useState(fromInches(0.5))
  const [hold, setHold] = useState(5)
  const [rest, setRest] = useState(10)
  const [count, setCount] = useState(1)
  const over = !target || target > d.limits.vacuum
  const seconds = (hold + rest) * count
  const create = () =>
    d.pick(
      {
        id: uid(),
        pump: true,
        theme: 3,
        title: 'Pressure intervals',
        phases: Array.from({ length: count }, (_, i) => [
          phase('Hold ' + (i + 1), hold, target, 'Hold'),
          phase('Release ' + (i + 1), rest, 0, 'Break'),
        ]).flat(),
      },
      1,
    )
  return (
    <div className="stack">
      <section className="panel stack">
        <h2>
          <Repeat2 />
          VacuPump interval builder
        </h2>
        <p>
          Choose one hold and release cycle. The builder repeats those exact settings and ends with
          a release.
        </p>
        <VacuumLimit d={d} />
      </section>
      <div className="split">
        <section className="panel stack">
          <h2>
            <Gauge />
            Hold & release
          </h2>
          <label className="apart">
            Hold target (inHg)
            <HoldInput level={target} index={0} on={setTarget} />
          </label>
          <Range name="Hold time" value={hold} on={setHold} min={1} max={300} unit=" s" />
          <Range name="Release time" value={rest} on={setRest} min={1} max={300} unit=" s" />
          <Range name="Cycles" value={count} on={setCount} min={1} max={50} unit="" />
        </section>
        <section className="panel stack">
          <h2>
            {clock(seconds * 1000)} · {count} {count === 1 ? 'cycle' : 'cycles'}
          </h2>
          <strong>
            {vacuumLabel(target)} for {hold} s → Release for {rest} s
          </strong>
          <p>
            {over
              ? 'Choose a nonzero hold within the vacuum limit.'
              : seconds > d.limits.minutes * 60
                ? 'Shorten the routine or adjust the session limit.'
                : 'Review the routine in Session Studio before starting playback.'}
          </p>
          <div className="spacer" />
          <button
            className="primary"
            disabled={d.locked || over || seconds > d.limits.minutes * 60}
            onClick={create}
          >
            Open in studio
          </button>
        </section>
      </div>
    </div>
  )
}
