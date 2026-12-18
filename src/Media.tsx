import { useRef, useState, useEffect, useLayoutEffect } from 'react'
import {
  Check,
  ChevronRight,
  Clock3,
  FileUp,
  FileVideo,
  Film,
  FolderOpen,
  FastForward,
  Link2,
  ListMusic,
  Maximize,
  Minimize,
  Rewind,
  Scaling,
  TriangleAlert,
  Unlink,
  Volume2,
  VolumeX,
  X,
  RotateCcw,
} from 'lucide-react'
import { networkLabel } from './paired.ts'
import { MediaGlide } from './MediaGlide.tsx'
import { PumpMeter } from './Pump.tsx'
import type { Deck } from './useDeck.ts'
import { profiles, hasValves, compatible } from './profiles.ts'
import { models, duration, clock, clamp } from './engine.ts'
import { asSeconds, fitEligible, showTime, tolerance } from './sync.ts'
import { Range, Dual, Switch, Modal, StopButton } from './ui.tsx'
import { Transport } from './dashboard.tsx'

function Timeline({
  total,
  value,
  disabled,
  on,
}: {
  total: number
  value: number
  disabled: boolean
  on: (v: number) => void
}) {
  const [preview, change] = useState<number | null>(null)
  const dragging = useRef(false)
  const at = clamp(preview ?? value, 0, total)
  return (
    <div className="media-line">
      <span>{clock(at)}</span>
      <div className="scrubber">
        <div>
          <b style={{ width: (total ? (100 * at) / total : 0) + '%' }} />
        </div>
        <input
          type="range"
          min={0}
          max={total || 1}
          step="1"
          value={Math.round(at)}
          disabled={disabled || !total}
          aria-label="Video position"
          title="Seek video and script together"
          aria-valuetext={clock(at) + ' of ' + clock(total)}
          onPointerDown={(e) => {
            dragging.current = true
            e.currentTarget.setPointerCapture(e.pointerId)
          }}
          onChange={(e) => {
            const next = Number(e.target.value)
            if (dragging.current) change(next)
            else on(next)
          }}
          onPointerUp={(e) => {
            if (!dragging.current) return
            dragging.current = false
            change(null)
            on(+e.currentTarget.value)
          }}
          onLostPointerCapture={() => {
            dragging.current = false
            change(null)
          }}
          onPointerCancel={() => {
            dragging.current = false
            change(null)
          }}
          onKeyDown={(e) => {
            if (['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].includes(e.key)) {
              e.preventDefault()
              if (!e.repeat)
                on(
                  at +
                    (e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? -1 : 1) *
                      (e.shiftKey ? 5000 : 1000),
                )
            }
          }}
        />
      </div>
      <span title={showTime(total)}>{clock(total)}</span>
    </div>
  )
}
function useFullscreen(available: boolean, playing: boolean, note: Deck['note']) {
  const [requested, setRequested] = useState(false)
  const [idle, setIdle] = useState(false)
  const full = requested && available
  const toggle = () => setRequested((v) => available && !v)
  const notify = useRef(note)
  notify.current = note
  useEffect(() => {
    if (!available) setRequested(false)
  }, [available])
  useEffect(() => {
    if (!full) return
    let active = true
    void window.pulse
      .fullscreen(true)
      .then((ok) => {
        if (!ok && active) {
          setRequested(false)
          notify.current('Could not enter fullscreen.')
        }
      })
      .catch(() => {
        if (active) {
          setRequested(false)
          notify.current('Could not enter fullscreen.')
        }
      })
    return () => {
      active = false
      void window.pulse
        .fullscreen(false)
        .catch(() => notify.current('Could not restore the window.'))
    }
  }, [full])
  useLayoutEffect(() => {
    if (!full) return
    // Consume the key before the window-wide playback shortcuts run.
    function exitFullscreen(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      e.preventDefault()
      e.stopImmediatePropagation()
      setRequested(false)
    }
    window.addEventListener('keydown', exitFullscreen, true)
    return () => window.removeEventListener('keydown', exitFullscreen, true)
  }, [full])
  useEffect(() => {
    if (!available) return
    function key(e: KeyboardEvent) {
      if (e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.altKey || e.metaKey || e.shiftKey) return
      if (
        document.querySelector('dialog[open]') ||
        (e.target as Element).closest('input:not([type="range"]),select,textarea')
      )
        return
      e.preventDefault()
      setRequested((v) => !v)
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [available])
  useEffect(() => {
    setIdle(false)
    if (!full || !playing) return
    let timer: number
    function reveal() {
      setIdle(false)
      window.clearTimeout(timer)
      timer = window.setTimeout(() => setIdle(true), 2600)
    }
    reveal()
    window.addEventListener('pointermove', reveal)
    window.addEventListener('pointerdown', reveal)
    window.addEventListener('keydown', reveal)
    return () => {
      window.clearTimeout(timer)
      window.removeEventListener('pointermove', reveal)
      window.removeEventListener('pointerdown', reveal)
      window.removeEventListener('keydown', reveal)
    }
  }, [full, playing])
  return { full, toggle, idle }
}
export function Media({ d }: { d: Deck }) {
  const [mute, setMute] = useState(false)
  const [volume, setVolume] = useState(60)
  const level = mute ? 0 : volume
  const files = useRef<HTMLInputElement>(null),
    scripts = useRef<HTMLInputElement>(null)
  const q = d.playlist,
    clip = q.item,
    link = clip?.link
  const length = link ? duration(link.original) : 0
  const model = d.mediaModel,
    pump = model === 'pump',
    paired = d.pair.engaged
  const profile = profiles[model]
  const blocked = d.mediaPrepared.issue
  const canExpand = !!(
    d.inMedia &&
    clip &&
    !blocked &&
    !d.warning &&
    !d.pair.fault &&
    !d.otherPairMode &&
    (!d.owner || d.mediaPlaying)
  )
  const { full, toggle, idle } = useFullscreen(canExpand, d.mediaPlaying, d.note)
  useLayoutEffect(() => {
    if (q.media.current) q.media.current.volume = volume / 100
  }, [q.media, clip?.url, volume])
  const scrubLocked =
    d.mediaBusy ||
    d.seeking ||
    !!d.pair.remote.adjusting ||
    !!d.pair.held ||
    !!d.warning ||
    q.loading ||
    (d.mediaPlaying && !d.liveSeek)
  const gap = clip ? Math.abs(clip.ms - length) : 0
  const open = () => files.current?.click()
  const pair = () => scripts.current?.click()
  const shorter = !!clip && length < clip.ms
  const endChange =
    asSeconds(gap) +
    (shorter
      ? model === 'glide'
        ? ' stopped at the end'
        : ' hold at the end'
      : ' trimmed from the end')
  return (
    <div className="stack media-center" hidden={!d.inMedia}>
      <input
        type="file"
        aria-label="Load local videos"
        hidden
        multiple
        ref={files}
        accept={pump ? 'video/*,.mkv,.pulse.json' : 'video/*,.mkv,.funscript,.csv,.pulse.json'}
        onChange={(e) => {
          void q.add(Array.from(e.target.files || []))
          e.target.value = ''
        }}
      />
      <input
        type="file"
        aria-label="Pair script file"
        hidden
        ref={scripts}
        accept={pump ? '.pulse.json' : '.funscript,.csv,.json'}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void q.importScript(f)
          e.target.value = ''
        }}
      />
      <div className="row wrap">
        <button className="primary" onClick={open} disabled={d.mediaLocked}>
          <FolderOpen />
          {q.loading ? 'Reading files…' : 'Add videos'}
        </button>
        <button className="secondary" onClick={pair} disabled={d.mediaLocked}>
          <FileUp />
          {pump ? 'Import pressure project' : 'Import script'}
        </button>
        <small className="media-model">
          {paired ? 'AI Ultra · Video sync' : models[model] + ' · ' + profile.media}
        </small>
      </div>
      <section
        className={
          'panel player' +
          (paired ? ' paired-video' : '') +
          (full ? ' fullscreen' : '') +
          (full && idle ? ' idle' : '')
        }
      >
        {full && (
          <div className="screen-status row">
            {pump ? (
              <PumpMeter d={d} />
            ) : (
              <span>
                {d.device || d.pair.live ? 'Live' : 'Simulation'} ·{' '}
                {paired ? 'AI Ultra + VacuGlide 2' : models[model]}
              </span>
            )}
            <StopButton both={paired} showShortcut={false} on={() => void d.stop()} />
          </div>
        )}
        <div className="movie-body">
          <div className="video">
            {clip ? (
              <video
                ref={q.media}
                key={clip.url}
                src={clip.url}
                muted={mute}
                onDoubleClick={toggle}
                playsInline
                disablePictureInPicture
                preload="auto"
                onLoadedMetadata={(e) => q.metadata(clip.url, e.currentTarget.duration)}
                onDurationChange={(e) => {
                  if (
                    e.currentTarget.readyState >= 1 &&
                    Math.round(e.currentTarget.duration * 1000) !== clip.ms
                  ) {
                    d.interrupted('Video timing changed. Check the pairing.')
                    q.metadata(clip.url, e.currentTarget.duration)
                  }
                }}
                onEnded={() => {
                  if (d.mediaPlaying && !d.seeking) void d.stop()
                }}
                onError={() => {
                  q.metadata(clip.url, 0, true)
                  d.interrupted('Cannot play this file.')
                }}
                onWaiting={() => {
                  if (d.device || d.pair.live)
                    d.interrupted('Video buffered. Check the device before resuming.')
                }}
                onPause={(e) => {
                  if (!e.currentTarget.ended) d.interrupted('Playback paused.')
                }}
              />
            ) : (
              <button className="empty-video" disabled={d.mediaLocked} onClick={open}>
                <Film size={36} />
                <strong>Choose a local video</strong>
                <p>{profile.formats}. Matching files in the same folder pair automatically.</p>
                <small>
                  You can also select videos and scripts together. The playlist clears on exit.
                </small>
              </button>
            )}
            {clip?.videoError && <p className="video-error">{clip.videoError}</p>}
          </div>
          {clip && (
            <>
              <div className="playback-bar">
                <Timeline
                  key={clip.url}
                  value={q.at}
                  total={clip.ms}
                  disabled={scrubLocked}
                  on={d.seekMedia}
                />
                <div className="row play-controls">
                  <Transport d={d} mode="media" />
                  <button
                    className="icon"
                    title="Back 5 seconds"
                    disabled={scrubLocked}
                    onClick={() => void d.seekMedia(q.at - 5000)}
                  >
                    <Rewind />
                  </button>
                  <button
                    className="icon"
                    title="Forward 5 seconds"
                    disabled={scrubLocked}
                    onClick={() => void d.seekMedia(q.at + 5000)}
                  >
                    <FastForward />
                  </button>
                  <span className="spacer" />
                  <div className="row sound">
                    <button
                      className="icon"
                      aria-label={mute ? 'Unmute' : 'Mute'}
                      title={mute ? 'Unmute' : 'Mute'}
                      onClick={() => setMute(!mute)}
                    >
                      {mute ? <VolumeX /> : <Volume2 />}
                    </button>
                    <div className="range">
                      <input
                        type="range"
                        min={0}
                        max={100}
                        step={1}
                        aria-label="Volume"
                        aria-valuetext={level + '%'}
                        title={'Volume ' + level + '%'}
                        value={level}
                        style={{ '--p': level + '%' } as React.CSSProperties}
                        onChange={(e) => {
                          const value = Number(e.currentTarget.value)
                          if (value) setVolume(value)
                          setMute(value === 0)
                        }}
                      />
                    </div>
                    <small>{level}%</small>
                  </div>
                  <button
                    className="icon screen-button"
                    disabled={!canExpand}
                    aria-label={full ? 'Exit fullscreen' : 'Enter fullscreen'}
                    title={full ? 'Exit fullscreen (Esc or F)' : 'Enter fullscreen (F)'}
                    onClick={toggle}
                  >
                    {full ? <Minimize /> : <Maximize />}
                  </button>
                </div>
              </div>
              <div className="file-line">
                <FileVideo />
                <strong className="truncate" title={clip.name}>
                  {clip.name}
                </strong>
                <small title={showTime(clip.ms)}>{clock(clip.ms)}</small>
              </div>
              <div className="file-line pairing">
                <Link2 />
                <span className="truncate" title={link?.name}>
                  {link?.name || (pump ? 'No pressure project paired' : 'No script paired')}
                </span>
                {link && <small>{link.kind}</small>}
                {link && <small title={showTime(length)}>{clock(length)}</small>}
                {link && (
                  <button
                    className="icon"
                    disabled={d.mediaLocked}
                    onClick={() => q.pair()}
                    title="Unpair script"
                  >
                    <Unlink />
                  </button>
                )}
              </div>
              <div className={'sync-info ' + (blocked ? 'mismatch' : 'ready')} role="status">
                {blocked ? <TriangleAlert size={16} /> : <Check size={16} />}
                <span className="grow">
                  {blocked ||
                    (d.seeking
                      ? 'Seeking…'
                      : link?.kind === 'Fitted'
                        ? 'Original timing · ' + endChange
                        : 'Paired' + (gap ? ' · ' + asSeconds(gap) + ' difference' : ''))}
                </span>
                {link &&
                  compatible(link.plan, model) &&
                  (link.kind === 'Fitted' || fitEligible(link.original, clip.ms)) && (
                    <button
                      disabled={d.mediaLocked}
                      className="textbtn"
                      onClick={() => (link.kind === 'Fitted' ? q.fit() : d.show('fit'))}
                    >
                      <Scaling size={15} />
                      {link.kind === 'Fitted' ? 'Undo fit' : 'Fit to video'}
                    </button>
                  )}
                {blocked && (
                  <button className="textbtn" disabled={d.mediaLocked} onClick={pair}>
                    {link ? 'Replace' : pump ? 'Pair project' : 'Pair script'}
                    <ChevronRight size={14} />
                  </button>
                )}
              </div>
              {link && !blocked && pump && (
                <div className="source-hint">
                  Pressure routine · Vacuum limit applies · Pause before seeking
                </div>
              )}
              {link && !blocked && model === 'glide' && (
                <div className="source-hint">
                  {hasValves(link.plan)
                    ? 'Timed valves enabled · Keep PulseDeck open'
                    : 'Motor speed only · Both valves closed'}
                </div>
              )}
              {link && !blocked && !pump && (
                <div className="source-hint">
                  {d.original
                    ? model === 'glide'
                      ? 'Original motion · Full script speed · Dashboard limits off'
                      : 'Original motion · Full script speed and travel · Dashboard limits off'
                    : d.mediaOptions.custom
                      ? 'Media limits active · ' +
                        d.mediaLimits.speed +
                        '% speed' +
                        (model === 'ultra'
                          ? ' · ' + d.mediaLimits.low + '–' + d.mediaLimits.high + '% travel'
                          : '')
                      : 'Motion from project · Dashboard limits off'}
                </div>
              )}
            </>
          )}
        </div>
        {paired && d.inMedia && <MediaGlide d={d} full={full} />}
      </section>
      {paired && d.pair.state && d.pair.state.networkCheck !== 'off' && (
        <div className="apart wrap">
          <small>{networkLabel(d.pair.state.networkCheck)}</small>
          <button className="textbtn" onClick={d.pair.openReports}>
            Open network reports <FolderOpen size={14} />
          </button>
        </div>
      )}
      {paired && d.pair.message && !d.pair.fault && !d.mediaPlaying && !d.otherPairMode && (
        <small role="status">{d.pair.message}</small>
      )}
      {clip && (
        <section className="panel stack sync-settings">
          <div className="apart">
            <h2>
              <Clock3 />
              Sync timing
            </h2>
            <button className="textbtn" disabled={d.mediaLocked} onClick={() => q.adjust(0)}>
              <RotateCcw size={14} />
              Reset
            </button>
          </div>
          {!pump && (
            <>
              <div className="apart">
                <div>
                  <strong>Custom media limits</strong>
                  <p>
                    {model === 'glide'
                      ? 'VacuGlide 2 uses script speed. Turn on to limit speed for media playback. Only PulseDeck projects with timed valves add stroke adjustments.'
                      : 'Off sends the original script timing and positions for device conversion. Turn on to limit speed and travel separately.'}
                  </p>
                </div>
                <Switch
                  name="Custom media limits"
                  disabled={d.mediaLocked}
                  checked={d.mediaOptions.custom}
                  on={(custom) => d.setMediaOptions({ ...d.mediaOptions, custom })}
                />
              </div>
              {d.mediaOptions.custom && (
                <>
                  <Range
                    name="Media speed limit"
                    min={1}
                    value={d.mediaLimits.speed}
                    disabled={d.mediaLocked}
                    on={(speed) => d.setMediaOptions({ ...d.mediaOptions, speed })}
                  />
                  {model === 'ultra' && (
                    <Dual
                      low={d.mediaLimits.low}
                      high={d.mediaLimits.high}
                      disabled={d.mediaLocked}
                      on={(low, high) => d.setMediaOptions({ ...d.mediaOptions, low, high })}
                    />
                  )}
                  <small>
                    Custom limits adapt motion to device timing. The original file is unchanged.
                  </small>
                </>
              )}
            </>
          )}
          <Range
            name="Device offset"
            min={-2000}
            max={2000}
            unit=" ms"
            step={10}
            value={q.offset}
            on={q.adjust}
            disabled={d.mediaLocked}
          />
          <p>
            The video sets the clock.{' '}
            {pump
              ? 'Pause before seeking on VacuPump.'
              : 'Drag the timeline to seek the video and script together.'}{' '}
            Leave offset at zero unless there is a constant delay. A positive offset moves the
            device ahead. Adjust while paused.{' '}
            {clip.ms
              ? 'Allowed length difference for this video is ' +
                asSeconds(tolerance(clip.ms)) +
                '. '
              : ''}
            Check that the script is for the same edit.
          </p>
        </section>
      )}
      {!!clip && (
        <section className="panel stack">
          <h2>
            <ListMusic />
            Playlist
          </h2>
          {q.clips.map((v, i) => (
            <div key={v.url} className="row">
              <button
                className={'textbtn truncate ' + (q.index === i ? '' : 'muted')}
                onClick={() => q.select(i)}
                disabled={d.mediaLocked}
              >
                <FileVideo />
                <span className="truncate">{v.name}</span>
              </button>
              <span className="spacer" />
              <small className="truncate" title={v.link?.name}>
                {v.link && !compatible(v.link.plan, model)
                  ? 'Different device'
                  : v.link?.name || 'Unpaired'}
              </small>
              <button
                className="icon"
                title="Remove video"
                disabled={d.mediaLocked}
                onClick={() => q.remove(i)}
              >
                <X />
              </button>
            </div>
          ))}
        </section>
      )}
      {d.dialog === 'fit' && link && (
        <Modal title="Keep original timing?" close={() => d.show('')}>
          <div className="apart">
            <span>Video</span>
            <strong>{showTime(clip.ms)}</strong>
          </div>
          <div className="apart">
            <span>Script</span>
            <strong>{showTime(length)}</strong>
          </div>
          <p>
            {shorter
              ? (model === 'glide'
                  ? 'Set motor speed to zero for the final '
                  : 'Hold the last position for the final ') +
                asSeconds(gap) +
                ' of video.'
              : 'Trim the final ' + asSeconds(gap) + ' of the script at the video end.'}{' '}
            All earlier cues keep their exact timestamps. The source file stays unchanged.
          </p>
          <p>
            Use this if both files start together and only the ending differs. An extra intro, a
            different edit or a speed change needs a matching script.
          </p>
          <button
            className="primary"
            onClick={() => {
              d.show('')
              q.fit()
            }}
          >
            Apply fit
          </button>
        </Modal>
      )}
    </div>
  )
}
