import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  ArrowDown,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  Download,
  FilePlus2,
  FolderOpen,
  Link2,
  Pause,
  Play,
  Plus,
  Save,
  Sparkles,
  Square,
  Trash2,
  TriangleAlert,
  Upload,
} from 'lucide-react'
import { clock, shapes, uid, type Shape } from './engine.ts'
import {
  maxClockDifferenceMs,
  maxClockReplyMs,
  type PairReading,
  networkLabel,
  type PairState,
} from './paired.ts'
import { pulseTiming, strokeName, ruleLabel, type Stroke } from './glide.ts'
import {
  pairFrame,
  travelOpenMs,
  travelGapMs,
  pairPromptsFor,
  blankStep,
  type PairProject,
  type PairStep,
  type Schedule,
  type Direction,
} from './pairProject.ts'
import { DeviceArt } from './visuals.tsx'
import { exportFile, type Deck } from './useDeck.ts'
import { Modal } from './ui.tsx'
import './pairProject.css'

type Props = { d: Deck }
const colors = ['#ff876c', '#9a95ff', '#60d7ca', '#ffa85c', '#e385ac']
const ms = (v: number) => clock(v) + '.' + String(Math.floor(v % 1000)).padStart(3, '0')
const percent = (n: number) => Math.round(n * 10) / 10 + '%'
const len = (p: PairProject) => p.steps.reduce((t, s) => t + s.secs * 1000, 0)
const moves = (s: PairStep) =>
  s.shape === 'Break' ? 'Hold' : s.low + '–' + s.high + '% · ' + s.speed + '%'
function Devices() {
  return (
    <span className="pp-devices" aria-label="AI Ultra and VacuGlide 2">
      <DeviceArt model="ultra" />
      <DeviceArt model="glide" />
    </span>
  )
}
function Heading({ title }: { title: string }) {
  return (
    <div className="pp-heading">
      <Devices />
      <div>
        <small>AI Ultra + VacuGlide 2</small>
        <h2>{title}</h2>
      </div>
    </div>
  )
}

