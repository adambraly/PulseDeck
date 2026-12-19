import React from 'react'
import {
  ArrowRight,
  ArrowUpRight,
  Gauge,
  Orbit,
  Play,
  Pause,
  Clapperboard,
  SlidersVertical,
  Square,
  Timer,
  Radio,
  AudioLines,
  ChevronRight,
  Edit3,
  Heart,
  Layers3,
  SlidersHorizontal,
  RotateCcw,
  SquareActivity,
} from 'lucide-react'
import { planLabel, profiles, phaseLabel } from './profiles.ts'
import { valveLabel } from './glide.ts'
import { locate, defaults, sample, clock, duration, models } from './engine.ts'
import { vacuumLabel } from './pressure.ts'
import { VacuumLimit } from './Pump.tsx'
import type { Deck } from './useDeck.ts'
import { Dual, Range, Stats, Timebar, PlayButton, Phases, Cover } from './ui.tsx'
import { Ribbon, accents } from './visuals.tsx'
export function Favorite({ d }: { d: Deck }) {
  const liked = d.data.favorites.includes(d.plan.id)
  return (
    <button
      className={'icon heart ' + (liked ? 'liked' : '')}
      title={liked ? 'Remove from favorites' : 'Add to favorites'}
      aria-label="Favorite"
      onClick={() => {
        if (!d.list.some((p) => p.id === d.plan.id))
          return d.note('Save this session to your library first.')
        d.favorite(d.plan.id)
      }}
    >
      <Heart size={18} fill={liked ? 'currentColor' : 'none'} />
    </button>
  )
}
export function Transport({ d, mode = 'session' }: { d: Deck; mode?: 'session' | 'media' }) {
  const media = mode === 'media',
    playing = media ? d.mediaPlaying : d.playing
  const reason = media ? d.mediaPrepared.issue : d.reason
  return (
    <PlayButton
      playing={playing}
      busy={media ? d.mediaBusy : d.busy}
      on={() => void d.play(mode)}
      disabled={
        !playing &&
        (!!d.warning ||
          !!reason ||
          d.seeking ||
          d.updating ||
          (media &&
            (d.playlist.loading ||
              d.otherPairMode ||
              d.pair.fault ||
              (d.pair.live && !d.pair.enabled))))
      }
      label={
        media && d.pair.live
          ? d.playlist.at
            ? 'Resume Ultra'
            : 'Start Ultra'
          : d.device
            ? 'Start device'
            : media
              ? d.playlist.at
                ? 'Resume sync'
                : 'Play synced'
              : d.at
                ? 'Resume'
                : 'Play session'
      }
    />
  )
}
export function Bar({ d }: { d: Deck }) {
  return (
    <Timebar plan={d.plan} at={d.at} seek={d.seek} disabled={d.busy || (!!d.device && d.playing)} />
  )
}
export function Covers({ d, items }: { d: Deck; items: Deck['list'] }) {
  return (
    <div className="covers">
      {items.map((p) => (
        <Cover
          key={p.id}
          plan={p}
          detail={planLabel(p, d.model)}
          pick={() => d.pick(p)}
          fav={d.data.favorites.includes(p.id)}
          toggle={() => d.favorite(p.id)}
        />
      ))}
    </div>
  )
}
function Status({ d }: { d: Deck }) {
  const s = d.prepared.payload?.actions
  const at = d.at
  const t = sample(
    s || [
      { at: 0, pos: 0 },
      { at: 1, pos: 0 },
    ],
    Math.max(0, at + d.limits.offset),
  )
  const reading =
    d.model === 'glide'
      ? Math.min(100, Math.round(t.velocity / 6)) + '% speed'
      : Math.round(t.pos) + '% position'
  return (
    <div className="reading">
      <SquareActivity size={15} />
      Preview · {reading}
    </div>
  )
}
export function Dashboard({ d }: { d: Deck }) {
  const { plan, playing, at, go, device, limits, adjust } = d
  const locked = d.locked || d.pilot.running || d.drivePlaying || (d.pump && d.mediaPlaying)
  const drive = d.now === 'drive',
    media = d.now === 'media',
    auto = d.now === 'autopilot',
    session = !media && !drive && !auto
  const { current, settings } = d.pilot
  const pilotText =
    d.model === 'glide'
      ? (d.pilot.hidden ? settings.min + '–' + settings.max : current.speed) +
        '% speed · ' +
        (settings.cadence === 'Off' || d.mutedPulses || d.pilot.view.override
          ? 'Valves manual'
          : settings.cadence + ' pulses')
      : d.pilot.hidden && !d.pilot.view.override
        ? settings.min + '–' + settings.max + '% speed · ' + settings.area + ' travel'
        : current.speed + '% speed · ' + current.low + '–' + current.high + '% travel'
  const clip = d.playlist.item
  const theme = auto ? 2 : drive ? 3 : media ? 1 : plan.theme
  const elapsed = d.now ? d.nowAt : at
  const total = d.now ? d.nowEnd : duration(plan)
  const title = d.now ? d.nowTitle : plan.title
  const manualText =
    d.applied && 'targetInHg' in d.applied
      ? d.applied.targetInHg.toFixed(1) + ' inHg target'
      : d.applied
        ? d.applied.speed +
          '% speed' +
          (d.model === 'ultra'
            ? ' · ' + d.applied.low + '–' + d.applied.high + '% travel'
            : d.device
              ? ' · ' + valveLabel(d.device)
              : '')
        : 'Speed & travel'
  const profile = profiles[d.model]
  const paired = clip?.link?.plan
  const mediaText = paired && !d.mediaPrepared.issue ? planLabel(paired, d.model) : profile.media
  const state = d.owner ? (d.device ? 'Live' : 'Playing') : d.now ? 'Paused' : 'Ready'
  const mode = auto
    ? 'Autopilot'
    : drive
      ? 'Manual Drive'
      : media
        ? 'Media Center'
        : 'Session studio'
  const cards = [
    {
      page: 1,
      name: 'Session studio',
      icon: SlidersVertical,
      detail: plan.title,
      info: clock(duration(plan)) + ' · ' + planLabel(plan, d.model),
      color: '#ff816a',
    },
    {
      page: 6,
      name: 'Manual Drive',
      icon: Gauge,
      detail: drive
        ? manualText
        : d.pump
          ? 'Hold a vacuum target'
          : d.model === 'ultra'
            ? 'Speed & travel'
            : 'Speed & stroke',
      info: drive
        ? total
          ? clock(Math.max(0, total - elapsed)) + ' left'
          : 'No timer'
        : models[d.model],
      color: '#50dac4',
    },
    ...(d.pilotAvailable
      ? [
          {
            page: 7,
            name: 'Autopilot',
            icon: Orbit,
            detail: auto
              ? title
              : settings.intensity +
                ' · ' +
                (d.model === 'glide' ? settings.cadence : settings.area),
            info: auto ? pilotText : 'Automatic patterns',
            color: '#77bcff',
          },
        ]
      : []),
    {
      page: 3,
      name: 'Media Center',
      icon: Clapperboard,
      detail: clip?.name ?? 'Add a local video',
      info: clip ? (d.mediaPrepared.issue ? 'Check pairing' : mediaText) : profile.media,
      color: '#b298ff',
    },
  ]
  return (
    <div className="stack dash">
      <section
        className={'hero overview ' + (title.length > 20 ? 'long-title' : '')}
        style={{ '--hue': accents[theme] } as React.CSSProperties}
      >
        <Ribbon theme={theme} animate={!!d.owner && !d.data.reduce} />
        <div className="hero-top">
          <div className="eyebrow">
            <AudioLines size={18} />
            {state} · {mode} · {models[d.model]}
          </div>
          {session && <Favorite d={d} />}
        </div>
        <h2 title={title}>{title || 'Untitled'}</h2>
        {session ? (
          <div className="row hero-session-stats">
            <Stats plan={plan} />
            <small className="truncate">
              {plan.points
                ? planLabel(plan, d.model)
                : phaseLabel(
                    locate(plan, Math.max(0, at + limits.offset)).s,
                    d.model,
                    limits.speed,
                  )}
            </small>
          </div>
        ) : (
          <div className="stats">
            <Radio />
            {auto ? pilotText : drive ? manualText : mediaText}
            <i />
            <Timer />
            {(drive || auto) && !total ? 'No timer' : clock(total)}
          </div>
        )}
        <div className="row hero-buttons">
          {auto ? (
            <button
              className="primary"
              disabled={d.busy || !!d.warning}
              onClick={() => void (d.pilot.running ? d.stop(false) : d.startPilot())}
            >
              {d.pilot.running ? (
                <>
                  <Pause />
                  Pause
                </>
              ) : (
                <>
                  <Play />
                  Resume Autopilot
                </>
              )}
            </button>
          ) : drive ? (
            <button className="primary" onClick={() => void d.stop()}>
              <Square size={14} fill="currentColor" />
              {d.pump ? 'Release & stop' : 'End run'}
            </button>
          ) : (
            <Transport d={d} mode={media ? 'media' : 'session'} />
          )}
          <button className="secondary" onClick={() => go(session ? 1 : d.nowPage)}>
            {session ? <Edit3 /> : <ArrowUpRight />}
            {auto
              ? 'Open Autopilot'
              : drive
                ? 'Open controls'
                : media
                  ? 'Open player'
                  : 'Edit session'}
          </button>
        </div>
        {session ? (
          <Bar d={d} />
        ) : (
          <div className="timebar">
            <span>{clock(elapsed)}</span>
            <div className="overview-progress">
              <i
                style={{
                  width: total ? Math.min(100, (elapsed / total) * 100) + '%' : '100%',
                  opacity: total ? 1 : 0.35,
                }}
              />
            </div>
            <span>{total ? clock(total) : 'Continuous'}</span>
          </div>
        )}
      </section>
      <div className={'mode-cards' + (d.pilotAvailable ? ' with-pilot' : '')}>
        {cards.map((c) => (
          <button
            key={c.page}
            className={'mode-card ' + (d.owner && d.nowPage === c.page ? 'is-active' : '')}
            style={{ '--tint': c.color } as React.CSSProperties}
            onClick={() => go(c.page)}
          >
            <div className="apart">
              <span className="mode-icon">
                <c.icon size={19} />
              </span>
              {d.owner && d.nowPage === c.page ? (
                <span className="live-mark">Playing</span>
              ) : (
                <ArrowUpRight size={17} />
              )}
            </div>
            <strong>{c.name}</strong>
            <span className="truncate" title={c.detail}>
              {c.detail}
            </span>
            <small>{c.info}</small>
          </button>
        ))}
      </div>
      {session && d.prepared.issue && (
        <button className="alert" onClick={() => go(5)}>
          {d.prepared.issue}
          <ChevronRight />
        </button>
      )}
      <details className="session-options">
        <summary>
          <SlidersHorizontal size={17} />
          Session controls <span className="spacer" />
          <small>
            {d.pump
              ? 'Vacuum limit ' + vacuumLabel(limits.vacuum)
              : limits.speed +
                '% speed cap' +
                (d.model === 'ultra' ? ' · ' + limits.low + '–' + limits.high + '% travel' : '')}
          </small>
          <ChevronRight size={17} />
        </summary>
        <div className="split">
          <section className="panel controls">
            <div className="apart">
              <h2>
                <SlidersHorizontal />
                Quick controls
              </h2>
              <button
                className="icon"
                title="Reset controls"
                aria-label="Reset controls"
                disabled={locked}
                onClick={() =>
                  adjust(
                    d.pump
                      ? { vacuum: 0, offset: 0 }
                      : d.model === 'glide'
                        ? { speed: defaults.speed, offset: 0 }
                        : {
                            speed: defaults.speed,
                            low: defaults.low,
                            high: defaults.high,
                            offset: 0,
                          },
                  )
                }
              >
                <RotateCcw size={16} />
              </button>
            </div>
            {d.pump ? (
              <VacuumLimit d={d} />
            ) : (
              <Range
                name="Speed limit"
                disabled={locked}
                value={limits.speed}
                min={1}
                on={(speed) => adjust({ speed })}
              />
            )}
            {d.model === 'ultra' ? (
              <Dual
                low={limits.low}
                high={limits.high}
                disabled={locked}
                on={(low, high) => adjust({ low, high })}
              />
            ) : (
              <Range
                name="Sync offset"
                min={-2000}
                max={2000}
                step={10}
                unit=" ms"
                value={limits.offset}
                disabled={locked}
                on={(offset) => adjust({ offset })}
              />
            )}
            <div className="apart control-foot">
              {d.pump ? <small>Holds use their own targets.</small> : <Status d={d} />}
              <button className="textbtn" disabled={locked} onClick={() => d.go(6)}>
                Manual Drive <ArrowUpRight size={15} />
              </button>
            </div>
          </section>
          <section className="panel phase-card">
            <div className="apart">
              <h2>
                <Layers3 />
                {d.pump
                  ? 'Pressure phases'
                  : d.model === 'glide'
                    ? 'Speed & valves'
                    : 'Motion phases'}
              </h2>
              <button className="textbtn" onClick={() => go(1)}>
                Edit <ChevronRight size={14} />
              </button>
            </div>
            <Phases
              plan={plan}
              at={at}
              playing={playing}
              seek={d.seek}
              locked={d.busy || (!!device && playing)}
            />
          </section>
        </div>
      </details>
      <div className="apart quick-title">
        <h2>Quick start</h2>
        <button className="textbtn muted" onClick={() => go(4)}>
          View library <ArrowRight size={15} />
        </button>
      </div>
      <Covers d={d} items={d.starters.filter((p) => p.id !== plan.id).slice(0, 3)} />
    </div>
  )
}
