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
} from 'lucide-react'
import { pairFrame } from './pairProject.ts'
import { clock, models } from './engine.ts'
import { pairModels, pairMaxSeconds, offline, type PairModel } from './paired.ts'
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
          ? 'Use both devices in Manual Drive or Session Studio. Stop both before disconnecting.'
          : p.trial
            ? 'Manual Drive is in simulation. You can connect both devices here after stopping.'
            : 'Use AI Ultra and VacuGlide 2 together in Manual Drive or Session Studio. Enable online mode on each device before connecting.'}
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
  const p = d.pair,
    q = d.pairedProject
  const frame =
    !p.playing && q.timeline && (p.studio || q.playing || q.at > 0)
      ? pairFrame(q.timeline, q.at)
      : undefined
  return (
    <section className="panel stack pair-overview">
      <div className="apart">
        <h2>
          <Link2 />
          {frame ? q.project.title : 'Paired Mode'}
        </h2>
        <small>
          {frame
            ? (p.studio
                ? 'Studio · ' + p.state?.phase
                : q.playing
                  ? 'Studio simulation'
                  : 'Simulation paused') +
              ' · ' +
              clock(q.at)
            : p.fault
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
                {frame ? Math.round(frame[m]) + '% planned speed' : p.values[m] + '% speed'} ·{' '}
                {frame
                  ? m === 'ultra'
                    ? Math.round(frame.pos) + '% position'
                    : frame.event
                      ? strokeName(frame.event.side)
                      : 'Valves closed'
                  : m === 'ultra'
                    ? p.values.low + '–' + p.values.high + '% travel'
                    : p.held
                      ? strokeName(p.held)
                      : 'Manual valves'}
              </small>
            </div>
          </div>
        ))}
      </div>
      {frame && (
        <div className="apart">
          <small>
            Phase {frame.span.index + 1} · {frame.span.step.name} ·{' '}
            {p.studio ? 'Live pair · Planned motion' : 'No device commands'}
          </small>
          {p.studio ? (
            <button className="textbtn" onClick={() => d.go(1)}>
              Open live session
            </button>
          ) : (
            <button className="textbtn" onClick={q.toggle}>
              {q.playing ? 'Pause simulation' : 'Resume simulation'}
            </button>
          )}
        </div>
      )}
      <div className="apart wrap">
        <div className="row wrap">
          <button className="secondary" onClick={() => d.go(2)}>
            Generator
          </button>
          <button className="secondary" onClick={() => d.go(1)}>
            Session studio
          </button>
          <button className="secondary" onClick={() => d.go(4)}>
            Library
          </button>
        </div>
        <button className="secondary" onClick={() => d.go(6)}>
          Open Manual Drive <ArrowRight />
        </button>
      </div>
    </section>
  )
}

export function PairedMode({ d }: Props) {
  const p = d.pair
  const [duration, setDuration] = useState(p.values.seconds || 30)
  const max = pairMaxSeconds(p.limits)
  const seconds = p.values.seconds
  const release = useRef(p.release)
  release.current = p.release
  useEffect(() => () => release.current(), [])
  if (p.studioBusy)
    return (
      <section className="panel stack">
        <h2>
          <Link2 />
          Paired Session Studio
        </h2>
        <p>Stop both tracks in Session Studio before starting Manual Drive.</p>
        <button className="secondary fit" onClick={() => d.go(1)}>
          Open session <ArrowRight size={15} />
        </button>
      </section>
    )
  const stop = p.playing || p.fault || p.state?.phase === 'starting'
  return (
    <div className="stack paired-mode">
      {d.pairedProject.playing && (
        <small>Pause the Studio simulation before starting Manual Drive.</small>
      )}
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
            disabled={
              p.stopping ||
              (!stop && (d.pairedProject.playing || p.busy || p.block || (p.live && !p.enabled)))
            }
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
            Both devices and button feeds must be online. Disconnect and reconnect if a feed stays
            unavailable.
          </div>
        )}
        {!p.fault && (p.editing || p.message) && (
          <small role="status">{p.editing ? 'Updating controls…' : p.message}</small>
        )}
      </section>
      <div className="info">
        <ShieldCheck />
        <p>
          Use the Ultra screw-on vacuum cap inside the machine. Verify both physical stops without
          body contact. Network delays can stagger starts or prevent a stop. Keep both power
          controls accessible. Pressure is not measured.
        </p>
      </div>
    </div>
  )
}
