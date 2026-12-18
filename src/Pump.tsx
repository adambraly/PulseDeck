import { useState, useEffect } from 'react'
import { Gauge } from 'lucide-react'
import { locate } from './engine.ts'
import {
  fromInches,
  inches,
  legacyPressure,
  MAX_INHG,
  STEP_INHG,
  zone,
  peakVacuum,
  pressureReading,
  STALE_AFTER_MS,
  vacuumLabel,
} from './pressure.ts'
import type { Deck } from './useDeck.ts'

export function VacuumLimit({ d }: { d: Deck }) {
  const kpa = d.limits.vacuum
  const value = inches(kpa)
  const label = vacuumLabel(kpa)
  const saved = legacyPressure(kpa)
  return (
    <div className="vacuum-control">
      <label className="range">
        <span className="apart">
          <span>Vacuum limit</span>
          <b className={'zone-' + zone(value)}>
            {saved ? 'Saved · ' : ''}
            {label}
          </b>
        </span>
        <input
          type="range"
          aria-label="Vacuum limit"
          aria-valuetext={label}
          disabled={d.deviceLocked}
          min={0}
          max={MAX_INHG}
          step={saved ? 'any' : STEP_INHG}
          value={value}
          onKeyDown={(e) => {
            if (!saved) return
            const up = e.key === 'ArrowRight' || e.key === 'ArrowUp'
            if (!up && e.key !== 'ArrowLeft' && e.key !== 'ArrowDown') return
            e.preventDefault()
            const next =
              (up ? Math.ceil(value / STEP_INHG) : Math.floor(value / STEP_INHG)) * STEP_INHG
            d.adjust({ vacuum: fromInches(next) })
          }}
          onChange={(e) =>
            d.adjust({
              vacuum: fromInches(Math.round(e.currentTarget.valueAsNumber / STEP_INHG) * STEP_INHG),
            })
          }
        />
      </label>
      <div className="dial-bands" aria-label="Dial zones in inches of mercury">
        <span className="zone-green">0–6</span>
        <span className="zone-yellow">6.5–10</span>
        <span className="zone-red">10.5–17</span>
      </div>
    </div>
  )
}

// Keep a draft during decimal entry. Invalid entries block playback immediately.
export function HoldInput({
  index,
  level,
  on,
}: {
  index: number
  level: number
  on: (level: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <input
      type="number"
      aria-label={'Hold target ' + (index + 1) + ' inHg'}
      aria-invalid={!level}
      min={STEP_INHG}
      max={MAX_INHG}
      step={STEP_INHG}
      className={'zone-' + zone(inches(level))}
      title={
        legacyPressure(level)
          ? 'Saved pressure preserved. Edits use 0.5 inHg steps.'
          : 'Hold target in 0.5 inHg steps'
      }
      value={draft ?? (level ? inches(level).toFixed(legacyPressure(level) ? 2 : 1) : '')}
      onChange={(e) => {
        const field = e.currentTarget
        setDraft(field.value)
        on(
          field.value && field.validity.valid && Number.isInteger(field.valueAsNumber / STEP_INHG)
            ? fromInches(field.valueAsNumber)
            : 0,
        )
      }}
      onBlur={() => setDraft(null)}
    />
  )
}

export function PumpMeter({ d }: { d: Deck }) {
  const device = d.device
  const stamp = device?.pressureAt
  const [, refresh] = useState(0)
  // Idle screens do not have an animation clock. Expire an old sample even if
  // no further messages arrive from the main process.
  useEffect(() => {
    if (stamp === undefined) return
    const timer = window.setTimeout(
      () => refresh((n) => n + 1),
      Math.max(0, stamp + STALE_AFTER_MS - Date.now()) + 5,
    )
    return () => window.clearTimeout(timer)
  }, [stamp])
  const sensor = device ? pressureReading(device, Date.now()) : undefined
  const manual = d.drivePlaying || (!d.owner && d.page === 6) || !!device?.releasing
  const media = d.mediaPlaying || (!d.owner && d.inMedia)
  const idle = !d.owner && [2, 4, 5].includes(d.page)
  const plan = idle ? undefined : media ? d.playlist.item?.link?.plan : d.plan
  const at = Math.max(0, media ? d.playlist.at + d.mediaLimits.offset : d.at + d.limits.offset)
  const phase = plan?.pump && plan.phases.length ? locate(plan, at).s : undefined
  const preview = !phase
    ? idle
      ? 'Idle'
      : '—'
    : phase.shape === 'Hold'
      ? phase.level
        ? vacuumLabel(phase.level)
        : 'Unset'
      : 'Release'
  const peak = plan?.pump ? peakVacuum(plan) : undefined
  const manualTarget = d.pumpTarget.toFixed(1) + ' inHg'
  const applied =
    d.drivePlaying && d.applied && 'targetInHg' in d.applied
      ? d.applied.targetInHg.toFixed(1) + ' inHg'
      : 'Idle'
  return (
    <section className="pump-meter" aria-label="Vacuum monitor">
      <div className="pump-title">
        <Gauge size={20} />
        <div>
          <strong>VacuPump</strong>
          <small>{!sensor ? 'Simulation' : sensor.fresh ? 'Connected' : 'Check device'}</small>
        </div>
      </div>
      <div className="pump-measured">
        <small>Measured</small>
        <strong
          className={
            sensor?.fresh && device?.pressure !== undefined && device.pressure < 0
              ? 'zone-' + zone(inches(-device.pressure))
              : ''
          }
        >
          {sensor?.measured ?? '—'}
        </strong>
      </div>
      <div className="pump-target">
        <small>{device ? 'Device target' : 'Preview target'}</small>
        <strong>{sensor?.target ?? (manual ? applied : preview)}</strong>
      </div>
      <div>
        <small>
          {idle ? 'Playback' : manual ? 'Manual setting' : media ? 'Script peak' : 'Session peak'}
        </small>
        <strong
          className={
            manual ? 'zone-' + zone(d.pumpTarget) : peak ? 'zone-' + zone(inches(peak)) : ''
          }
        >
          {idle
            ? 'Idle'
            : manual
              ? device?.releasing
                ? 'Releasing…'
                : manualTarget
              : peak === undefined
                ? '—'
                : vacuumLabel(peak)}
        </strong>
      </div>
      <div className={'pump-limit zone-' + zone(inches(d.limits.vacuum))}>
        <small>Vacuum limit</small>
        <strong>{vacuumLabel(d.limits.vacuum)}</strong>
      </div>
    </section>
  )
}
