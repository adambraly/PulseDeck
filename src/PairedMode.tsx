import { useEffect, useRef, useState } from 'react'
import {
  Play,
  Square,
  SlidersHorizontal,
  Plug,
  Unplug,
  Timer,
  Link2,
  MoveVertical,
  Wind,
  ArrowRight,
  ShieldCheck,
  Activity,
  TriangleAlert,
  FlaskConical,
} from 'lucide-react'
import { clock, models } from './engine.ts'
import {
  pairModels,
  pairMaxSeconds,
  pairExample,
  previewPair,
  offline,
  type PairModel,
} from './paired.ts'
import { strokeName, type Stroke } from './glide.ts'
import type { Deck } from './useDeck.ts'
import { DeviceArt } from './visuals.tsx'
import { Dual, Range, Switch } from './ui.tsx'

type Props = { d: Deck }
export function PairSetup({ d, back }: Props & { back: () => void }) {
  const p = d.pair
  const [tokens, setTokens] = useState({ ultra: '', glide: '' })
  const [remember, setRemember] = useState(false)
  const missing = pairModels.filter(
    (m) => !p.live && d.device?.model !== m && !d.remembered.includes(m),
  )
  const ready = missing.every((m) => tokens[m].trim())
  const locked = p.busy || p.playing || p.fault
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  async function connect() {
    if ((await p.link(tokens, remember)) && mounted.current) {
      setTokens({ ultra: '', glide: '' })
      d.go(6)
    }
  }
  return (
    <section className="panel stack connection-panel pair-setup">
      <div className="apart">
        <h2>
          <Link2 />
          Pair two devices
        </h2>
        {p.live ? (
          <button className="secondary" disabled={locked} onClick={() => void p.unlink()}>
            <Unplug size={16} />
            Disconnect pair
          </button>
        ) : (
          <button
            className="textbtn"
            disabled={locked}
            onClick={() => {
              p.endTrial()
              back()
            }}
          >
            Back to one device
          </button>
        )}
      </div>
      <p>
        {p.live
          ? 'Both devices share Manual Drive. Stop both before disconnecting.'
          : p.trial
            ? 'Manual Drive is in simulation. You can connect both devices here after stopping.'
            : 'Use AI Ultra and VacuGlide 2 together in Manual Drive. Enable online mode on each device before connecting.'}
      </p>
      <div className="pair-grid pair-entry">
        {pairModels.map((m) => {
          const device = p.state?.[m] ?? (d.device?.model === m ? d.device : null)
          const label = p.state?.faults.includes(m)
            ? 'Stop unconfirmed'
            : device && offline(device)
              ? 'Connection lost'
              : device
                ? p.playing
                  ? 'Running'
                  : 'Connected'
                : d.remembered.includes(m)
                  ? 'Token saved'
                  : 'No saved token'
          return (
            <div className="pair-credential" key={m}>
              <div className="pair-title">
                <DeviceArt model={m} />
                <div>
                  <b>{models[m]}</b>
                  <small
                    className={label === 'Token saved' || label === 'Connected' ? 'saved' : ''}
                  >
                    {label}
                  </small>
                </div>
              </div>
              {missing.includes(m) ? (
                <input
                  type="password"
                  aria-label={models[m] + ' token'}
                  placeholder="Device token"
                  autoComplete="off"
                  disabled={locked}
                  value={tokens[m]}
                  onChange={(e) => setTokens({ ...tokens, [m]: e.target.value })}
                />
              ) : (
                <small>
                  {device
                    ? 'Button feed ' +
                      (device.events ? 'online' : 'unavailable') +
                      ' · Firmware ' +
                      device.firmware
                    : 'Using saved token'}
                </small>
              )}
            </div>
          )
        })}
      </div>
      {!!missing.length && (
        <div className="row">
          <Switch
            checked={remember}
            name="Remember new tokens"
            disabled={locked}
            on={setRemember}
          />
          <small>Remember new tokens with Windows encryption</small>
        </div>
      )}
      <div className="apart wrap">
        {p.live || p.trial ? (
          <button className={p.live ? 'primary' : 'secondary'} onClick={() => d.go(6)}>
            Open Manual Drive <ArrowRight size={16} />
          </button>
        ) : !d.device ? (
          <button
            className="secondary"
            disabled={locked}
            onClick={() => {
              if (p.simulate()) d.go(6)
            }}
          >
            Try in simulation
          </button>
        ) : (
          <small>Keep your current connection.</small>
        )}
        {!p.live && (
          <button
            className="primary"
            disabled={!p.canLink || !ready}
            onClick={() => void connect()}
          >
            <Plug size={16} />
            {p.busy ? 'Connecting…' : 'Connect pair'}
          </button>
        )}
        {p.live && (
          <small>
            Global stop · {p.state?.ultra.hotkey ? 'Ctrl + Shift + Space' : 'Unavailable'}
          </small>
        )}
      </div>
      <div className="info">
        <ShieldCheck />
        <p>
          Connecting leaves both motors idle. Verify both physical stops before use. Network loss
          can prevent a stop. Autoblow may log commands.
        </p>
      </div>
    </section>
  )
}

