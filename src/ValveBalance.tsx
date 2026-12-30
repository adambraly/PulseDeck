import { useEffect, useRef, useState } from 'react'
import { Wind, ChevronDown, Settings2 } from 'lucide-react'
import type { Deck } from './useDeck.ts'
import {
  allowance,
  unitMs,
  limitRanges,
  type ValveLimits,
  type BalanceState,
} from './strokeBalance.ts'
import { strokeName, valves, type Stroke } from './glide.ts'
import { offline } from './paired.ts'
import './valves.css'

const signed = (n: number) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0')
export function BalanceStrip({ d, compact = false }: { d: Deck; compact?: boolean }) {
  const state = d.balanceState
  const solo = !d.pair.engaged && !d.pairSetup && !d.drivePlaying && (d.page !== 6 || !!d.owner)
  const autopilot = d.owner === 'autopilot' || (!d.owner && d.page === 7)
  const showBalance = solo && !(autopilot && d.pilot.settings.cadence === 'Off')
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!showBalance || !state || !(state.limits.gapMs || state.limits.perMinute)) return
    const timer = setInterval(() => refresh((v) => v + 1), 500)
    return () => clearInterval(timer)
  }, [state, showBalance])
  if (!state) return null
  const { count, ms, pending, uncertain, limits } = state
  const skipped =
    state.message && !pending && (state.skippedSolo ? showBalance : !solo || autopilot)
  const reveal = (field: keyof ValveLimits | 'reset' | 'limits') => {
    d.balance.setTarget({ field })
    if (d.page !== 5) d.go(5)
  }
  const warning = (uncertain || skipped) && (
    <button
      className="vb-review"
      type="button"
      onClick={() => reveal(uncertain ? 'reset' : (state.blockedBy ?? 'limits'))}
    >
      <Wind size={16} />
      <span>
        {uncertain ? 'Valve command unconfirmed. Stroke − and Stroke + locked.' : state.message}
      </span>
      <b>{uncertain ? 'Review reset' : 'Review limits'} →</b>
    </button>
  )
  if (uncertain || !showBalance)
    return warning ? (
      <div className={'vb-strip vb-warning' + (compact ? ' compact' : '')} role="status">
        {warning}
      </div>
    ) : null
  const side = (s: Stroke) => {
    const a = allowance(state, s)
    return (
      <span
        key={s}
        className={'vb-' + s}
        title={a.reason || 'Up to ' + a.room + ' ms available for one opening'}
      >
        {strokeName(s)} <b>{limits[s]}</b>
        {!pending
          ? a.reason
            ? ' · ' + a.reason
            : !compact
              ? ' · up to ' + a.room + ' ms'
              : ''
          : ''}
      </span>
    )
  }
  return (
    <div className={'vb-strip' + (compact ? ' compact' : '')} role="status">
      <b>
        <Wind size={16} />
        {compact ? 'Balance' : d.liveGlide ? 'Auto balance' : 'Simulated auto balance'}
      </b>
      <strong>
        {signed(count)} <i /> {signed(ms)} ms
      </strong>
      {side('minus')}
      {side('plus')}
      {!skipped && !compact && d.page !== 5 && (
        <button
          className="textbtn"
          title="Edit stroke limits in Settings"
          onClick={() => reveal('limits')}
        >
          <Settings2 size={14} />
          Limits
        </button>
      )}
      {warning}
      {pending && <small className="vb-status">{strokeName(pending)} requested</small>}
    </div>
  )
}
export function ValveSettings({ d }: { d: Deck }) {
  const state = d.balanceState
  if (!state || !d.balance.real) return null
  return <ValveEditor d={d} state={state} key={JSON.stringify(state.limits) + d.liveGlide} />
}
function ValveEditor({ d, state }: { d: Deck; state: BalanceState }) {
  const details = useRef<HTMLDetailsElement>(null)
  const { target, setTarget } = d.balance
  useEffect(() => {
    if (!target || !details.current) return
    details.current.open = true
    // Wait until the route's normal scroll-to-top has run, including fullscreen exit.
    const frame = requestAnimationFrame(() => {
      const el = details.current?.querySelector<HTMLElement>('[data-valve="' + target.field + '"]')
      if (el) {
        const focus = el.matches(':disabled') ? details.current : el
        focus?.focus({ preventScroll: true })
        el.scrollIntoView({ block: 'center' })
        el.animate(
          [
            { boxShadow: '0 0 0 3px #ffb688', offset: 0 },
            { boxShadow: '0 0 0 3px #ffb688', offset: 0.8 },
            { boxShadow: '0 0 0 3px transparent' },
          ],
          4000,
        )
      }
      setTarget(undefined)
    })
    return () => cancelAnimationFrame(frame)
  }, [target, setTarget])
  const [draft, set] = useState(state.limits)
  const [confirm, ask] = useState(false)
  const locked = !!(
    d.balance.pending ||
    d.owner ||
    d.starting ||
    d.warning ||
    d.pair.busy ||
    d.pair.playing ||
    d.pair.fault ||
    d.pairedProject.playing ||
    state.pending
  )
  const glide = d.pair.engaged ? d.pair.state?.glide : d.device
  const closed = !d.liveGlide || (!!glide && !offline(glide) && valves(glide) === 'closed')
  const changed = JSON.stringify(draft) !== JSON.stringify(state.limits)
  function field(k: keyof ValveLimits, name: string, info: string) {
    const value = draft[k]
    return (
      <label>
        <span>{name}</span>
        <input
          data-valve={k}
          aria-label={name}
          type="number"
          min={0}
          max={limitRanges[k]}
          step={1}
          disabled={locked}
          value={Number.isFinite(value) ? value : ''}
          onChange={(e) => {
            ask(false)
            set({ ...draft, [k]: e.currentTarget.valueAsNumber })
          }}
        />
        <small>{info}</small>
      </label>
    )
  }
  const valid = Object.entries(draft).every(
    ([k, v]) => Number.isInteger(v) && v >= 0 && v <= limitRanges[k as keyof ValveLimits],
  )
  return (
    <section className="panel vb-settings">
      <details ref={details} tabIndex={-1} open={state.uncertain || undefined}>
        <summary data-valve="limits">
          <Wind size={19} />
          VacuGlide stroke limits
          <small>
            Solo playback · −{state.limits.minus} / +{state.limits.plus}
          </small>
          <ChevronDown size={16} />
        </summary>
        <p>
          <b>Manual presses, Manual Drive and paired runs skip the rolling limits.</b> Automatic
          pulses in solo Autopilot, Studio and Media Center track count and time separately (
          {unitMs} ms per count). Opposite openings offset one count and their own duration.
        </p>
        <div className="vb-fields">
          {field(
            'minus',
            'Stroke − limit',
            draft.minus ? draft.minus * unitMs + ' ms net' : 'Disabled',
          )}
          {field(
            'plus',
            'Stroke + limit',
            draft.plus ? draft.plus * unitMs + ' ms net' : 'Disabled',
          )}
          {field('maxMs', 'Max open (ms)', '0 adds no time cap')}
          {field('gapMs', 'Closed gap (ms)', '0 adds no delay')}
          {field('perMinute', 'Openings / min', '0 adds no rate cap')}
        </div>
        <small>
          All modes respect disabled directions (zero), Max open, Closed gap and Openings / min.
          PulseDeck cannot measure pressure or fit. A network failure can leave a valve open.
        </small>
        {state.uncertain && (
          <p className="vb-status" role="status">
            <b>Both directions locked.</b>{' '}
            {locked
              ? d.pair.engaged
                ? 'Stop both devices before resetting.'
                : 'Stop playback before resetting.'
              : !closed
                ? 'Wait for VacuGlide to report both valves closed.'
                : 'Both valves report closed. Check the device before resetting.'}{' '}
            Reset clears the lock and solo balance without moving the valves.
          </p>
        )}
        <div className="row wrap">
          <button
            className="primary"
            disabled={locked || !valid || !changed}
            onClick={() => void d.balance.configure(draft, false, d.liveGlide)}
          >
            Save limits
          </button>
          {confirm ? (
            <>
              <button
                className="stop"
                data-valve="reset"
                disabled={locked || !closed}
                onClick={async () => {
                  if (await d.balance.configure(state.limits, true, d.liveGlide)) ask(false)
                }}
              >
                Confirm reset
              </button>
              <button className="secondary" onClick={() => ask(false)}>
                Cancel
              </button>
            </>
          ) : (
            <button
              className="secondary"
              data-valve="reset"
              disabled={locked || changed || !closed}
              onClick={() => ask(true)}
            >
              Reset {d.liveGlide ? 'live' : 'simulation'} balance
            </button>
          )}
          <small>
            {locked
              ? 'Stop playback before editing.'
              : !valid
                ? 'Enter whole numbers within the displayed controls.'
                : confirm
                  ? 'Only reset after checking the device. This sends no valve commands.'
                  : changed
                    ? 'Save changes before resetting.'
                    : 'The solo balance persists between runs.'}
          </small>
        </div>
      </details>
      {!state.uncertain && <BalanceStrip d={d} />}
    </section>
  )
}
