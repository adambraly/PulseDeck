import React from 'react'
import {
  Play,
  Pause,
  Square,
  Heart,
  Clock3,
  Layers3,
  ChevronRight,
  AudioLines,
  TrendingUp,
  TrendingDown,
  Waves,
  Activity,
  Coffee,
  Minus,
  X,
  Check,
} from 'lucide-react'
import { pulseCount, strokeName } from './glide.ts'
import { clock, duration, locate, type Plan, type Shape } from './engine.ts'
import { Ribbon, accents } from './visuals.tsx'
export function Range({
  name,
  value,
  min = 0,
  max = 100,
  unit = '%',
  on,
  disabled = false,
  step = 1,
}: {
  name: string
  value: number
  min?: number
  max?: number
  step?: number
  unit?: string
  disabled?: boolean
  on: (v: number) => void
}) {
  return (
    <label className="range">
      <span className="apart">
        <span>{name}</span>
        <b>
          {value}
          {unit}
        </b>
      </span>
      <input
        type="range"
        aria-label={name}
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(e) => on(+e.target.value)}
        style={{ '--p': ((value - min) * 100) / (max - min) + '%' } as React.CSSProperties}
      />
    </label>
  )
}
export function Switch({
  name,
  checked,
  on,
  disabled = false,
}: {
  name: string
  checked: boolean
  on: (b: boolean) => void
  disabled?: boolean
}) {
  return (
    <button
      className={'switch ' + (checked ? 'on' : '')}
      role="switch"
      aria-label={name}
      aria-checked={checked}
      disabled={disabled}
      onClick={() => on(!checked)}
    >
      <span />
    </button>
  )
}
export function Dual({
  low,
  high,
  on,
  disabled,
}: {
  low: number
  high: number
  disabled: boolean
  on: (lo: number, hi: number) => void
}) {
  const change = (left: boolean, v: number) =>
    left ? on(Math.min(high - 10, v), high) : on(low, Math.max(low + 10, v))
  return (
    <div className="range">
      <div className="apart">
        <span>Travel range</span>
        <b>
          {low} – {high}%
        </b>
      </div>
      <div className="dual">
        <div className="rail">
          <span style={{ left: low + '%', width: high - low + '%' }} />
        </div>
        <input
          type="range"
          aria-label="Travel minimum"
          disabled={disabled}
          value={low}
          onChange={(e) => change(true, +e.target.value)}
        />
        <input
          type="range"
          aria-label="Travel maximum"
          disabled={disabled}
          value={high}
          onChange={(e) => change(false, +e.target.value)}
        />
      </div>
    </div>
  )
}
export function Stats({ plan }: { plan: Plan }) {
  return (
    <div className="stats">
      <Clock3 />
      {clock(duration(plan))}
      <i />
      <Layers3 />
      {plan.points
        ? plan.points.length.toLocaleString() + ' points'
        : plan.phases.length + (plan.phases.length === 1 ? ' phase' : ' phases')}
    </div>
  )
}
export function Timebar({
  plan,
  at,
  seek,
  disabled = false,
}: {
  plan: Plan
  at: number
  seek: (n: number) => void
  disabled?: boolean
}) {
  const durationMs = duration(plan) || 1
  let v = 0
  return (
    <div className="timebar">
      <span>{clock(at)}</span>
      <div className="seek">
        <div className="parts">
          {plan.phases.map((s, i) => {
            const f = Math.min(100, Math.max(0, (at - v) / Math.max(1, s.secs * 10)))
            v += s.secs * 1000
            return (
              <div key={i} style={{ flex: s.secs }}>
                <b style={{ width: f + '%' }} />
              </div>
            )
          })}
        </div>
        <span className="knob" style={{ left: (at / durationMs) * 100 + '%' }} />
        <input
          type="range"
          aria-label="Session position"
          disabled={disabled}
          min="0"
          max={durationMs}
          value={Math.round(at)}
          onChange={(e) => seek(+e.target.value)}
        />
      </div>
      <span>{clock(durationMs)}</span>
    </div>
  )
}
export function PlayButton({
  playing,
  busy,
  disabled = false,
  on,
  label,
}: {
  playing: boolean
  busy: boolean
  disabled?: boolean
  on: () => void
  label?: string
}) {
  const Icon = playing ? Pause : Play
  return (
    <button className="primary" disabled={busy || disabled} onClick={on}>
      <Icon fill="currentColor" size={16} />
      {busy ? 'Please wait…' : playing ? 'Pause' : label || 'Play session'}
    </button>
  )
}
export function StopButton({
  on,
  quiet = false,
  both = false,
  showShortcut = true,
}: {
  on: () => void
  quiet?: boolean
  both?: boolean
  showShortcut?: boolean
}) {
  return (
    <button
      className={'stop' + (quiet ? ' quiet' : '')}
      onClick={on}
      title={both ? 'Stop both devices' : 'Stop playback and reset position'}
    >
      <Square fill="currentColor" size={13} />
      {both ? 'Stop both' : 'Stop'}
      {showShortcut && <kbd>Esc</kbd>}
    </button>
  )
}
const icons: Record<Shape, typeof Waves> = {
  Rise: TrendingUp,
  Fall: TrendingDown,
  Steady: Minus,
  Wave: Waves,
  Pulse: Activity,
  Heartbeat: Activity,
  Drift: Waves,
  Break: Coffee,
  Hold: AudioLines,
}
export function Phases({
  plan,
  at,
  seek,
  playing,
  locked = false,
  preview = false,
}: {
  preview?: boolean
  plan: Plan
  at: number
  seek: (v: number) => void
  playing: boolean
  locked?: boolean
}) {
  const active = locate(plan, at).index
  let start = 0
  return (
    <div className="phase-list">
      {plan.phases.map((s, i) => {
        const jump = start
        start += s.secs * 1000
        const Icon = icons[s.shape],
          color = accents[[0, 1, 3, 2, 4, 5][i % 6]]
        return (
          <button
            key={i}
            className={'phase ' + (active === i ? 'current' : '')}
            disabled={locked}
            onClick={() => seek(jump)}
          >
            <span className="phase-icon" style={{ color, backgroundColor: color + '18' }}>
              <Icon size={17} />
            </span>
            <span>{s.name}</span>
            {preview && s.valve && (
              <small className={'preview-valve ' + s.valve.side}>
                {strokeName(s.valve.side)} × {pulseCount(s.secs, s.valve)}
              </small>
            )}
            {preview && s.travel && (
              <small>
                {s.travel.low}–{s.travel.high}%
              </small>
            )}
            {active === i && playing && <AudioLines size={15} color={color} />}
            <span className="spacer" />
            <small>{clock(s.secs * 1000)}</small>
            <ChevronRight className="dim" size={14} />
          </button>
        )
      })}
    </div>
  )
}
export function Cover({
  plan,
  pick,
  fav,
  toggle,
  detail,
}: {
  detail?: string
  plan: Plan
  pick: () => void
  fav: boolean
  toggle: () => void
}) {
  return (
    <div className="cover" style={{ '--hue': accents[plan.theme] } as React.CSSProperties}>
      <button className="cover-body" onClick={pick}>
        <Ribbon small theme={plan.theme} />
        <strong>{plan.title}</strong>
        <Stats plan={plan} />
        {detail && <small className="cover-detail">{detail}</small>}
      </button>
      <button
        className={'heart ' + (fav ? 'liked' : '')}
        aria-label={fav ? 'Remove from favorites' : 'Add to favorites'}
        onClick={toggle}
      >
        <Heart size={16} fill={fav ? 'currentColor' : 'none'} />
      </button>
    </div>
  )
}
export function Modal({
  title,
  children,
  close,
}: {
  title: string
  children: React.ReactNode
  close: () => void
}) {
  const ref = React.useRef<HTMLDialogElement>(null)
  React.useEffect(() => {
    ref.current?.showModal()
  }, [])
  return (
    <dialog ref={ref} onCancel={close} aria-label={title}>
      <div className="apart">
        <h2>{title}</h2>
        <button className="icon" aria-label="Close" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  )
}
export function TabChoice({
  choices,
  value,
  on,
}: {
  choices: string[]
  value: string
  on: (s: string) => void
}) {
  return (
    <div className="tabs">
      {choices.map((c) => (
        <button className={c === value ? 'selected' : ''} key={c} onClick={() => on(c)}>
          {c === value && <Check size={14} />}
          {c}
        </button>
      ))}
    </div>
  )
}