function Issues({ list }: { list: string[] }) {
  if (!list.length)
    return (
      <small className="pp-ok">
        <Check size={14} /> Limits and planned timing checked
      </small>
    )
  return (
    <div className="pp-issues" role="alert">
      <TriangleAlert size={16} />
      <div>
        {list[0]}
        {list.length > 1 && (
          <details>
            <summary>{list.length - 1} more timing or limit issues</summary>
            {list.slice(1).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </details>
        )}
      </div>
    </div>
  )
}
function Timeline({
  timeline: t,
  at,
  seek,
  disabled = false,
}: {
  timeline: Schedule
  at: number
  seek: (n: number) => void
  disabled?: boolean
}) {
  const [zoom, setZoom] = useState(false)
  const view = zoom ? Math.min(8000, t.duration) : t.duration
  const start = zoom ? Math.min(Math.floor(at / view) * view, Math.max(0, t.duration - view)) : 0
  const frame = pairFrame(t, at)
  const visible = useMemo(
    () => (zoom ? t.events.filter((e) => e.start < start + view && e.end > start) : t.events),
    [t, zoom, start, view],
  )
  const marks = useMemo(() => {
    const x = (time: number) => ((time - start) * 1000) / view
    const end = start + view
    const track = (points: [number, number][]) =>
      points.map(([a, b]) => a.toFixed(2) + ',' + b.toFixed(2)).join(' ')
    const pos: [number, number][] = [[0, 37 - pairFrame(t, start).pos * 0.34]]
    const speed: [number, number][] = []
    // Draw actual turn points. At long durations keep the extrema in each
    // horizontal column, so even dense motion remains visible when zoomed out.
    const dense = t.motion.length > 3000 && !zoom
    const buckets = Array.from({ length: 1000 }, () => ({ low: 100, high: 0, level: 0 }))
    for (let i = 1; i < t.motion.length; i++) {
      const a = t.motion[i - 1],
        b = t.motion[i]
      if (a.at >= end) break
      if (b.at <= start) continue
      const rate = (Math.abs(b.pos - a.pos) * 250) / (b.at - a.at)
      const x1 = Math.max(0, x(a.at)),
        x2 = Math.min(1000, x(b.at))
      if (dense) {
        for (let j = Math.floor(x1); j < Math.ceil(x2); j++) {
          const col = buckets[j]
          col.low = Math.min(col.low, a.pos, b.pos)
          col.high = Math.max(col.high, a.pos, b.pos)
          col.level = Math.max(col.level, rate)
        }
      } else {
        if (b.at <= end) pos.push([x2, 37 - b.pos * 0.34])
        speed.push([x1, 78 - rate * 0.32], [x2, 78 - rate * 0.32])
      }
    }
    if (dense)
      buckets.forEach((col, i) => {
        pos.push([i, 37 - col.low * 0.34], [i, 37 - col.high * 0.34])
        speed.push([i, 78 - col.level * 0.32])
      })
    pos.push([1000, 37 - pairFrame(t, end).pos * 0.34])
    const glide: [number, number][] = []
    for (let i = 0; i <= 800; i++)
      glide.push([
        i * 1.25,
        119 - pairFrame(t, Math.min(end - 0.001, start + (view * i) / 800)).glide * 0.32,
      ])
    const lanes = { minus: new Map<number, number>(), plus: new Map<number, number>() }
    for (const e of visible) {
      const left = Math.max(0, Math.floor(x(e.start)))
      lanes[e.side].set(left, Math.min(1000, Math.max(left + 2, x(e.end))))
    }
    return (
      <svg
        viewBox="0 0 1000 168"
        preserveAspectRatio="none"
        aria-label="Planned Ultra travel, Ultra speed, Glide speed and valve openings"
        role="img"
      >
        {t.spans.map((s) => (
          <rect
            key={s.index}
            x={x(s.start)}
            width={((s.end - s.start) * 1000) / view}
            y={0}
            height={168}
            fill={colors[s.index % 5]}
            opacity={s.index % 2 ? 0.06 : 0.1}
          />
        ))}
        {[41, 82, 123, 146].map((y) => (
          <path d={'M0 ' + y + 'H1000'} stroke="#13141b" strokeWidth={3} key={y} />
        ))}
        {t.spans.map((s) => (
          <path
            key={s.index}
            d={'M' + x(s.start) + ' 0v168'}
            stroke={colors[s.index % 5]}
            opacity=".35"
          />
        ))}
        <polyline
          points={track(pos)}
          fill="none"
          stroke="#ff8d73"
          strokeWidth={1.4}
          vectorEffect="non-scaling-stroke"
        />
        {[speed, glide].map((points, i) => (
          <polygon
            key={i}
            points={'0,' + (78 + i * 41) + ' ' + track(points) + ' 1000,' + (78 + i * 41)}
            fill={i ? '#60c4ff' : '#ff876c'}
            fillOpacity=".28"
            stroke={i ? '#60c4ff' : '#ff876c'}
            vectorEffect="non-scaling-stroke"
            strokeWidth={1.5}
          />
        ))}
        {(['minus', 'plus'] as const).map((side, i) => (
          <path
            key={side}
            stroke={i ? '#ac96ff' : '#56e0c6'}
            strokeWidth={11}
            d={Array.from(
              lanes[side],
              ([a, b]) => 'M' + a + ' ' + (135 + 22 * i) + 'H' + b.toFixed(2),
            ).join('')}
          />
        ))}
      </svg>
    )
  }, [t, view, start, zoom, visible])
  const minusCount = useMemo(() => visible.filter((e) => e.side === 'minus').length, [visible])
  const active = frame.event
  const pointer = (e: React.PointerEvent<HTMLDivElement>) => {
    if (disabled) return
    const box = e.currentTarget.getBoundingClientRect()
    seek(start + Math.min(1, Math.max(0, (e.clientX - box.left) / box.width)) * view)
  }
  return (
    <div className="pp-chart">
      <div className="apart wrap">
        <b>
          Phase {frame.span.index + 1} · {frame.span.step.name}
        </b>
        <div className="tabs">
          {['Full session', '8 seconds'].map((label, i) => (
            <button
              key={label}
              className={zoom === !!i ? 'active' : ''}
              aria-pressed={zoom === !!i}
              title={i ? 'Inspect eight seconds around the playhead' : 'See all phases'}
              onClick={() => setZoom(!!i)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="pp-plot">
        <div className="pp-axis">
          {['Ultra travel', 'Ultra speed', 'Glide speed', 'Stroke −', 'Stroke +'].map((v, i) => (
            <span key={v}>
              {v}
              <b>
                {
                  [
                    percent(frame.pos),
                    percent(frame.ultra),
                    percent(frame.glide),
                    '× ' + minusCount,
                    '× ' + (visible.length - minusCount),
                  ][i]
                }
              </b>
            </span>
          ))}
        </div>
        <div
          className="pp-draw"
          onPointerDown={(e) => {
            if (e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId)
              pointer(e)
            }
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId)) pointer(e)
          }}
        >
          {marks}
          <i style={{ left: ((at - start) / view) * 100 + '%' }} />
        </div>
        <div className="pp-ticks" aria-hidden="true">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i} style={{ left: i * 25 + '%' }}>
              {clock(start + (view * i) / 4)}
            </span>
          ))}
        </div>
      </div>
      <div className="pp-scrub">
        <b>{ms(at)}</b>
        <input
          aria-label="Paired position"
          disabled={disabled}
          type="range"
          min={0}
          max={t.duration}
          step={1}
          value={Math.round(at)}
          onChange={(e) => seek(+e.target.value)}
        />
        <b>{clock(t.duration)}</b>
      </div>
      <div className="apart wrap">
        <small>
          {zoom ? clock(start) + ' – ' + clock(start + view) + ' · ' : ''}Planned motion ·{' '}
          {active ? strokeName(active.side) + ' open · ' + active.origin : 'Valves closed'}
        </small>
        <small>
          {zoom
            ? visible.length + ' in view · ' + t.events.length + ' total openings'
            : t.events.length + ' openings'}
          {t.omitted ? ' · ' + t.omitted + ' skipped at phase ends' : ''}
        </small>
      </div>
    </div>
  )
}