export function PairLimitsPanel({ d }: Props) {
  const p = d.pair
  const { ultra, glide } = p.limits
  const locked = p.playing || p.live || p.busy || p.fault
  return (
    <section className="panel stack">
      <h2>
        <SlidersHorizontal />
        Device limits
      </h2>
      <Range
        name="Ultra speed limit"
        min={1}
        value={ultra.speed}
        disabled={locked}
        on={(speed) =>
          d.patch({
            limits: { ...ultra, speed },
            glideLimits: glide,
            pumpLimits: d.data.pumpLimits ?? ultra,
          })
        }
      />
      <Dual
        low={ultra.low}
        high={ultra.high}
        disabled={locked}
        on={(low, high) =>
          d.patch({
            limits: { ...ultra, low, high },
            glideLimits: glide,
            pumpLimits: d.data.pumpLimits ?? ultra,
          })
        }
      />
      <Range
        name="VacuGlide speed limit"
        min={1}
        value={glide.speed}
        disabled={locked}
        on={(speed) => d.patch({ glideLimits: { ...glide, speed } })}
      />
      <p>
        These limits also apply to each device on its own.{' '}
        {p.live ? 'Disconnect the pair to edit them. ' : ''}The optional shared timer allows up to{' '}
        {pairMaxSeconds(p.limits)} seconds.
      </p>
    </section>
  )
}

function Hold({ d, side }: Props & { side: Stroke }) {
  const p = d.pair
  const end = () => {
    if (p.held === side) p.release()
  }
  return (
    <button
      className={'pair-hold ' + side}
      aria-pressed={p.held === side}
      disabled={!p.arm && p.held !== side}
      onPointerDown={(e) => {
        if (e.button === 0 && e.isPrimary) {
          e.currentTarget.setPointerCapture(e.pointerId)
          p.hold(side)
        }
      }}
      onPointerUp={() => p.release()}
      onPointerCancel={() => p.release()}
      onLostPointerCapture={end}
      onPointerMove={(e) => {
        if (!e.buttons) end()
      }}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        if ([' ', 'Enter'].includes(e.key)) {
          e.preventDefault()
          if (!e.repeat) p.hold(side)
        }
      }}
      onKeyUp={(e) => {
        if ([' ', 'Enter'].includes(e.key)) {
          e.preventDefault()
          p.release()
        }
      }}
      onBlur={end}
    >
      {strokeName(side)}
    </button>
  )
}
function Motor({ d, m }: Props & { m: PairModel }) {
  const p = d.pair,
    v = p.values,
    l = p.limits[m],
    ultra = m === 'ultra'
  const locked = p.busy || p.fault || !!p.held
  const device = p.state?.[m] ?? (d.device?.model === m ? d.device : null)
  const label = p.state?.faults.includes(m)
    ? 'Stop unconfirmed'
    : device && offline(device)
      ? 'Unavailable'
      : p.playing
        ? p.sim
          ? 'Simulating'
          : 'Running'
        : device
          ? device.events
            ? 'Connected'
            : 'Waiting for button feed'
          : p.trial
            ? 'Simulation'
            : d.remembered.includes(m)
              ? 'Token saved'
              : 'No saved token'
  return (
    <section className={'panel stack pair-motor ' + m} aria-label={models[m] + ' paired controls'}>
      <div className="pair-title">
        <DeviceArt model={m} />
        <div>
          <small>{label}</small>
          <h2>{models[m]}</h2>
        </div>
        <span className="spacer" />
        <strong>
          {v[m]}
          <small>%</small>
        </strong>
      </div>
      <Range
        name={ultra ? 'Ultra speed' : 'Glide speed'}
        min={1}
        max={l.speed}
        value={v[m]}
        on={(n) => p.change({ [m]: n })}
        disabled={locked || l.speed === 1}
      />
      <div className="apart pair-scale">
        <small>1%</small>
        <small>Limit {l.speed}%</small>
      </div>
      <div className="pair-feature">
        {ultra ? (
          <>
            <div className="row">
              <MoveVertical size={16} />
              <b>Movement area</b>
            </div>
            <Dual
              low={v.low}
              high={v.high}
              disabled={locked}
              on={(a, b) => p.change({ low: Math.max(l.low, a), high: Math.min(l.high, b) })}
            />
            <div className="pair-zones">
              {['Low', 'Middle', 'High', 'Full'].map((label, i) => {
                const width = l.high - l.low,
                  span = Math.max(10, Math.round(width / 2))
                const low =
                  i === 1 ? l.low + Math.floor((width - span) / 2) : i === 2 ? l.high - span : l.low
                const high = i === 3 ? l.high : low + span
                return (
                  <button
                    key={label}
                    disabled={locked}
                    aria-pressed={v.low === low && v.high === high}
                    onClick={() => p.change({ low, high })}
                  >
                    {label}
                  </button>
                )
              })}
            </div>
          </>
        ) : (
          <>
            <div className="row">
              <Wind size={16} />
              <b>Stroke controls</b>
            </div>
            <small>
              {p.held
                ? 'Holding ' + strokeName(p.held)
                : p.live
                  ? p.valve === 'closed'
                    ? 'Both valves closed'
                    : 'Check valve status'
                  : p.playing
                    ? 'Simulated valves closed'
                    : 'Available during a run'}
            </small>
            <div className="pair-valves">
              <Hold d={d} side="minus" />
              <Hold d={d} side="plus" />
            </div>
            <small>Hold to adjust. Release to close the valve.</small>
          </>
        )}
      </div>
    </section>
  )
}
export function PairOverview({ d }: { d: Deck }) {
  const p = d.pair
  return (
    <section className="panel stack pair-overview">
      <div className="apart">
        <h2>
          <Link2 />
          Paired Mode
        </h2>
        <small>
          {p.fault
            ? 'Check both devices'
            : p.playing
              ? (p.live ? 'Running' : 'Simulating') + ' · ' + clock(p.elapsed)
              : p.live
                ? 'Connected · Idle'
                : p.trial
                  ? 'Simulation · Idle'
                  : 'Connecting…'}
        </small>
      </div>
      <div className="pair-overview-values">
        {pairModels.map((m) => (
          <div className="pair-title" key={m}>
            <DeviceArt model={m} />
            <div>
              <b>{models[m]}</b>
              <small>
                {p.values[m]}% speed ·{' '}
                {m === 'ultra'
                  ? p.values.low + '–' + p.values.high + '% travel'
                  : p.held
                    ? strokeName(p.held)
                    : 'Manual valves'}
              </small>
            </div>
          </div>
        ))}
      </div>
      <div className="apart">
        <small>Return to one device in Settings for single-device playback.</small>
        <button className="secondary" onClick={() => d.go(6)}>
          Open Manual Drive <ArrowRight />
        </button>
      </div>
    </section>
  )
}

