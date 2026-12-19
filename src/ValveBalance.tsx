import { useEffect, useState } from 'react'
import { Wind, ChevronDown, Settings2 } from 'lucide-react'
import type { Deck } from './useDeck.ts'
import {
  allowance,
  unitMs,
  limitRanges,
  type ValveLimits,
  type BalanceState,
} from './strokeBalance.ts'
import { strokeName, type Stroke } from './glide.ts'
import './valves.css'

const signed = (n: number) => (n > 0 ? '+' + n : n < 0 ? '−' + Math.abs(n) : '0')
export function BalanceStrip({ d, compact = false }: { d: Deck; compact?: boolean }) {
  const state = d.balanceState
  const [, refresh] = useState(0)
  useEffect(() => {
    if (!state || !(state.limits.gapMs || state.limits.perMinute)) return
    const timer = setInterval(() => refresh((v) => v + 1), 500)
    return () => clearInterval(timer)
  }, [state])
  if (!state) return null
  const { count, ms, pending, uncertain, limits } = state
  const side = (s: Stroke) => {
    const a = allowance(state, s)
    return (
      <span
        key={s}
        className={'vb-' + s}
        title={a.reason || 'Up to ' + a.room + ' ms available for one hold'}
      >
        {strokeName(s)} <b>{limits[s]}</b>
        {!pending && !uncertain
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
        {compact ? 'Balance' : d.liveGlide ? 'Stroke balance' : 'Simulated balance'}
      </b>
      <strong>
        {signed(count)} <i /> {signed(ms)} ms
      </strong>
      {side('minus')}
      {side('plus')}
      {!compact && d.page !== 5 && (
        <button className="textbtn" title="Edit stroke limits in Settings" onClick={() => d.go(5)}>
          <Settings2 size={14} />
          Limits
        </button>
      )}
      {(uncertain || pending || state.message) && (
        <small className="vb-status">
          {uncertain
            ? 'Check the valves. Openings locked until you reset in Settings.'
            : pending
              ? strokeName(pending) + ' requested'
              : state.message}
        </small>
      )}
    </div>
  )
}
export function ValveSettings({ d }: { d: Deck }) {
  const state = d.balanceState
  if (!state || !d.balance.real) return null
  return <ValveEditor d={d} state={state} key={JSON.stringify(state.limits) + d.liveGlide} />
}
function ValveEditor({ d, state }: { d: Deck; state: BalanceState }) {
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
  const changed = JSON.stringify(draft) !== JSON.stringify(state.limits)
  function field(k: keyof ValveLimits, name: string, info: string) {
    const value = draft[k]
    return (
      <label>
        <span>{name}</span>
        <input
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
      <details open={state.uncertain || undefined}>
        <summary>
          <Wind size={19} />
          VacuGlide stroke limits
          <small>
            All modes · −{state.limits.minus} / +{state.limits.plus}
          </small>
          <ChevronDown size={16} />
        </summary>
        <p>
          Each opening moves the count by one. Time is tracked separately at {unitMs} ms per count.
          Whichever limit you reach first blocks that direction. Opposite openings offset both by
          their own count and duration.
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
          {field('maxMs', 'Max open (ms)', '0 uses remaining time')}
          {field('gapMs', 'Closed gap (ms)', '0 adds no delay')}
          {field('perMinute', 'Openings / min', '0 adds no rate cap')}
        </div>
        <small>
          Holds end at the remaining allowance. Timed openings that won’t fit are skipped. A zero
          direction limit disables that direction. The app times requests and cannot measure
          pressure or verify fit. A network failure can leave a valve open.
        </small>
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
                disabled={locked}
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
            <button className="secondary" disabled={locked || changed} onClick={() => ask(true)}>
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
                  : 'The balance persists between runs.'}
          </small>
        </div>
      </details>
      <BalanceStrip d={d} />
    </section>
  )
}
