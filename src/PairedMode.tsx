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
  Star,
  Trash2,
} from 'lucide-react'
import { pairFrame } from './pairProject.ts'
import { clock, models } from './engine.ts'
import {
  matchPair,
  networkLabel,
  savedRating,
  type PairSettings,
  type ManualHolds,
  type PairRating,
  pairModels,
  pairMaxSeconds,
  offline,
  type PairModel,
} from './paired.ts'
import { strokeName, valves, type Stroke } from './glide.ts'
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
          ? 'Use both devices in Manual Drive, Autopilot, Session Studio or Media Center. Stop both before disconnecting.'
          : p.trial
            ? 'Paired simulation is active. Stop playback to connect both devices here.'
            : 'Pair AI Ultra and VacuGlide 2 for Manual Drive, Autopilot, Session Studio and Media Center. Enable online mode on both before connecting.'}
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

export function Hold({ d, side, disabled = false }: Props & { side: Stroke; disabled?: boolean }) {
  const p = d.pair
  const end = () => {
    if (p.held === side) p.release()
  }
  return (
    <button
      className={'pair-hold ' + side}
      aria-pressed={p.held === side}
      disabled={disabled || d.balanceState?.uncertain || (!p.arm && p.held !== side)}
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
  if (d.pilot.active)
    return (
      <section className="panel stack pair-overview">
        <h2>
          <Link2 />
          Paired Autopilot · {d.pilot.paused ? 'Paused' : p.live ? 'Live' : 'Simulation'}
        </h2>
        <div className="row wrap">
          <b>{d.nowTitle}</b>
          <small>
            {clock(d.pilot.at)} ·{' '}
            {d.pilot.hidden
              ? 'Preview hidden'
              : 'Ultra ' + d.pilot.current.speed + '% · Glide ' + d.pilot.current.glideSpeed + '%'}
          </small>
        </div>
        <div className="row">
          <button className="primary" onClick={() => d.go(7)}>
            Open Autopilot <ArrowRight size={16} />
          </button>
          <button
            className="secondary"
            disabled={d.pilotBlocked}
            onClick={() => void (d.pilot.running ? d.stop(false) : d.startPilot())}
          >
            {d.pilot.running ? 'Pause Autopilot' : 'Resume Autopilot'}
          </button>
        </div>
      </section>
    )
  if (p.mediaActive)
    return (
      <section className="panel stack pair-overview">
        <div className="apart">
          <h2>
            <Link2 />
            Media Center
          </h2>
          <small>
            {p.live ? 'Playing' : 'Simulating'} · {clock(d.playlist.at)} / {clock(d.mediaEnd)}
          </small>
        </div>
        <strong className="truncate">{d.playlist.item?.name}</strong>
        <div className="pair-overview-values">
          <div className="pair-title">
            <DeviceArt model="ultra" />
            <div>
              <b>Autoblow AI Ultra</b>
              <small>Video sync</small>
            </div>
          </div>
          <div className="pair-title">
            <DeviceArt model="glide" />
            <div>
              <b>VacuGlide 2</b>
              <small>{p.remote.applied ? 'Manual · ' + p.remote.applied + '%' : 'Off'}</small>
            </div>
          </div>
        </div>
        <button className="primary fit" onClick={() => d.go(3)}>
          Open player <ArrowRight />
        </button>
      </section>
    )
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
          <button className="secondary" onClick={() => d.go(7)}>
            Autopilot
          </button>
          <button className="secondary" onClick={() => d.go(2)}>
            Generator
          </button>
          <button className="secondary" onClick={() => d.go(1)}>
            Session studio
          </button>
          <button className="secondary" onClick={() => d.go(3)}>
            Media Center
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

function settingsText(v: PairSettings) {
  return 'Ultra ' + v.ultra + '% · Glide ' + v.glide + '% · Travel ' + v.low + '–' + v.high + '%'
}
function holdText(holds: ManualHolds, side: Stroke) {
  const h = holds[side]
  return (
    strokeName(side) +
    (h
      ? ' × ' +
        h.count +
        ' · Last ' +
        h.lastMs +
        ' ms · Total ' +
        h.totalMs +
        ' ms · ' +
        h.confirmed +
        ' confirmed'
      : ' · None')
  )
}
function reported(v: PairRating['valve']) {
  return v === 'minus' || v === 'plus'
    ? strokeName(v) + ' open'
    : v === 'closed'
      ? 'Both closed'
      : v === 'both'
        ? 'Both open'
        : 'Unknown'
}
function RatingPanel({ d }: Props) {
  const p = d.pair
  const [open, toggle] = useState(false)
  const [score, setScore] = useState(0)
  const [resistance, setResistance] = useState<PairRating['resistance']>()
  const [all, showAll] = useState(false)
  const items = d.data.pairRatings ?? []
  const current = p.state?.values ?? p.state?.lastManual
  const holds = p.state?.holds ?? {}
  const valve = p.state && !offline(p.state.glide) ? valves(p.state.glide) : 'unknown'
  const allowed =
    !!current && !p.busy && !p.editing && !p.held && !p.fault && !d.pairedProject.playing
  const matches = items
    .map((item, index) => ({ item, index, rank: matchPair(p.values, item) }))
    .sort((a, b) => a.rank - b.rank)
  const exact = matches.filter((m) => m.rank === 0)
  const close = matches.filter((m) => m.rank === 1)
  const flags = exact.filter((m) => m.item.resistance === 'yes').length
  const hint = exact.length
    ? exact.length +
      ' exact · ' +
      (exact.reduce((sum, m) => sum + m.item.score, 0) / exact.length).toFixed(1) +
      '/10' +
      (flags ? ' · Resistance reported ' + flags + '×' : '')
    : close.length
      ? close.length + ' nearby'
      : items.length
        ? items.length + ' saved'
        : 'Compare your settings'
  const key = current && settingsText(current)
  useEffect(() => {
    setScore(0)
    setResistance(undefined)
  }, [key, holds.minus?.count, holds.plus?.count, p.state?.since])
  function save() {
    if (!current || !allowed || !score || !resistance) return
    const rating = savedRating({ ...current, holds, valve, score, resistance })
    d.patch({ pairRatings: [rating, ...items] })
    setScore(0)
    setResistance(undefined)
    d.note('Pairing rating saved on this PC.')
  }
  return (
    <section className="panel pair-ratings">
      <div className="apart wrap">
        <div className="row wrap">
          <Star size={16} />
          <b>Pairing ratings</b>
          <small className={flags ? 'rating-flag' : ''}>{hint}</small>
        </div>
        <button className="secondary" aria-expanded={open} onClick={() => toggle(!open)}>
          {open ? 'Close ratings' : current ? 'Rate this pairing' : 'View ratings'}
        </button>
      </div>
      {open && (
        <div className="stack rating-body">
          {current ? (
            <>
              <div className="apart wrap">
                <b>
                  {p.playing ? 'Current settings' : 'Last run'} · {settingsText(current)}
                </b>
                <small>Reported valves · {reported(valve)}</small>
              </div>
              <div className="rating-holds">
                {(['minus', 'plus'] as const).map((side) => (
                  <span key={side}>{holdText(holds, side)}</span>
                ))}
              </div>
              <small>
                Holds cover this run, including earlier speed settings. Times run from request to
                release. Confirmed means the open reply arrived before release.
                {holds.last ? ' Last request was ' + strokeName(holds.last) + '.' : ''} Pressure is
                unavailable.
              </small>
              <div className="rating-scale" role="group" aria-label="Synchrony rating">
                <b>Synchrony</b>
                {Array.from({ length: 10 }, (_, i) => (
                  <button
                    key={i}
                    aria-label={i + 1 + ' out of 10'}
                    className="secondary"
                    aria-pressed={score === i + 1}
                    disabled={!allowed}
                    onClick={() => setScore(i + 1)}
                  >
                    {i + 1}
                  </button>
                ))}
              </div>
              <div className="apart wrap">
                <div className="row wrap">
                  <b>Felt resistance?</b>
                  {(['no', 'unsure', 'yes'] as const).map((v) => (
                    <button
                      key={v}
                      className="secondary"
                      aria-pressed={resistance === v}
                      disabled={!allowed}
                      onClick={() => setResistance(v)}
                    >
                      {v === 'no' ? 'No' : v === 'yes' ? 'Yes' : 'Unsure'}
                    </button>
                  ))}
                </div>
                <button
                  className="primary"
                  onClick={save}
                  disabled={!allowed || !score || !resistance}
                >
                  Save rating
                </button>
              </div>
              {resistance === 'yes' && (
                <small className="rating-flag">
                  Stop both devices if you feel resistance. Review the setup before continuing.
                </small>
              )}
            </>
          ) : (
            <small>
              After a paired Manual Drive run, rate the last confirmed settings from 1 to 10.
              Simulation does not record live settings.
            </small>
          )}
          <small>
            Saved only on this PC. Nearby means the same travel with both speeds within 5 percentage
            points. Ratings never change device settings.
          </small>
          {!!items.length && (
            <div className="rating-list">
              {matches.slice(0, all ? undefined : 3).map(({ item, index, rank }) => (
                <div className="rating-entry" key={index}>
                  <strong>{item.score}/10</strong>
                  <div>
                    <b>
                      {['Exact', 'Nearby', 'One change', 'Saved'][rank]} · {settingsText(item)}
                    </b>
                    <small className={item.resistance === 'yes' ? 'rating-flag' : ''}>
                      Resistance · {item.resistance} · {reported(item.valve)}
                      {item.holds.last ? ' · Last ' + strokeName(item.holds.last) : ' · No holds'}
                    </small>
                    {item.holds.last && (
                      <small>
                        {holdText(item.holds, 'minus')} / {holdText(item.holds, 'plus')}
                      </small>
                    )}
                  </div>
                  <button
                    className="icon"
                    aria-label={'Delete rating ' + (index + 1)}
                    onClick={() => d.patch({ pairRatings: items.filter((_, i) => i !== index) })}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
              {items.length > 3 && (
                <button className="textbtn" onClick={() => showAll(!all)}>
                  {all ? 'Show fewer' : 'All ' + items.length + ' ratings'}
                </button>
              )}
            </div>
          )}
        </div>
      )}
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
  if (d.pilot.running)
    return (
      <section className="panel stack">
        <h2>Paired Autopilot</h2>
        <p>Stop both devices before starting Manual Drive.</p>
        <button className="secondary fit" onClick={() => d.go(7)}>
          Open Autopilot
        </button>
      </section>
    )
  if (p.mediaActive || p.state?.media)
    return (
      <section className="panel stack">
        <h2>Media Center</h2>
        <p>Use the Glide controls beside the player. Stop both before starting Manual Drive.</p>
        <button className="secondary fit" onClick={() => d.go(3)}>
          Open player <ArrowRight size={15} />
        </button>
      </section>
    )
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
        {p.state?.timingLog === 'recording' && <small>Logging paired timing on this PC</small>}
        {p.state?.timingLog === 'error' && (
          <small role="status">
            Timing log may be incomplete. Check the timing folder in Settings.
          </small>
        )}
        {p.state && p.state.networkCheck !== 'off' && (
          <div className="apart wrap">
            <small role="status">{networkLabel(p.state.networkCheck)}</small>
            <button className="textbtn" onClick={p.openReports}>
              Open network reports <ArrowRight size={14} />
            </button>
          </div>
        )}
        {!p.fault && (p.editing || p.message) && (
          <small role="status">{p.editing ? 'Updating controls…' : p.message}</small>
        )}
      </section>
      <RatingPanel d={d} />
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