function PairPreview({ d }: Props) {
  const [prompt, setPrompt] = useState(pairExample)
  let track: ReturnType<typeof previewPair> | undefined,
    error = ''
  try {
    track = previewPair(prompt, d.pair.limits)
  } catch (e) {
    error = (e as Error).message
  }
  const leg = track?.leg ?? 0
  return (
    <section className="panel stack pair-lab">
      <div className="apart">
        <h2>
          <FlaskConical />
          Paired prompt
        </h2>
        <span className="pair-tag">Preview only</span>
      </div>
      <p>
        Describe one repeating movement. This timing check never sends commands or changes the
        manual controls.
      </p>
      <textarea
        rows={2}
        value={prompt}
        aria-label="Paired prompt"
        onChange={(e) => setPrompt(e.target.value)}
      />
      <div className="row wrap">
        <button className="secondary" onClick={() => setPrompt(pairExample)}>
          Top and bottom
        </button>
        <button
          className="secondary"
          onClick={() =>
            setPrompt(
              'Ultra speed 15%, travel 20–80%, Glide speed 15%, more suction at the top, less suction at the bottom',
            )
          }
        >
          Wide travel
        </button>
      </div>
      {error && <div className="alert">{error}</div>}
      {track && (
        <>
          <div className="apart">
            <strong>
              {track.min}–{track.max}% travel · {track.speed}% speed
            </strong>
            <small>
              {leg} ms each way · {2 * leg} ms per cycle
            </small>
          </div>
          <div
            className="pair-chart"
            role="img"
            aria-label="Four planned Ultra cycles and VacuGlide requests"
          >
            <small>Ultra travel</small>
            <svg viewBox="0 0 800 56" preserveAspectRatio="none">
              <polyline
                points="0,50 100,6 200,50 300,6 400,50 500,6 600,50 700,6 800,50"
                fill="none"
                stroke="#ff806b"
                strokeWidth="2.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
            <small>Glide speed</small>
            <div className="chart-speed">
              <span>{track.glide === undefined ? 'Unspecified' : track.glide + '%'}</span>
              <i style={{ width: (track.glide ?? 0) + '%' }} />
            </div>
            {(['minus', 'plus'] as const).map((side) => (
              <div key={side} className="pair-lane">
                <small>{strokeName(side)}</small>
                <div>
                  {Array.from({ length: 8 }, (_, i) => {
                    const cue = i % 2 ? track!.upper : track!.lower
                    return cue?.side === side ? (
                      <i
                        className={side}
                        key={i}
                        style={{
                          left: i * 12.5 + '%',
                          width: Math.min(100, (300 / leg) * 12.5) + '%',
                        }}
                      />
                    ) : null
                  })}
                </div>
              </div>
            ))}
          </div>
          <small>
            Planned motion only. Top = {track.max}%, bottom = {track.min}%, absolute base = 0%. Each
            marker spans 300 ms. Actual position and pressure are unavailable.
          </small>
          {track.issues.map((issue) => (
            <div className="alert" key={issue}>
              <TriangleAlert size={16} />
              {issue}
            </div>
          ))}
          {!track.issues.length && (
            <small>
              The proposed pulses fit the nominal spacing. Network and mechanical delay still need
              measurement.
            </small>
          )}
        </>
      )}
    </section>
  )
}

