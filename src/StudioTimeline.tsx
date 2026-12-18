import { useMemo } from 'react'
import { clock, duration, locate, sample, models, type Plan } from './engine.ts'
import { directions, pulseStatus, ruleLabel, strokeName, valveWindows } from './glide.ts'
import { peakVacuum, vacuumLabel } from './pressure.ts'
import { peakSpeed, phaseLabel } from './profiles.ts'
import { accents, Graph } from './visuals.tsx'
import { Bar } from './dashboard.tsx'
import type { Deck } from './useDeck.ts'

const phaseNumber = (index: number) => String(index + 1).padStart(2, '0')
const percent = (ms: number, total: number) => (100 * ms) / total + '%'

function timingTracks(plan: Plan, issue: string) {
  const total = duration(plan) || 1
  const windows = issue ? [] : valveWindows(plan)
  return directions.map((side) => {
    const events = windows.filter((w) => w.side === side)
    const label = strokeName(side)
    return (
      <div className={'stroke-lane ' + side} key={side}>
        <strong>{label}</strong>
        <div
          className="stroke-marks"
          role="img"
          aria-label={
            label + (issue ? ' timing unavailable' : ' · ' + events.length + ' planned openings')
          }
        >
          {events.map((w) => (
            <i
              key={w.start}
              title={label + ' · ' + w.start / 1000 + '–' + w.end / 1000 + ' s'}
              style={{ left: percent(w.start, total), width: percent(w.end - w.start, total) }}
            />
          ))}
        </div>
        <span title={'Total ' + label + ' openings'}>{issue ? '—' : '× ' + events.length}</span>
      </div>
    )
  })
}

function TravelLane({ d, t }: { d: Deck; t: number }) {
  const { plan, limits, prepared } = d
  const total = duration(plan) || 1
  const actions = prepared.payload?.actions
  const active = locate(plan, t).index
  const position = actions && d.at + limits.offset >= 0 ? sample(actions, t).pos : undefined
  let start = 0
  return (
    <>
      <span>Travel</span>
      <div className="travel-lane" aria-label="Planned travel by phase">
        {plan.phases.map((p, i) => {
          const { low, high } = p.travel ?? limits
          const hold = p.shape === 'Break'
          const held = hold && actions ? sample(actions, start).pos : 0
          start += p.secs * 1000
          const region = hold ? 'Hold' : low + '–' + high + '%'
          return (
            <div
              className="travel-cell"
              key={i}
              style={{ flex: p.secs, color: hold ? '#b5b6c0' : accents[i % accents.length] }}
              title={'Phase ' + phaseNumber(i) + ' · ' + region}
            >
              {(!hold || actions) && (
                <i
                  style={{
                    bottom: (hold ? held : low) + '%',
                    height: hold ? '2px' : high - low + '%',
                  }}
                />
              )}
              {active !== i && (
                <span
                  style={{
                    bottom: hold ? '50%' : Math.max(18, Math.min(82, (low + high) / 2)) + '%',
                  }}
                >
                  {region}
                </span>
              )}
            </div>
          )
        })}
        {position !== undefined && (
          <i
            className="position-dot"
            title={'Planned position ' + Math.round(position) + '%'}
            style={{ left: percent(t, total), bottom: position + '%' }}
          />
        )}
      </div>
      <span className="travel-scale">
        <span>100%</span>
        <span>0%</span>
      </span>
    </>
  )
}