export function PairGenerator({ d }: Props) {
  const pairPrompts = pairPromptsFor(d.pair.limits)
  const q = d.pairedProject
  const [at, setAt] = useState(0)
  const t = q.preview?.timeline
  const [guide, show] = useState(false)
  useEffect(() => setAt(0), [q.result])
  return (
    <div className="stack pp">
      <section className="panel stack">
        <div className="apart wrap">
          <Heading title="Paired prompt" />
          <button className="secondary" onClick={() => show(true)}>
            What can I type?
          </button>
        </div>
        <div className="row wrap pp-examples">
          {pairPrompts.map(([label, value]) => (
            <button key={label} onClick={() => q.generate(value)}>
              {label}
            </button>
          ))}
        </div>
        <div className="pp-input">
          <textarea
            aria-label="Paired prompt"
            rows={3}
            maxLength={1000}
            value={q.request}
            onChange={(e) => q.prompt(e.target.value)}
            placeholder="Describe Ultra travel, Glide speed and valve timing…"
          />
          <button className="primary" onClick={() => q.generate()}>
            <Sparkles size={16} />
            Generate
          </button>
        </div>
        <div className="apart">
          <small>
            Ultra up to {d.pair.limits.ultra.speed}% · Travel {d.pair.limits.ultra.low}–
            {d.pair.limits.ultra.high}% · Glide up to {d.pair.limits.glide.speed}%
          </small>
          <button className="textbtn" onClick={() => q.prompt('')}>
            Clear prompt
          </button>
        </div>
        {q.error && <Issues list={[q.error]} />}
      </section>
      <section className="panel stack">
        <div className="apart wrap">
          <h2>
            <Activity />
            Timing preview
          </h2>
          <span className="pair-tag">Preview only</span>
        </div>
        {!q.result ? (
          <p>
            Choose an example or generate a draft to compare the two motors and each valve opening.
            No commands are sent.
          </p>
        ) : (
          <>
            {t && (
              <>
                <div className="pp-summary">
                  {q.result.project.caps && <small>{ruleLabel(q.result.project.caps)}</small>}
                  {q.result.summary.map((s) => (
                    <small key={s}>{s}</small>
                  ))}
                </div>
                <Timeline
                  key={q.result.project.id}
                  timeline={t}
                  at={Math.min(t.duration, at)}
                  seek={setAt}
                />
                <Issues list={t.issues} />
              </>
            )}
            {q.preview?.issue && <Issues list={[q.preview.issue]} />}
            <div className="apart wrap">
              <button className="secondary" onClick={() => q.generate(q.request, true)}>
                Generate variation
              </button>
              <button
                className="primary"
                disabled={q.locked}
                onClick={() => q.load({ ...q.result!.project, id: uid() })}
              >
                Open in studio <ArrowRight size={16} />
              </button>
            </div>
            {q.locked && <small>Stop the current session to open another project.</small>}
          </>
        )}
      </section>
      {guide && (
        <Modal title="Paired prompt guide" close={() => show(false)}>
          <p>
            Give the duration and Ultra pattern first. Use speed 25%, alternate low and high, full
            travel, smooth, staircase, heartbeat or a finisher. Add Glide speed 15% for an
            independent motor setting. The default is 15% or the lower configured limit.
          </p>
          <p>
            Try “more suction on the way up, less suction on the way down”. Up means increasing
            Ultra position. Swap the two directions to reverse the valves. Wide travel requests
            Stroke − going up and Stroke + going down, for up to {travelOpenMs} ms each. The plan
            leaves at least {travelGapMs} ms closed before a turn. Pressure is not measured.
          </p>
          <p>
            Try more suction at the top, less suction at the bottom, or Stroke − every third stroke.
            Each selected endpoint is counted separately from the beginning of each phase. Base
            means 0%. Openings default to 300 ms. Only complete openings fit.
          </p>
          <p>
            For independent timed groups, start a second clause with “Glide:” and use the Glide
            prompt vocabulary. Choose either timed groups or position cues. Edit both in Studio.
          </p>
          {pairPrompts.map(([label, v]) => (
            <button
              key={label}
              className="secondary"
              onClick={() => {
                q.generate(v)
                show(false)
              }}
            >
              {label} <ChevronRight size={14} />
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}
function NumberBox({
  name,
  value,
  min,
  max,
  set,
  unit = '%',
  step = 1,
}: {
  name: string
  value: number
  min: number
  max: number
  set: (n: number) => void
  unit?: string
  step?: number
}) {
  const [editing, write] = useState<string | null>(null)
  return (
    <label>
      {name}
      <span>
        <input
          aria-label={name}
          type="number"
          min={min}
          max={max}
          step={step}
          value={editing ?? value}
          onBlur={() => write(null)}
          onChange={(e) => {
            write(e.target.value)
            if (e.target.value !== '' && e.target.validity.valid) set(+e.target.value)
          }}
        />
        {unit}
      </span>
    </label>
  )
}
function Choice<T extends string>({
  name,
  value,
  options,
  set,
}: {
  name: string
  value: T
  options: readonly T[]
  set: (s: T) => void
}) {
  return (
    <label>
      {name}
      <select aria-label={name} value={value} onChange={(e) => set(e.target.value as T)}>
        {options.map((o) => (
          <option key={o} value={o}>
            {o === 'off'
              ? 'Closed'
              : o === 'plus' || o === 'minus'
                ? strokeName(o as Stroke)
                : o === 'Break'
                  ? 'Hold / rest'
                  : o}
          </option>
        ))}
      </select>
    </label>
  )
}
function PhaseEditor({ d }: Props) {
  const q = d.pairedProject,
    { project: p, selected: i, update: set } = q,
    s = p.steps[i]
  const v = s.valve
  const move = (offset: number) => {
    const steps = p.steps.slice()
    steps.splice(i, 1)
    steps.splice(i + offset, 0, s)
    q.edit({ ...p, steps }, i + offset)
  }
  const valveModes = ['Closed', 'Endpoints', 'Travel direction', 'Timed group'] as const
  const mode = v
    ? 'Timed group'
    : s.follow
      ? 'Travel direction'
      : s.top === 'off' && s.bottom === 'off'
        ? 'Closed'
        : 'Endpoints'
  const dirs: Direction[] = ['off', 'minus', 'plus']
  const timing = v && pulseTiming(s.secs, v)
  function motor(shape: Shape, ultra: boolean) {
    const clear = {
      follow: undefined,
      valve: undefined,
      top: 'off' as const,
      bottom: 'off' as const,
      base: false,
    }
    set(
      ultra
        ? {
            shape,
            dip: undefined,
            recovery: undefined,
            speed: s.speed || Math.max(p.floor ?? 1, Math.min(20, d.pair.limits.ultra.speed)),
            ...(shape === 'Break'
              ? { top: 'off', bottom: 'off', base: false, follow: undefined }
              : {}),
          }
        : {
            glideShape: shape,
            glideDip: undefined,
            glideRecovery: undefined,
            glide: s.glide || Math.max(p.glideFloor ?? 5, Math.min(15, d.pair.limits.glide.speed)),
            ...(shape === 'Break' ? clear : {}),
          },
    )
  }
  return (
    <fieldset key={i} disabled={q.locked} className="pp-editor stack">
      <div className="row">
        <input
          aria-label="Paired phase name"
          maxLength={48}
          value={s.name}
          onChange={(e) => set({ name: e.target.value })}
        />
        <button className="icon" aria-label="Move phase up" disabled={!i} onClick={() => move(-1)}>
          <ArrowUp size={16} />
        </button>
        <button
          className="icon"
          aria-label="Move phase down"
          disabled={i === p.steps.length - 1}
          onClick={() => move(1)}
        >
          <ArrowDown size={16} />
        </button>
        <button
          className="icon"
          aria-label="Duplicate phase"
          disabled={p.steps.length >= 100}
          onClick={() => {
            const steps = p.steps.slice()
            steps.splice(i + 1, 0, structuredClone(s))
            q.edit({ ...p, steps }, i + 1)
          }}
        >
          <Copy size={16} />
        </button>
        <button
          className="icon"
          aria-label="Remove phase"
          disabled={p.steps.length === 1}
          onClick={() => q.edit({ ...p, steps: p.steps.filter((_, k) => k !== i) })}
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div className="pp-fields">
        <NumberBox
          name="Phase duration"
          min={1}
          max={3600}
          unit="s"
          value={s.secs}
          set={(secs) => set({ secs })}
        />
        <Choice name="Ultra pattern" value={s.shape} options={shapes} set={(v) => motor(v, true)} />
        <NumberBox
          name="Ultra peak speed"
          min={1}
          max={100}
          step={0.01}
          value={s.speed}
          set={(speed) => set({ speed })}
        />
        <NumberBox name="Travel start" min={0} max={90} value={s.low} set={(low) => set({ low })} />
        <NumberBox
          name="Travel end"
          min={10}
          max={100}
          value={s.high}
          set={(high) => set({ high })}
        />
        <Choice
          name="Glide pattern"
          value={s.glideShape}
          options={shapes}
          set={(v) => motor(v, false)}
        />
        <NumberBox
          name="Glide peak speed"
          min={5}
          max={100}
          step={0.01}
          value={s.glide}
          set={(glide) => set({ glide })}
        />
        <Choice
          name="Valve timing"
          value={mode}
          options={valveModes}
          set={(choice) =>
            set({
              top: choice === 'Endpoints' || choice === 'Travel direction' ? 'minus' : 'off',
              bottom: choice === 'Travel direction' ? 'plus' : 'off',
              follow: choice === 'Travel direction' || undefined,
              openMs: choice === 'Travel direction' ? travelOpenMs : s.follow ? 300 : s.openMs,
              base: false,
              valve:
                choice === 'Timed group'
                  ? { side: 'plus', openMs: 300, closedSecs: 3, delaySecs: 0, maxPulses: 1 }
                  : undefined,
            })
          }
        />
      </div>
      {(mode === 'Endpoints' || s.follow) && (
        <>
          <div className="pp-fields">
            <Choice
              name={s.follow ? 'Going up' : 'At top'}
              options={dirs}
              value={s.top}
              set={(top) =>
                set({ top, follow: top === 'off' && s.bottom === 'off' ? undefined : s.follow })
              }
            />
            <Choice
              name={s.follow ? 'Going down' : 'At bottom'}
              options={dirs}
              value={s.bottom}
              set={(bottom) =>
                set({
                  bottom,
                  base: false,
                  follow: bottom === 'off' && s.top === 'off' ? undefined : s.follow,
                })
              }
            />
            <NumberBox
              name={s.follow ? 'Every N moves' : 'Every N arrivals'}
              min={1}
              max={1000}
              value={s.every}
              unit=""
              set={(every) => set({ every })}
            />
            <NumberBox
              name={s.follow ? 'Max opening' : 'Open for'}
              min={1}
              max={1000}
              unit="ms"
              value={s.openMs}
              set={(openMs) => set({ openMs })}
            />
          </div>
          <small>
            {s.follow ? (
              <>
                Up moves toward {s.high}%, down toward {s.low}%. The plan leaves at least{' '}
                {travelGapMs} ms closed before each turn. Each direction counts separately. Pressure
                is not measured.
              </>
            ) : (
              <>
                Count each endpoint independently in this phase. Top is {s.high}%,{' '}
                {s.base ? 'absolute base is 0%' : 'bottom is ' + s.low + '%'}.
              </>
            )}{' '}
            {s.base && (
              <button className="textbtn" onClick={() => set({ base: false })}>
                Use bottom
              </button>
            )}
          </small>
        </>
      )}
      {v && (
        <>
          <div className="pp-fields">
            <Choice
              name="Valve"
              options={['minus', 'plus'] as const}
              value={v.side}
              set={(side) => set({ valve: { ...v, side } })}
            />
            <NumberBox
              name="First pulse"
              min={0}
              max={3599}
              value={v.delaySecs}
              unit="s"
              set={(delaySecs) => set({ valve: { ...v, delaySecs } })}
            />
            <NumberBox
              name="Open for"
              min={1}
              max={1000}
              value={v.openMs}
              unit="ms"
              set={(openMs) => set({ valve: { ...v, openMs } })}
            />
            <NumberBox
              name="Closed gap"
              min={0}
              step={0.001}
              max={3600}
              value={v.closedSecs}
              unit="s"
              set={(closedSecs) => set({ valve: { ...v, closedSecs } })}
            />
            <NumberBox
              name="Pulse count"
              min={0}
              max={10000}
              unit=""
              value={v.maxPulses ?? 0}
              set={(n) => set({ valve: { ...v, maxPulses: n || undefined } })}
            />
          </div>
          <small>
            {timing?.explanation} Zero count fills the phase. Zero gap allows one opening.
          </small>
        </>
      )}
      <small>
        {q.timeline?.spans[i]?.events.length ?? 0} planned openings · Stroke − for more suction ·
        Stroke + for less
      </small>
    </fieldset>
  )
}
function Transfer({ d }: Props) {
  const input = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        hidden
        ref={input}
        type="file"
        accept=".json"
        aria-label="Import paired project"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void d.pairedProject.importFile(f)
          e.target.value = ''
        }}
      />
      <button
        className="secondary"
        disabled={d.pairedProject.locked}
        onClick={() => input.current?.click()}
      >
        <Upload size={15} />
        Import
      </button>
    </>
  )
}
function TimingCheck({
  state,
  openLogs,
  openReports,
}: {
  state: PairState
  openLogs: () => void
  openReports: () => void
}) {
  const { idleReplies, readings, lastCounts } = state
  const last = readings.at(-1)
  const time = (n?: number) => (n === undefined ? '—' : n + ' ms')
  const reply = (reading: PairReading | undefined, m: 'ultra' | 'glide') =>
    reading?.timedOut && reading[m] === undefined
      ? 'No reply'
      : time(reading ? reading[m] : idleReplies[m].at(-1))
  const recovered = lastCounts?.recovered ?? 0
  const idle = (m: 'ultra' | 'glide') =>
    idleReplies[m].length ? idleReplies[m].join(' → ') + ' ms' : 'Waiting…'
  return (
    <details
      className="pp-timing"
      key={last?.problem ? 'stopped' : 'ok'}
      open={last?.problem ? true : undefined}
    >
      <summary>
        <b>Timing check</b>
        <span>
          {last ? (state.studio ? 'Live replies' : 'Last run') : 'Idle replies'} · Ultra{' '}
          {reply(last, 'ultra')} · Glide {reply(last, 'glide')}
          {recovered > 0 && ' · ' + recovered + (recovered === 1 ? ' recovery' : ' recoveries')}
          {state.timingLog === 'recording'
            ? ' · Logging locally'
            : state.timingLog === 'error'
              ? ' · Log error'
              : ''}
        </span>
      </summary>
      <div className="pp-readings">
        <div className="apart wrap">
          <small>
            {state.timingLog === 'off'
              ? 'Enable paired timing logs in Settings under Playback & privacy.'
              : state.timingLog === 'error'
                ? 'Timing log may be incomplete. Check disk space and folder permissions.'
                : 'Full timing logs · Last five live paired runs on this PC'}
          </small>
          <button type="button" className="textbtn" onClick={openLogs}>
            Open timing folder <FolderOpen size={14} />
          </button>
        </div>
        {state.networkCheck !== 'off' && (
          <div className="apart wrap">
            <small role="status">{networkLabel(state.networkCheck)}</small>
            <button type="button" className="textbtn" onClick={openReports}>
              Open network reports <FolderOpen size={14} />
            </button>
          </div>
        )}
        <small>
          Idle round trips · Last five replies, oldest first. Updated automatically about every 3.5
          seconds while idle. No motion required.
        </small>
        <div className="pp-idle">
          <span>AI Ultra · {idle('ultra')}</span>
          <span>VacuGlide 2 · {idle('glide')}</span>
        </div>
        {last && (
          <>
            <table>
              <thead>
                <tr>
                  <th>Script time ≈</th>
                  <th>Ultra reply</th>
                  <th>Glide reply</th>
                  <th>Check</th>
                  <th>Estimated lead</th>
                </tr>
              </thead>
              <tbody>
                {readings.map((r, i) => (
                  <tr key={i} className={r.problem ? 'pp-slow' : ''}>
                    <td>{ms(r.at)}</td>
                    <td>{reply(r, 'ultra')}</td>
                    <td>{reply(r, 'glide')}</td>
                    <td>
                      {r.noisy
                        ? 'Timing uncertain'
                        : r.problem
                          ? 'Stopped'
                          : r.retry
                            ? 'Recovered'
                            : 'OK'}
                      {r.retry && (
                        <>
                          {' '}
                          · {time(r.retry.elapsed)}
                          <br />
                          <small>
                            First check · Ultra {time(r.retry.original.ultra)} · Glide{' '}
                            {time(r.retry.original.glide)}
                          </small>
                        </>
                      )}
                    </td>
                    <td>
                      {r.difference === undefined
                        ? 'Unavailable'
                        : r.difference === 0
                          ? 'Even'
                          : (r.difference > 0 ? 'Ultra ' : 'Glide ') + time(Math.abs(r.difference))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {lastCounts && (
              <small>
                Valve requests · {lastCounts.sent} sent · {lastCounts.skipped} skipped ·{' '}
                {lastCounts.uncertain} skipped for uncertain timing
              </small>
            )}
          </>
        )}
        <small>
          A slow or uncertain reading triggers one fresh check. Only the fresh replies count after
          that. Both attempts share a {maxClockReplyMs} ms deadline. A dash means the first reply
          was still missing. Playback stops if timing stays uncertain or the gap exceeds{' '}
          {maxClockDifferenceMs} ms.
        </small>
      </div>
    </details>
  )
}
export function PairStudio({ d }: Props) {
  const q = d.pairedProject,
    { project: p, selected: i, timeline: t } = q
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = list.current?.children[i] as HTMLElement | undefined
    if (!el || !list.current) return
    const box = el.getBoundingClientRect(),
      parent = list.current.getBoundingClientRect()
    if (box.top < parent.top || box.bottom > parent.bottom)
      list.current.scrollTop += box.top - parent.top - 20
  }, [i])
  return (
    <div className="pp stack">
      <div className="apart wrap">
        <div className="row wrap">
          <button
            className="secondary"
            disabled={q.locked}
            onClick={() =>
              q.load({
                ...q.starters[0],
                title: 'New paired session',
                id: uid(),
                steps: [blankStep(d.pair.limits)],
              })
            }
          >
            <FilePlus2 size={15} />
            New
          </button>
          <Transfer d={d} />
          <button
            className="secondary"
            disabled={!t}
            onClick={() =>
              exportFile(
                p.title.replace(/[^a-z0-9 -]/gi, '_') + '.pair.pulse.json',
                JSON.stringify(p, null, 2),
              )
            }
          >
            <Download size={15} />
            Export pair
          </button>
        </div>
        <div className="row wrap">
          {q.saved.some((s) => s.id === p.id) && (
            <button
              className="textbtn"
              disabled={q.locked || !!q.issues.length}
              onClick={() => q.save(true)}
            >
              Save copy
            </button>
          )}
          <button
            className="primary"
            disabled={q.locked || !!q.issues.length}
            onClick={() => q.save()}
          >
            <Save size={16} />
            Save to library
          </button>
        </div>
      </div>
      <section className="panel stack pp-main">
        <div className="apart">
          <input
            className="pp-title"
            aria-label="Paired session title"
            value={p.title}
            disabled={q.locked}
            maxLength={70}
            placeholder="Name this session"
            onChange={(e) => q.edit({ ...p, title: e.target.value })}
          />
          <span className="pair-tag">
            {d.pair.studio
              ? 'Live · ' + d.pair.state?.phase
              : q.playing
                ? 'Simulation'
                : d.pair.live
                  ? 'Pair connected'
                  : 'Simulation only'}
          </span>
        </div>
        {t && <Timeline key={p.id} timeline={t} at={q.at} seek={q.seek} disabled={!q.canSeek} />}
        <Issues list={q.issues} />
        {d.pair.live && (
          <div className="paired-live-status">
            <div>
              <b>
                {d.pair.studio
                  ? d.pair.studio.retrying
                    ? 'Rechecking both clocks…'
                    : d.pair.message
                  : d.pair.requesting
                    ? 'Waiting for confirmation…'
                    : d.pair.playing
                      ? 'Manual Drive is active'
                      : d.pair.enabled
                        ? 'AI Ultra + VacuGlide 2'
                        : 'Waiting for both button feeds'}
              </b>
              <small>
                {d.pair.studio
                  ? d.pair.studio.retrying
                    ? 'Valve requests are on hold. Missed cues will be skipped.'
                    : d.pair.paused
                      ? t && q.at >= t.duration
                        ? 'Move the playhead before the end to resume.'
                        : 'Resume both from ' + ms(q.at) + ' or move the playhead.'
                      : d.pair.running
                        ? 'Pause both to seek.'
                        : 'Keep both power controls accessible.'
                  : 'Live timing is unverified. Test without body contact. Positions are estimates.'}
              </small>
              {d.pair.studio?.drift !== undefined && (
                <small>
                  Clock difference ≈ {d.pair.studio.drift} ms · {d.pair.studio.sent} valve requests
                  · {d.pair.studio.skipped} skipped ·{' '}
                  {d.pair.valve === 'closed'
                    ? 'Reported closed'
                    : d.pair.valve === 'minus' || d.pair.valve === 'plus'
                      ? 'Reported ' + strokeName(d.pair.valve)
                      : 'Check valves'}
                </small>
              )}
              {!d.pair.studio && d.pair.message && <small role="status">{d.pair.message}</small>}
            </div>
            <div className="row wrap">
              {d.pair.studioBusy && (
                <button
                  className="secondary"
                  disabled={d.pair.stopping}
                  onClick={() => void d.stop()}
                >
                  <Square size={13} />
                  Stop session
                </button>
              )}
              {d.pair.running ? (
                <button
                  className="primary"
                  disabled={d.pair.requesting}
                  onClick={() => void d.pair.pauseStudio()}
                >
                  <Pause size={15} />
                  Pause both
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={
                    q.playing ||
                    !t ||
                    !!q.issues.length ||
                    !d.pair.enabled ||
                    d.pair.fault ||
                    d.pair.playing ||
                    d.pair.requesting ||
                    (d.pair.busy && !d.pair.paused) ||
                    !!(d.pair.paused && t && q.at >= t.duration)
                  }
                  onClick={q.startLive}
                >
                  <Play size={15} />
                  {d.pair.paused
                    ? 'Resume both'
                    : d.pair.stopping
                      ? 'Stopping…'
                      : d.pair.studioBusy
                        ? 'Preparing…'
                        : 'Start both devices'}
                </button>
              )}
            </div>
          </div>
        )}
        {d.pair.state && (
          <TimingCheck
            state={d.pair.state}
            openLogs={d.pair.openLogs}
            openReports={d.pair.openReports}
          />
        )}
        {!d.pair.studioBusy && (
          <div className="row wrap">
            <button
              className={d.pair.live ? 'secondary' : 'primary'}
              onClick={q.toggle}
              disabled={!q.canPlay}
            >
              {q.playing ? <Pause size={16} /> : <Play size={16} />}
              {q.playing
                ? 'Pause simulation'
                : q.at && q.at !== t?.duration
                  ? 'Resume simulation'
                  : 'Play simulation'}
            </button>
            <button className="secondary" onClick={q.stop} disabled={!q.at && !q.playing}>
              <Square size={13} />
              Reset
            </button>
            <small>
              {d.pair.playing
                ? 'Stop Manual Drive to play this project.'
                : d.pair.live
                  ? 'Simulation leaves both motors idle.'
                  : 'Both tracks share one clock. No device commands.'}
            </small>
          </div>
        )}
      </section>
      <section className="panel stack">
        <div className="apart">
          <h2>
            <Link2 />
            Paired phases · {p.steps.length}
          </h2>
          <button
            className="secondary"
            disabled={q.locked || p.steps.length >= 100}
            onClick={() =>
              q.edit(
                {
                  ...p,
                  steps: [
                    ...p.steps,
                    {
                      ...blankStep(d.pair.limits),
                      speed: Math.max(p.floor ?? 1, Math.min(20, d.pair.limits.ultra.speed)),
                      glide: Math.max(p.glideFloor ?? 5, Math.min(15, d.pair.limits.glide.speed)),
                    },
                  ],
                },
                p.steps.length,
              )
            }
          >
            <Plus size={15} />
            Add phase
          </button>
        </div>
        {(p.floor || p.glideFloor || p.caps) && (
          <small>
            {p.floor ? 'Ultra minimum ' + p.floor + '% · ' : ''}
            {p.glideFloor ? 'Glide minimum ' + p.glideFloor + '% · ' : ''}
            {p.caps ? ruleLabel(p.caps) : ''}
          </small>
        )}
        <div className="pp-edit-grid">
          <div className="pp-list" ref={list}>
            {p.steps.map((s, k) => (
              <button
                key={k}
                disabled={!q.canSeek}
                aria-label={'Paired phase ' + (k + 1)}
                aria-pressed={k === i}
                style={{ borderLeftColor: colors[k % 5] }}
                onClick={() => q.jump(k)}
              >
                <b>
                  {String(k + 1).padStart(2, '0')} · {s.name}
                </b>
                <small>{clock(s.secs * 1000)}</small>
                <small>
                  {moves(s)} · Glide {s.glideShape === 'Break' ? 'rest' : s.glide + '%'}
                </small>
              </button>
            ))}
          </div>
          <PhaseEditor d={d} />
        </div>
      </section>
    </div>
  )
}

export function PairLibrary({ d }: Props) {
  const q = d.pairedProject
  const [remove, setRemove] = useState<PairProject | null>(null)
  function card(p: PairProject, starter = false) {
    return (
      <article key={p.id} className="panel pp-card">
        <div className="apart">
          <Devices />
          {!starter && (
            <button
              className="icon"
              disabled={q.locked}
              aria-label={'Remove ' + p.title}
              onClick={() => setRemove(p)}
            >
              <Trash2 size={15} />
            </button>
          )}
        </div>
        <h2>{p.title}</h2>
        <small>
          {clock(len(p))} · {p.steps.length} phases · AI Ultra + VacuGlide 2
        </small>
        <div className="pp-bars">
          {p.steps.map((s, k) => (
            <i
              key={k}
              style={{
                flex: s.secs,
                background: colors[k % 5],
                height: (s.shape === 'Break' ? 5 : Math.max(10, s.speed)) + '%',
              }}
            />
          ))}
        </div>
        <button
          className="secondary"
          disabled={q.locked}
          onClick={() => q.load(starter ? { ...p, id: uid() } : p)}
        >
          <FolderOpen size={15} />
          Open in studio
        </button>
      </article>
    )
  }
  return (
    <div className="pp stack">
      <div className="apart">
        <Heading title="Paired projects" />
        <Transfer d={d} />
      </div>
      <h2>Saved · {q.saved.length}</h2>
      {q.saved.length ? (
        <div className="pp-cards">{q.saved.map((s) => card(s))}</div>
      ) : (
        <div className="panel apart wrap">
          <p>Save a paired session in Studio to find it here.</p>
          <button className="textbtn" onClick={() => d.go(2)}>
            Open Generator <ArrowRight size={15} />
          </button>
        </div>
      )}
      <h2>Starters</h2>
      <div className="pp-cards">{q.starters.map((s) => card(s, true))}</div>
      {remove && (
        <Modal title="Remove paired project?" close={() => setRemove(null)}>
          <p>{remove.title} will be removed from this library.</p>
          <button className="secondary" onClick={() => setRemove(null)}>
            Cancel
          </button>
          <button
            className="primary"
            onClick={() => {
              q.remove(remove.id)
              setRemove(null)
            }}
          >
            Remove project
          </button>
        </Modal>
      )}
    </div>
  )
}
export function PairPromptDialog({ d }: Props) {
  const q = d.pairedProject
  if (!q.pending) return null
  return (
    <Modal title="Replace unsaved changes?" close={q.cancel}>
      <p>
        Opening {q.pending.title} replaces your edits to {q.project.title}.
      </p>
      <button className="secondary" onClick={q.cancel}>
        Keep editing
      </button>
      <button className="primary" onClick={() => q.load(q.pending!, true)}>
        Replace draft
      </button>
    </Modal>
  )
}