export function PairedMode({ d }: Props) {
  const p = d.pair
  const [lab, setLab] = useState(false)
  const [duration, setDuration] = useState(p.values.seconds || 30)
  const max = pairMaxSeconds(p.limits)
  const seconds = p.values.seconds
  const release = useRef(p.release)
  release.current = p.release
  useEffect(() => () => release.current(), [])
  useEffect(() => {
    if (lab) release.current()
  }, [lab])
  const stop = p.playing || p.fault || p.state?.phase === 'starting'
  return (
    <div className="stack paired-mode">
      <div className="apart pair-tabs">
        <div className="tabs">
          <button
            aria-pressed={!lab}
            className={!lab ? 'active' : ''}
            onClick={() => setLab(false)}
          >
            <Link2 size={16} />
            Paired controls
          </button>
          <button aria-pressed={lab} className={lab ? 'active' : ''} onClick={() => setLab(true)}>
            <Activity size={16} />
            Timing preview
          </button>
        </div>
        <small>
          {p.live
            ? 'Two devices connected'
            : p.sim
              ? 'Simulation running'
              : 'Simulation · Two devices'}
        </small>
      </div>
      {!lab ? (
        <>
          <div className="pair-grid">
            <Motor d={d} m="ultra" />
            <Motor d={d} m="glide" />
          </div>
          <section className="panel pair-transport stack">
            <div className="apart">
              <div className="row">
                <Timer size={18} />
                <b>Shared timer</b>
                <Switch
                  name="Shared timer"
                  checked={!!seconds}
                  disabled={p.playing || p.busy || p.fault}
                  on={(b) => p.change({ seconds: b ? Math.min(duration, max) : 0 })}
                />
              </div>
              <div className="row pair-time">
                <strong>
                  {clock(seconds ? Math.max(0, 1000 * seconds - p.elapsed + 999) : p.elapsed)}
                </strong>
                <small>{seconds ? 'remaining' : 'elapsed · no timer'}</small>
              </div>
              <button
                className={stop ? 'stop' : 'primary'}
                disabled={p.stopping || (!stop && (p.busy || p.block || (p.live && !p.enabled)))}
                onClick={() => {
                  if (stop) void p.stop()
                  else void p.start()
                }}
              >
                {stop ? (
                  <Square size={15} fill="currentColor" />
                ) : (
                  <Play size={15} fill="currentColor" />
                )}
                {p.fault
                  ? 'Retry stop'
                  : p.stopping
                    ? 'Stopping…'
                    : stop
                      ? 'Stop both'
                      : p.busy
                        ? 'Please wait…'
                        : p.live
                          ? 'Start both'
                          : 'Simulate both'}
              </button>
            </div>
            {!!seconds && !p.playing && (
              <Range
                name="Paired duration"
                value={seconds}
                min={1}
                max={max}
                unit=" s"
                disabled={p.busy || p.fault}
                on={(n) => {
                  setDuration(n)
                  p.change({ seconds: n })
                }}
              />
            )}
            {p.live && !p.enabled && (
              <div className="alert">
                Both devices and button feeds must be online. Disconnect and reconnect if a feed
                stays unavailable.
              </div>
            )}
            {!p.fault && (p.editing || p.message) && (
              <small role="status">{p.editing ? 'Updating controls…' : p.message}</small>
            )}
          </section>
          <div className="info">
            <ShieldCheck />
            <p>
              Use the Ultra screw-on vacuum cap inside the machine. Verify both physical stops
              without body contact. Network delays can stagger starts or prevent a stop. Keep both
              power controls accessible. Pressure is not measured.
            </p>
          </div>
        </>
      ) : (
        <PairPreview d={d} />
      )}
    </div>
  )
}
