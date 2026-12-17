import React, { useState, useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  AudioLines,
  Pause,
  Square,
  ChevronRight,
  ChevronDown,
  CircleHelp,
  Clapperboard,
  LayoutDashboard,
  LibraryBig,
  LockKeyhole,
  Plug,
  Gauge,
  X,
  ShieldCheck,
  SlidersHorizontal,
  SlidersVertical,
  Settings,
  TriangleAlert,
  Unplug,
  WandSparkles,
} from 'lucide-react'
import './style.css'
import { models, clock, type Model } from './engine.ts'
import { useDeck, pages, type Deck } from './useDeck.ts'
import { Logo, DeviceArt } from './visuals.tsx'
import { StopButton, Switch, Range, Modal } from './ui.tsx'
import { PumpMeter, VacuumLimit } from './Pump.tsx'
import { ManualDrive } from './ManualDrive.tsx'
import { Dashboard } from './dashboard.tsx'
import { Generator, Studio, Library } from './studio.tsx'

import { Media } from './Media.tsx'
function Preferences({ d }: { d: Deck }) {
  const [token, change] = useState(''),
    [keep, save] = useState(false)
  const stored = d.remembered.includes(d.model),
    dev = d.device
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="apart">
          <h2>
            <Plug />
            Device connection
          </h2>
          <span className={'badge ' + (dev ? 'live' : '')}>
            <i />
            {dev ? 'Live connection' : 'Simulation'}
          </span>
        </div>
        <div className="row models">
          {(Object.keys(models) as Model[]).map((m) => (
            <button
              key={m}
              className={'secondary ' + (d.model === m ? 'chosen' : '')}
              disabled={!!dev || d.deviceLocked}
              onClick={() => {
                d.switchModel(m)
                change('')
                save(false)
              }}
            >
              <DeviceArt model={m} />
              {models[m]}
            </button>
          ))}
        </div>
        {dev ? (
          <>
            <div className="metrics">
              {Object.entries({
                Status: dev.mode.replaceAll('_', ' ').toLowerCase(),
                Firmware: dev.firmware,
                'Global stop': dev.hotkey ? 'Ctrl + Shift + Space' : 'Unavailable',
                ...(!d.pump && { 'Button feed': dev.events ? 'Online' : 'Unavailable' }),
                ...(dev.temp !== undefined ? { Motor: dev.temp + ' °C' } : {}),
              }).map(([k, v]) => (
                <div key={k}>
                  <small>{k}</small>
                  <b>{v}</b>
                </div>
              ))}
            </div>
            <div className="row">
              <button className="secondary" disabled={d.busy} onClick={d.disconnect}>
                <Unplug />
                Disconnect
              </button>
              {stored && (
                <button className="textbtn" onClick={d.forget}>
                  Forget token
                </button>
              )}
            </div>
          </>
        ) : (
          <>
            <p>
              Preview without a device or enter your token here to connect through Autoblow. Enable
              online mode on your device first. Only one device can be connected at a time.
            </p>
            <div className="row">
              <input
                type="password"
                aria-label="Device token"
                disabled={d.busy}
                autoComplete="off"
                className="grow"
                placeholder={stored ? 'Using encrypted token • type to replace' : 'Device token'}
                value={token}
                onChange={(e) => change(e.target.value)}
              />
              <button
                className="primary"
                disabled={d.deviceLocked || (!token.trim() && !stored)}
                onClick={() => {
                  void d.connect(token, keep)
                  change('')
                }}
              >
                <Plug />
                {d.busy ? 'Please wait…' : 'Connect'}
              </button>
            </div>
            <div className="row">
              <Switch name="Remember token" checked={keep} on={save} disabled={d.busy} />
              <small>Remember token with Windows encryption</small>
              <span className="spacer" />
              {stored && (
                <button className="textbtn" onClick={d.forget}>
                  Forget token
                </button>
              )}
            </div>
          </>
        )}
        <div className="info">
          <ShieldCheck />
          <p>
            Test without body contact first. Keep the{' '}
            {d.pump ? 'physical emergency release' : 'power control'} within reach. Network loss can
            prevent a stop.{' '}
            {d.pump
              ? 'Manual Drive holds one target. Stop requests release. Confirm zero pressure on your device.'
              : 'Online buttons may depend on the event stream.'}{' '}
            Scripts are uploaded to Autoblow and retained for 9 days. The service can log commands.
          </p>
        </div>
      </section>
      <div className="split equal">
        <section className="panel stack">
          <h2>
            <SlidersHorizontal />
            Session & manual limits
          </h2>
          <Range
            name="Maximum session"
            unit=" min"
            min={1}
            max={120}
            value={d.limits.minutes}
            on={(minutes) => d.adjust({ minutes })}
            disabled={d.deviceLocked}
          />
          {d.pump ? (
            <VacuumLimit d={d} />
          ) : (
            <Range
              name="Speed limit"
              min={1}
              value={d.limits.speed}
              on={(speed) => d.adjust({ speed })}
              disabled={d.deviceLocked}
            />
          )}
          <p>
            {d.pump
              ? 'Set hold targets in Session studio. A limit of zero blocks holds. The colors match the dial. They don’t indicate a safe pressure for you.'
              : d.model === 'glide'
                ? 'VacuGlide uses speed only. Changes below 25 position units per second become still intervals.'
                : 'Speed is a percentage of the documented script rate. Imported points are remapped to the selected range and rate.'}{' '}
            {!d.pump && 'Media Center has separate motion settings.'}
          </p>
        </section>
        <section className="panel stack">
          <h2>
            <LockKeyhole />
            Privacy & display
          </h2>
          <div className="apart">
            Private mode{' '}
            <Switch
              name="Private mode"
              checked={d.data.privateMode}
              on={(b) => d.patch({ privateMode: b, history: [] })}
            />
          </div>
          <p>
            Turning on private mode clears playback history and prevents new entries. Saved sessions
            stay on this computer.
          </p>
          <div className="apart">
            Reduce animation{' '}
            <Switch
              name="Reduce animation"
              checked={d.data.reduce}
              on={(b) => d.patch({ reduce: b })}
            />
          </div>
          <button className="textbtn fit" onClick={() => d.show('help')}>
            Keyboard shortcuts <ArrowRight size={14} />
          </button>
        </section>
      </div>
    </div>
  )
}
const nav = [
  LayoutDashboard,
  SlidersVertical,
  WandSparkles,
  Clapperboard,
  LibraryBig,
  Settings,
  Gauge,
]
function App() {
  const d = useDeck()
  const current = d.page
  function button(i: number) {
    const Icon = nav[i]
    return (
      <button
        key={i}
        className={'navitem ' + (current === i ? 'active' : '')}
        onClick={() => d.go(i)}
        aria-current={current === i ? 'page' : undefined}
      >
        <Icon />
        {pages[i]}
        {d.owner && d.nowPage === i && <i className="playing-dot" />}
      </button>
    )
  }
  const screen = useRef<HTMLElement>(null)
  React.useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0
  }, [current, current === 3 ? d.playlist.item?.url : null])
  if (!d.ready)
    return (
      <div className="loading">
        <Logo /> {d.toast || 'Opening PulseDeck…'}
      </div>
    )
  return (
    <div className={'layout ' + (d.data.reduce ? 'reduced' : '')}>
      <aside>
        <div className="brand">
          <Logo />
          PulseDeck
        </div>
        <div className="navblock">
          <div className="cap">Workspace</div>
          {[0, 6, 1, 2, 3, 4].map(button)}
        </div>
        <div className="spacer" />
        <button className="device-card" title="Device settings" onClick={() => d.go(5)}>
          <div className="apart">
            <div className="cap">Device</div>
            <ChevronRight size={15} />
          </div>
          <DeviceArt model={d.model} />
          <b>{models[d.model]}</b>
          <span className={d.device ? 'connected' : ''}>
            <i />
            {d.device ? d.device.mode.toLowerCase().replaceAll('_', ' ') : 'Simulated'}
          </span>
        </button>
        <div className="navbottom">
          {button(5)}
          <button className="navitem" onClick={() => d.show('help')}>
            <CircleHelp />
            Help & shortcuts
          </button>
        </div>
      </aside>
      <main ref={screen}>
        <header>
          <h1>{pages[current]}</h1>
          <span className="spacer" />
          {d.owner && current !== 0 && current !== d.nowPage && (
            <div className="now-chip">
              <button
                title={d.nowTitle}
                aria-label="Open current playback"
                onClick={() => d.go(d.nowPage)}
              >
                <AudioLines size={16} />
                <span className="truncate">{d.nowTitle}</span>
                <small>{clock(d.nowAt)}</small>
              </button>
              <button
                title={
                  d.drivePlaying
                    ? d.pump
                      ? 'Release & stop'
                      : 'End current run'
                    : 'Pause current playback'
                }
                aria-label="Interrupt current playback"
                onClick={() => void d.stop(d.drivePlaying)}
              >
                {d.drivePlaying ? (
                  <Square size={12} fill="currentColor" />
                ) : (
                  <Pause size={12} fill="currentColor" />
                )}
              </button>
            </div>
          )}
          <button className={'badge ' + (d.device ? 'live' : '')} onClick={() => d.go(5)}>
            <i />
            {d.device ? 'Live · ' + models[d.model] : 'Simulation'}
            <ChevronDown size={14} />
          </button>
          <div className="divider" />
          <StopButton on={() => void d.stop()} />
        </header>
        <div className="content">
          {d.warning && (
            <div role="alert" className="alert critical">
              <TriangleAlert />
              {d.warning}
              <button className="stop" onClick={() => void d.stop()}>
                Retry stop
              </button>
            </div>
          )}
          {d.pump && <PumpMeter d={d} />}
          <div hidden={current !== 6}>
            <ManualDrive
              key={[d.model, d.limits.low, d.limits.high, d.limits.minutes, d.limits.speed].join(
                '-',
              )}
              d={d}
            />
          </div>
          {current === 0 && <Dashboard d={d} />}
          {current === 1 && <Studio d={d} />}
          <div hidden={current !== 2}>
            <Generator d={d} />
          </div>
          <Media d={d} />
          {current === 4 && <Library d={d} />}
          {current === 5 && <Preferences d={d} />}
        </div>
      </main>

      {d.dialog === 'help' && (
        <Modal title="Help & shortcuts" close={() => d.show('')}>
          <p>
            Start in simulation. Load a preset, shape the phases in Session studio and save a local
            copy. Connect a device in Settings only when you are ready to test.
          </p>
          <div className="apart">
            Play or pause when focus is clear <kbd>Space</kbd>
          </div>
          <div className="apart">
            Toggle video fullscreen <kbd>F</kbd>
          </div>
          <div className="apart">
            Stop and exit fullscreen <kbd>Esc</kbd>
          </div>
          <div className="apart">
            Global stop while connected <kbd>Ctrl + Shift + Space</kbd>
          </div>
          <p>
            Check shortcut availability in Settings. Software stop requires a working network. Keep
            the physical power or release control accessible.
          </p>
          <p>
            Import a .funscript, a two-column CSV (milliseconds, position) or an editable
            .pulse.json project. PulseDeck 1.5
          </p>
        </Modal>
      )}
      {d.toast && (
        <div className="toast" role="status" onClick={() => d.note('')}>
          {d.toast}
          <X size={15} />
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')!).render(<App />)