function MotorTimeline({ d, t }: { d: Deck; t: number }) {
  const { plan, limits, prepared } = d
  const { index, s, start } = locate(plan, t)
  const total = duration(plan) || 1
  const ultra = d.model === 'ultra'
  const unit = ultra ? 4 : 6
  const tracks = useMemo(
    () => (ultra ? null : timingTracks(plan, prepared.issue)),
    [ultra, plan, prepared.issue],
  )
  const seekable = !d.busy && !(d.device && d.playing) && !d.warning
  const color = accents[index % accents.length]
  const status = prepared.issue
    ? 'Check session settings'
    : t >= total
      ? 'End of session'
      : d.at + limits.offset < 0
        ? 'Waiting for offset'
        : s.valve
          ? strokeName(s.valve.side) + ' · ' + pulseStatus(s.secs, s.valve, t - start)
          : 'Both valves closed'
  const actions = prepared.payload?.actions
  const graph = useMemo(
    () => <Graph plan={plan} cap={limits.speed} speedTrack={actions} rateUnit={unit} />,
    [plan, limits.speed, actions, unit],
  )
  const now =
    actions && t < total && d.at + limits.offset >= 0
      ? Math.round(sample(actions, t).velocity / unit)
      : undefined
  const peak = peakSpeed(s, limits.speed)
  const speed =
    s.shape === 'Break'
      ? ultra
        ? 'Hold position'
        : 'Motor stopped'
      : s.shape + ' · ' + (now === undefined ? '' : now + '% planned / ') + peak + '% peak'
  let boundary = 0
  return (
    <div className={ultra ? 'glide-chart ultra-chart' : 'glide-chart'}>
      <div className="apart chart-summary">
        <div className="row">
          <strong style={{ color }}>Phase {phaseNumber(index)}</strong>
          <span className="truncate">
            {ultra ? s.name.replace(' · ' + s.shape.toLowerCase(), '') : s.name}
          </span>
          <small>{speed}</small>
        </div>
        {ultra ? (
          <small className="ultra-position">
            {actions && d.at + limits.offset >= 0
              ? 'Planned position ' + Math.round(sample(actions, t).pos) + '%'
              : 'Position unavailable'}
            {s.shape !== 'Break' &&
              ' · Travel ' +
                (s.travel?.low ?? limits.low) +
                '–' +
                (s.travel?.high ?? limits.high) +
                '%'}
          </small>
        ) : (
          <small className={'planned-valve ' + (s.valve?.side ?? '')}>Planned · {status}</small>
        )}
      </div>
      <div className="chart-grid">
        <span>Speed</span>
        {graph}
        <span title="Speed limit">{limits.speed}%</span>
        <span>Phase</span>
        <div className="phase-band" role="group" aria-label="Session phases">
          {plan.phases.map((p, i) => {
            const time = boundary
            boundary += p.secs * 1000
            const label =
              'Phase ' +
              phaseNumber(i) +
              ' · ' +
              p.name +
              ' · ' +
              clock(time) +
              '–' +
              clock(boundary)
            return (
              <button
                key={i}
                aria-label={label}
                aria-current={i === index ? 'step' : undefined}
                style={{
                  flex: p.secs,
                  color: p.shape === 'Break' ? '#b5b6c0' : accents[i % accents.length],
                }}
                title={label + (seekable ? ' · Jump to start' : ' · Pause before seeking')}
                disabled={!seekable}
                onClick={() => d.seek(time - limits.offset)}
              >
                <span>{phaseNumber(i)}</span>
              </button>
            )
          })}
        </div>
        <span>{plan.phases.length}</span>
        {ultra ? <TravelLane d={d} t={t} /> : tracks}
        <div className="chart-overlay" aria-hidden="true">
          <i
            className="phase-band-focus"
            style={{
              left: percent(start, total),
              width: percent(s.secs * 1000, total),
              background: color,
            }}
          />
          <i className="chart-playhead" style={{ left: percent(t, total) }} />
        </div>
      </div>
      <Bar d={d} />
      {ultra && (
        <small className="ultra-caption">
          Shaded bands show target travel. The dot follows the planned position, including
          transitions.
          {plan.ultraRules?.minSpeed !== undefined &&
            ' Speed target ' +
              (plan.ultraRules.minSpeed === plan.ultraRules.maxSpeed
                ? ''
                : plan.ultraRules.minSpeed + '–') +
              plan.ultraRules.maxSpeed +
              '%.'}
          {plan.ultraRules?.low !== undefined &&
            ' Travel limit ' + plan.ultraRules.low + '–' + plan.ultraRules.high + '%.'}
        </small>
      )}
      {plan.glideRules && (
        <small className="glide-limits">Prompt limits · {ruleLabel(plan.glideRules)}</small>
      )}
    </div>
  )
}

export function StudioTimeline({ d, t }: { d: Deck; t: number }) {
  const { plan, model } = d
  if (model !== 'pump' && !plan.points) return <MotorTimeline d={d} t={t} />
  const { s, index } = locate(plan, t)
  return (
    <>
      <div className="studio-readout">
        <div className="apart">
          <small>
            {models[model]} ·{' '}
            {plan.points
              ? 'Source positions'
              : d.pump
                ? 'Peak ' + vacuumLabel(peakVacuum(plan))
                : 'Speed · 0–' + d.limits.speed + '%'}
          </small>
          {!plan.points && (
            <strong>
              {d.playing ? 'Planned' : 'Preview'} · Phase {phaseNumber(index)} ·{' '}
              {phaseLabel(s, model, d.limits.speed)}
            </strong>
          )}
        </div>
      </div>
      <Graph plan={plan} at={t} cap={d.limits.speed} />
      <Bar d={d} />
    </>
  )
}
