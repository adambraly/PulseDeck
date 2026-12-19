import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ArrowRight, Layers, Link2, Settings2 } from 'lucide-react'
import type { Deck } from './useDeck.ts'
import { models, type Model } from './engine.ts'
import { offline, motorMoving } from './paired.ts'
import { DeviceArt } from './visuals.tsx'

function status(d: Deck, model: Model) {
  const pair = d.pair.state
  const device =
    pair && model !== 'pump' ? pair[model] : d.device?.model === model ? d.device : undefined
  if (pair && model !== 'pump' && pair.faults.includes(model)) return 'Stop unconfirmed'
  if (!device) {
    if (d.pair.trial && d.pair.mediaActive && model !== 'pump')
      return model === 'glide' && !d.pair.remote.applied ? 'Idle' : 'Simulating'
    if (d.pair.trial && model !== 'pump')
      return d.pair.sim || d.pairedProject.playing ? 'Simulating' : 'Simulation'
    if (!d.pair.engaged && !d.device && d.model === model && d.owner) return 'Simulating'
    return 'Disconnected'
  }
  if (offline(device)) return device.mode === 'UNREACHABLE' ? 'Connection lost' : 'Check device'
  if (pair?.phase === 'paused') return 'Paused'
  if (pair?.phase === 'starting') return 'Starting'
  if (pair?.phase === 'stopping') return 'Stopping'
  if (pair?.media && model === 'glide')
    return pair.media.adjusting ? 'Adjusting' : pair.media.glide ? 'Running' : 'Idle'
  if (motorMoving(device) || d.owner || pair?.phase === 'running') return 'Running'
  if (d.now && !d.owner && !pair) return 'Paused'
  return 'Idle'
}
export function deviceAttention(d: Deck) {
  const p = d.pair
  return (
    d.pairedProject.playing ||
    !!d.owner ||
    !!d.warning ||
    d.starting ||
    p.playing ||
    (p.busy && !p.paused) ||
    p.fault ||
    !!(d.device && (motorMoving(d.device) || offline(d.device) || d.device.releasing)) ||
    !!(
      p.state &&
      [p.state.ultra, p.state.glide].some((device) => offline(device) || motorMoving(device))
    )
  )
}
export function DeviceMenu({ d }: { d: Deck }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const p = d.pair
  const paired = p.live || p.trial
  const live = p.live || !!d.device
  const alert =
    !!d.warning ||
    p.fault ||
    !!(d.device && offline(d.device)) ||
    !!(p.state && (offline(p.state.ultra) || offline(p.state.glide)))
  const state = alert
    ? 'Check device'
    : p.sim || (p.trial && (d.pairedProject.playing || p.mediaActive || d.pilot.running))
      ? 'Simulating'
      : p.state
        ? p.state.phase
        : d.device
          ? status(d, d.model)
          : d.owner
            ? 'Simulating'
            : d.now
              ? 'Paused · Simulation'
              : 'Simulation'
  useEffect(() => {
    if (!open) return
    const close = (e: Event) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false)
    }
    function key(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        setOpen(false)
        trigger.current?.focus()
      }
    }
    document.addEventListener('pointerdown', close)
    document.addEventListener('focusin', close)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', close)
      document.removeEventListener('focusin', close)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  function go(page: number) {
    setOpen(false)
    d.go(page)
  }
  return (
    <div className="device-menu" ref={root}>
      <button
        className={'badge ' + (alert ? 'lost' : live ? 'live' : '')}
        ref={trigger}
        aria-expanded={open}
        aria-controls={open ? 'device-list' : undefined}
        title="Device status and connections"
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            setOpen(true)
            requestAnimationFrame(() =>
              root.current
                ?.querySelector<HTMLButtonElement>('.menu-action:not(:disabled)')
                ?.focus(),
            )
          }
        }}
        onClick={() => setOpen(!open)}
      >
        <i />
        {paired
          ? 'Paired · '
          : live
            ? (d.model === 'ultra' ? 'AI Ultra' : models[d.model]) + ' · '
            : ''}
        {state}
        <ChevronDown size={14} />
      </button>
      {open && (
        <section className="connection-menu" id="device-list" aria-label="Device status">
          <div className="apart">
            <b>Devices</b>
            <small>{p.live ? 2 : d.device ? 1 : 0} connected</small>
          </div>
          {(Object.keys(models) as Model[]).map((m) => {
            const label = status(d, m)
            const connected = !!((p.live && m !== 'pump') || d.device?.model === m)
            const active = label === 'Running' || label === 'Simulating'
            return (
              <div className="menu-device" key={m}>
                <DeviceArt model={m} />
                <div>
                  <b>{models[m]}</b>
                  <small>
                    {connected
                      ? 'Connected'
                      : d.remembered.includes(m)
                        ? 'Token saved'
                        : 'No saved token'}
                  </small>
                </div>
                <span
                  className={
                    active
                      ? 'moving'
                      : /lost|Check|unconfirmed/.test(label)
                        ? 'attention'
                        : connected
                          ? 'online'
                          : ''
                  }
                >
                  {label}
                </span>
              </div>
            )
          })}
          {!paired && !d.pairSetup && (
            <button
              className="menu-action"
              disabled={!d.canOpenPair}
              onClick={() => {
                setOpen(false)
                d.openPairSetup()
              }}
            >
              <Link2 size={16} />
              Pair two devices
              <span className="spacer" />
              <ArrowRight size={14} />
            </button>
          )}
          {paired && (
            <button className="menu-action" onClick={() => go(3)}>
              <Link2 size={16} />
              Open Media Center
              <span className="spacer" />
              <ArrowRight size={14} />
            </button>
          )}
          {paired && (
            <button className="menu-action" onClick={() => go(6)}>
              <Layers size={16} />
              Open Manual Drive
              <span className="spacer" />
              <ArrowRight size={14} />
            </button>
          )}
          <button className="menu-action" onClick={() => go(5)}>
            <Settings2 size={16} />
            Manage connections
            <span className="spacer" />
            <ArrowRight size={14} />
          </button>
        </section>
      )}
    </div>
  )
}
