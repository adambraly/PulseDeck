import { useState } from 'react'
import {
  Activity,
  ArrowRight,
  Bookmark,
  ChevronDown,
  Eye,
  EyeOff,
  Shuffle,
  Flame,
  Gauge,
  Orbit,
  Pause,
  Play,
  RotateCcw,
  Save,
  SkipForward,
  Timer,
  Trash2,
  Undo2,
} from 'lucide-react'
import { choices, every, fitPilot, region, openers, type Opening } from './autopilot.ts'
import { clock, clamp } from './engine.ts'
import type { Deck } from './useDeck.ts'
import { Dual, Modal, Range, Switch } from './ui.tsx'
import './autopilot.css'

function Profiles({ d, close }: { d: Deck; close: () => void }) {
  const { profiles, settings, change } = d.pilot
  const [name, setName] = useState('')
  const [deleting, remove] = useState('')
  const key = name.trim()
  const existing = profiles.find((p) => p.name.toLowerCase() === key.toLowerCase())
  const full = profiles.length >= 40 && !existing
  function save() {
    if (!key || full) return
    change({}, [{ name: key, settings }, ...profiles.filter((p) => p !== existing)])
    close()
    d.note('Autopilot profile saved on this PC.')
  }
  return (
    <Modal title="Autopilot profiles" close={close}>
      <p>
        Save the current controls on this PC. Loading a profile respects your current Ultra limits
        and leaves the device idle.
      </p>
      <form
        className="row ap-save"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <input
          aria-label="Profile name"
          placeholder="Profile name"
          maxLength={40}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button className="primary" disabled={!key || full}>
          <Save />
          {existing ? 'Replace' : 'Save profile'}
        </button>
      </form>
      {full && <small>Remove a profile or enter an existing name to replace it.</small>}
      <div className="ap-profiles">
        {!profiles.length && <small>No saved profiles yet.</small>}
        {profiles.map((item) => {
          const p = item.settings
          return (
            <div key={item.name} className="apart">
              <button
                className="ap-load"
                aria-label={'Load ' + item.name}
                onClick={() => {
                  change(p)
                  close()
                  d.note(
                    JSON.stringify(p) === JSON.stringify(fitPilot(p, d.limits))
                      ? 'Profile loaded.'
                      : 'Profile adjusted to your current limits.',
                  )
                }}
              >
                <strong className="truncate">{item.name}</strong>
                <small>
                  {p.opening} · {p.intensity} · {p.area} · {p.min}–{p.max}% speed ·{' '}
                  {p.minutes ? p.minutes + ' min' : 'Continuous'}
                </small>
              </button>
              {deleting === item.name ? (
                <>
                  <button
                    className="stop"
                    onClick={() => {
                      change(
                        {},
                        profiles.filter((i) => i !== item),
                      )
                      remove('')
                    }}
                  >
                    Delete
                  </button>
                  <button onClick={() => remove('')}>Cancel</button>
                </>
              ) : (
                <button
                  className="icon"
                  aria-label={'Delete ' + item.name}
                  onClick={() => remove(item.name)}
                >
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          )
        })}
      </div>
    </Modal>
  )
}

function PatternChart({ d }: { d: Deck }) {
  const { view, active, end, at } = d.pilot
  const { block, elapsed, override, target } = view
  const ceiling = d.pilot.settings.max
  const length = override
    ? Math.max(1, end - at)
    : end
      ? Math.max(1, Math.min(block.ms, end - at + elapsed))
      : block.ms
  const steps = override ? [{ ...target, name: 'Finisher', ms: length }] : block.steps
  let ms = 0
  const line: string[] = []
  const bands: React.ReactNode[] = []
  const ticks = steps.map((s, i) => {
    const left = (ms / length) * 100
    if (left >= 100) return null
    ms += s.ms
    const right = Math.min(100, (ms / length) * 100)
    bands.push(
      <rect
        key={i}
        x={left}
        width={right - left}
        y={100 - s.high}
        height={s.high - s.low}
        fill="#82c6fb70"
        stroke="#93d4ff"
        strokeWidth="0.8"
        vectorEffect="non-scaling-stroke"
      />,
    )
    const y = 94 - (s.speed / ceiling) * 85
    line.push((i ? 'L' : 'M') + left + ' ' + y, 'L' + right + ' ' + y)
    return (
      <rect
        key={i}
        x={left}
        width={right - left}
        height={100}
        fill={
          s.name === 'Recovery'
            ? '#5ce6c31b'
            : s.name === 'Plateau'
              ? '#ffab7320'
              : active && i === view.index
                ? '#ff785e14'
                : 'transparent'
        }
      />
    )
  })
  const offset = clamp((elapsed / length) * 100, 0, 100)
  return (
    <div
      className="ap-plot"
      role="img"
      aria-label={'Planned speed and travel for ' + (override ? 'Finisher' : block.name)}
    >
      <div className="ap-axis">
        <b>Speed</b>
        <small>0–{ceiling}%</small>
      </div>
      <div className="ap-chart">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          <defs>
            <linearGradient id="ap-fill" x1="0" x2="0" y1="0" y2="1">
              <stop stopColor="#ff8163" stopOpacity=".38" />
              <stop offset="1" stopColor="#ff5868" stopOpacity=".03" />
            </linearGradient>
          </defs>
          {ticks}
          <path d={line.join(' ') + ' V100 H0 Z'} fill="url(#ap-fill)" />
          <path
            d={line.join(' ')}
            vectorEffect="non-scaling-stroke"
            fill="none"
            stroke="#ff866f"
            strokeWidth="2"
            strokeLinejoin="round"
          />
        </svg>
      </div>
      <div className="ap-axis">
        <b>Travel</b>
        <small>0–100%</small>
      </div>
      <div className="ap-chart ap-bands">
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
          {bands}
        </svg>
      </div>
      {active && !override && (
        <div className="ap-cursor" aria-hidden>
          <i style={{ left: offset + '%' }} />
        </div>
      )}
    </div>
  )
}

export function Autopilot({ d }: { d: Deck }) {
  const [profiles, setProfiles] = useState(false)
  const a = d.pilot
  const { settings: p, change, view, at, end, active, running, paused, current, course } = a
  const { override, step, next, nextName, remaining, block } = view
  const l = d.limits
  const range = region(p.area, p, l)
  const unavailable = !!d.device && !d.device.events
  const locked = d.busy || !!d.warning || d.seeking
  const final = end > 0 && at + remaining >= end
  const left = final ? end - at : remaining
  const startText = paused ? 'Resume' : d.device ? 'Start Autopilot' : 'Start simulation'
  const speedRange = p.min + '–' + p.max + '%'
  const masked = a.hidden && !override
  const random = p.opening === 'Random'
  const shownDuration = end ? Math.min(block.ms, end - at + view.elapsed) : block.ms
  function options<K extends keyof typeof choices>(key: K, title: string, hint: string) {
    return (
      <div className="ap-option">
        <b>{title}</b>
        <div className="ap-options" role="group" aria-label={title}>
          {choices[key].map((option) => (
            <button
              key={option}
              aria-pressed={p[key] === option}
              disabled={locked}
              onClick={() => change({ [key]: option })}
            >
              {option}
            </button>
          ))}
        </div>
        <small>{hint}</small>
      </div>
    )
  }
  return (
    <div className="stack autopilot">
      <section className="panel ap-console">
        <div className="ap-summary">
          <div className="ap-pattern">
            <div className="eyebrow">
              <Orbit size={16} />
              {active
                ? (paused ? 'Paused' : d.device ? 'Live' : 'Simulating') + ' · AI Ultra'
                : 'Starting pattern'}
            </div>
            {active ? (
              <h2>{override ? 'Finisher' : masked ? 'Autopilot' : block.name}</h2>
            ) : (
              <div className="ap-select">
                <label>
                  <select
                    aria-label="Starting pattern"
                    value={p.opening}
                    disabled={locked}
                    onChange={(e) => a.chooseOpening(e.currentTarget.value as Opening)}
                  >
                    {openers.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={18} />
                </label>
                {random && (
                  <button
                    className="secondary"
                    disabled={locked}
                    aria-label="Pick another random pattern"
                    title="Pick another random pattern"
                    onClick={() => a.chooseOpening('Random')}
                  >
                    <Shuffle />
                  </button>
                )}
              </div>
            )}
          </div>
          <div className="ap-stat">
            <small>{masked ? 'Speed range' : active ? 'Speed' : 'Start speed'}</small>
            <strong>{masked ? speedRange : current.speed + '%'}</strong>
          </div>
          <div className="ap-stat">
            <small>{masked ? 'Travel limits' : 'Travel'}</small>
            <strong>
              {masked ? range.low : current.low}–{masked ? range.high : current.high}%
            </strong>
          </div>
          <div className="ap-stat">
            <small>{end ? 'Time left' : 'Elapsed'}</small>
            <strong>{clock(end ? Math.max(0, end - at) : at)}</strong>
          </div>
          <button className="secondary ap-visibility" onClick={a.togglePreview}>
            {a.hidden ? (
              <>
                <Eye />
                Show preview
              </>
            ) : (
              <>
                <EyeOff />
                Hide preview
              </>
            )}
          </button>
        </div>
        <div className="ap-explain">
          <small>
            {override
              ? 'Manual override · Return or pause to clear it.'
              : active
                ? (masked
                    ? 'Patterns change automatically.'
                    : 'Pattern ' +
                      (course.round + 1) +
                      ' · ' +
                      step.name +
                      ' · Patterns change automatically') +
                  (!masked && a.waiting ? ' · Updating…' : '')
                : 'Your selection starts the session. Autopilot changes patterns automatically.'}
          </small>
          {!a.hidden && !override && (
            <small className="ap-length">
              {!active && random ? block.name + ' · ' : ''}
              {clock(shownDuration)} {active ? 'pattern' : 'preview'}
            </small>
          )}
        </div>
        {!a.hidden && (
          <>
            <PatternChart d={d} />
            <div className="apart ap-next">
              <small>
                <ArrowRight size={14} />
                {override
                  ? 'Return or pause to clear the override'
                  : (final
                      ? 'Timer ends'
                      : 'Next · ' +
                        nextName +
                        ' · ' +
                        next.speed +
                        '% speed · ' +
                        next.low +
                        '–' +
                        next.high +
                        '% travel') +
                    ' in ' +
                    Math.max(0, Math.ceil(left / 1000)) +
                    's'}
              </small>
              <small className="ap-key">
                <span>Plateau</span>
                <span>Recovery</span>
              </small>
            </div>
          </>
        )}
        <div className="row ap-transport">
          <button
            className="primary"
            disabled={!running && (locked || unavailable || d.updating)}
            onClick={() => void (running ? d.stop(false) : d.startPilot())}
          >
            {running ? (
              <>
                <Pause fill="currentColor" />
                Pause
              </>
            ) : (
              <>
                <Play fill="currentColor" />
                {startText}
              </>
            )}
          </button>
          <button
            className="secondary"
            disabled={!running || locked || override}
            onClick={a.skip}
            title="Move to the next pattern"
          >
            <SkipForward />
            Skip
          </button>
          <button
            className={'secondary ap-override' + (override ? ' engaged' : '')}
            disabled={!running || locked}
            onClick={a.override}
            title={
              'Hold ' +
              p.max +
              '% speed with ' +
              (p.area === 'Custom' ? 'custom' : 'full permitted') +
              ' travel until you return, pause or stop.'
            }
          >
            {override ? (
              <>
                <Undo2 />
                Return to pattern
              </>
            ) : (
              <>
                <Flame />
                Finisher · {p.max}%
              </>
            )}
          </button>
          <span className="spacer" />
          <button
            className="secondary"
            onClick={() => setProfiles(true)}
            disabled={active || locked}
            title={active ? 'Stop Autopilot to manage profiles' : 'Save or load settings'}
          >
            <Bookmark />
            Profiles{a.profiles.length ? ' · ' + a.profiles.length : ''}
          </button>
        </div>
      </section>
      {unavailable && (
        <p className="alert">
          Waiting for the Ultra button connection. Reconnect in Settings if it stays unavailable.
        </p>
      )}
      <div className="split ap-grid">
        <section className="panel">
          <div className="apart">
            <h2>
              <Gauge />
              Motion
            </h2>
            <button
              className="textbtn"
              disabled={locked || active}
              title="Restore defaults for this Ultra"
              onClick={() => change(fitPilot(undefined, l))}
            >
              <RotateCcw size={14} /> Reset
            </button>
          </div>
          {options(
            'intensity',
            'Intensity',
            'Sets the usual pace within your ' + speedRange + ' speed range.',
          )}
          {options(
            'area',
            'Stroke area',
            p.area === 'Dynamic'
              ? 'Moves between full travel and shorter regions.'
              : range.low + '–' + range.high + '% of the Ultra’s travel.',
          )}
          {p.area === 'Custom' && (
            <Dual
              low={p.low}
              high={p.high}
              disabled={locked}
              on={(low, high) =>
                change({
                  low: clamp(low, l.low, l.high - 10),
                  high: clamp(high, l.low + 10, l.high),
                })
              }
            />
          )}
          <div className="ap-speeds">
            <Range
              name="Minimum speed"
              value={p.min}
              min={1}
              max={Math.max(2, l.speed)}
              disabled={locked || l.speed === 1}
              on={(min) => change({ min })}
            />
            <Range
              name="Maximum speed"
              value={p.max}
              min={1}
              max={Math.max(2, l.speed)}
              disabled={locked || l.speed === 1}
              on={(max) => change({ max })}
            />
          </div>
          <div className="ap-timer">
            <div className="apart">
              <b className="row">
                <Timer size={16} />
                Run timer
              </b>
              <small>{p.minutes ? p.minutes + ' min' : 'Continuous'}</small>
              <Switch
                name="Run timer"
                checked={!!p.minutes}
                disabled={active || locked}
                on={(on) => change({ minutes: on ? Math.min(10, l.minutes) : 0 })}
              />
            </div>
            {!!p.minutes && (
              <Range
                name="Duration"
                min={1}
                max={Math.max(2, l.minutes)}
                value={p.minutes}
                disabled={active || locked || l.minutes === 1}
                unit=" min"
                on={(minutes) => change({ minutes })}
              />
            )}
          </div>
        </section>
        <section className="panel">
          <h2>
            <Activity />
            Rhythm
          </h2>
          {options(
            'edge',
            'Edge control',
            p.edge === 'Gentle'
              ? 'Shorter plateaus with longer slowdowns.'
              : p.edge === 'Intense'
                ? 'Longer plateaus with shorter slowdowns.'
                : 'Similar time at peak speed and in recovery.',
          )}
          {options(
            'variation',
            'Variability',
            p.variation === 'Subtle'
              ? 'Small changes in pace and longer stays in each region.'
              : p.variation === 'Bold'
                ? 'Larger contrasts and more frequent travel changes.'
                : 'Vary the pace and timing within each pattern.',
          )}
          {options(
            'transition',
            'Transitions',
            p.transition === 'Smooth'
              ? 'Add intermediate steps between targets.'
              : p.transition === 'Mixed'
                ? 'Mix gradual and direct changes.'
                : 'Switch directly to each new target.',
          )}
          {options(
            'recovery',
            'Recovery frequency',
            'Return to minimum speed ' +
              (every[p.recovery] === 1
                ? 'after every pattern.'
                : 'every ' + every[p.recovery] + ' patterns.'),
          )}
        </section>
      </div>
      <div className="apart ap-footer">
        <small>
          Finisher uses {p.max}% speed and {p.area === 'Custom' ? 'custom' : 'full permitted'}{' '}
          travel. Recovery is timed. Changes apply as you go.
        </small>
        <button className="textbtn" onClick={() => d.go(5)}>
          Ultra limits <ArrowRight size={14} />
        </button>
      </div>
      {profiles && <Profiles d={d} close={() => setProfiles(false)} />}
    </div>
  )
}
