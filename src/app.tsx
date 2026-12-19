import packageInfo from '../package.json'
import React, { useRef } from 'react'
import { createRoot } from 'react-dom/client'
import {
  ArrowRight,
  AudioLines,
  Pause,
  Square,
  ChevronRight,
  CircleHelp,
  Clapperboard,
  LayoutDashboard,
  LibraryBig,
  LockKeyhole,
  Gauge,
  Orbit,
  X,
  SlidersHorizontal,
  SlidersVertical,
  Settings,
  TriangleAlert,
  WandSparkles,
} from 'lucide-react'
import './style.css'
import { profiles } from './profiles.ts'
import { DeviceConnection } from './DeviceConnection.tsx'
import { models, clock } from './engine.ts'
import { useDeck, pages, type Deck } from './useDeck.ts'
import { Logo, DeviceArt } from './visuals.tsx'
import { StopButton, Switch, Range, Modal, Dual } from './ui.tsx'
import { PumpMeter, VacuumLimit } from './Pump.tsx'
import { BalanceStrip, ValveSettings } from './ValveBalance.tsx'
import { Autopilot } from './AutopilotPanel.tsx'
import { ManualDrive } from './ManualDrive.tsx'
import { Dashboard } from './dashboard.tsx'
import { Generator, Studio, Library } from './studio.tsx'

import { Media } from './Media.tsx'
import { DeviceMenu, deviceAttention } from './DeviceMenu.tsx'
import { PairGenerator, PairStudio, PairLibrary, PairPromptDialog } from './PairWorkspace.tsx'
import { PairedMode, PairOverview, PairSetup, PairLimitsPanel } from './PairedMode.tsx'
function Preferences({ d }: { d: Deck }) {
  const paired = d.pairSetup || d.pair.engaged
  return (
    <div className="stack">
      {paired ? <PairSetup d={d} back={() => d.go(5)} /> : <DeviceConnection d={d} />}
      {(paired || d.model === 'glide') && <ValveSettings d={d} />}
      <div className="split equal">
        {paired ? (
          <PairLimitsPanel d={d} />
        ) : (
          <section className="panel stack">
            <h2>
              <SlidersHorizontal />
              {models[d.model]} limits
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
            {d.model === 'ultra' && (
              <Dual
                low={d.limits.low}
                high={d.limits.high}
                disabled={d.deviceLocked}
                on={(low, high) => d.adjust({ low, high })}
              />
            )}
            <p>
              {d.pump
                ? 'Set hold targets in Session studio. A limit of zero blocks holds. The colors match the dial. They don’t indicate a safe pressure for you.'
                : d.model === 'glide'
                  ? 'Use timed valve openings in Studio or hold the stroke buttons in Manual Drive. This limit applies to motor speed.'
                  : 'Speed is a percentage of the documented script rate. Imported points are remapped to the selected range and rate.'}{' '}
              {!d.pump && 'Media Center has separate motion settings.'}
            </p>
          </section>
        )}
        <section className="panel stack">
          <h2>
            <LockKeyhole />
            Playback & privacy
          </h2>
          <div className="apart">
            Confirm every live start
            <Switch
              name="Confirm every live start"
              checked={!!d.data.confirmEveryStart}
              on={(confirmEveryStart) => d.patch({ confirmEveryStart })}
              disabled={!d.ready || d.busy}
            />
          </div>
          <p>
            {d.data.confirmEveryStart
              ? 'Ask on every live start and resume. Seeking and live slider edits stay uninterrupted.'
              : 'Confirm the first start after connecting. Ask again for wider limits, original media, an untimed run or new valve automation.'}
          </p>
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
            Paired timing logs
            <Switch
              name="Paired timing logs"
              checked={!!d.pair.logEnabled}
              disabled={
                d.pair.logEnabled === undefined ||
                d.pair.changingLog ||
                (d.pair.live && d.pair.state?.phase !== 'idle') ||
                d.pair.requesting
              }
              on={d.pair.setLogging}
            />
          </div>
          <p>
            Save the last five live paired runs on this PC, including request times, valve commands
            and stop reasons. This is separate from private playback history. Turning it off keeps
            existing files.
          </p>
          <button className="textbtn fit" onClick={d.pair.openLogs}>
            Open timing folder <ArrowRight size={14} />
          </button>
          <div className="apart">
            Automatic Network Check
            <Switch
              name="Automatic Network Check"
              checked={!!d.pair.networkEnabled}
              disabled={
                !d.pair.logEnabled ||
                d.pair.networkEnabled === undefined ||
                d.pair.changingLog ||
                (d.pair.live && d.pair.state?.phase !== 'idle') ||
                d.pair.requesting
              }
              on={d.pair.setNetwork}
            />
          </div>
          <p>
            {!d.pair.logEnabled && 'Enable paired timing logs first. '}
            Compare device replies with the router, Cloudflare and Autoblow every two seconds during
            live paired runs. Reports stay with the last five timing logs. No extra device requests.
          </p>
          <button className="textbtn fit" onClick={d.pair.openReports}>
            Open network reports <ArrowRight size={14} />
          </button>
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
  Orbit,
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
        {((d.owner && d.nowPage === i) ||
          (d.pair.playing && i === 6) ||
          ((d.pairedProject.playing || d.pair.running) && i === 1)) && (
          <i className="playing-dot" />
        )}
      </button>
    )
  }
  const screen = useRef<HTMLElement>(null)
  React.useEffect(() => {
    if (screen.current) screen.current.scrollTop = 0
  }, [current, d.pairSetup, current === 3 ? d.playlist.item?.url : null])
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
          {(d.pilotAvailable ? [0, 6, 7, 1, 2, 3, 4] : [0, 6, 1, 2, 3, 4]).map(button)}
        </div>
        <div className="spacer" />
        {d.pair.engaged ? (
          <button className="device-card duo-card" onClick={() => d.go(5)}>
            <div className="apart">
              <div className="cap">Device pair</div>
              <ChevronRight size={15} />
            </div>
            <div className="row">
              <DeviceArt model="ultra" />
              <DeviceArt model="glide" />
            </div>
            <b>Ultra + VacuGlide 2</b>
            <span className={d.pair.live ? 'connected' : ''}>
              <i />
              {d.pair.fault
                ? 'Check devices'
                : d.pilot.running
                  ? 'Autopilot · ' + (d.pair.live ? 'Live' : 'Simulation')
                  : d.pair.mediaActive
                    ? d.pair.live
                      ? 'Media · Playing'
                      : 'Media · Simulation'
                    : d.pair.sim
                      ? 'Simulating'
                      : d.pair.studio
                        ? 'Studio · ' + d.pair.state?.phase
                        : d.pair.playing
                          ? 'Running'
                          : d.pair.trial
                            ? 'Simulation'
                            : 'Idle'}
            </span>
          </button>
        ) : (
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
        )}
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
          <DeviceMenu d={d} />
          <div className="divider" />
          <StopButton
            quiet={!deviceAttention(d)}
            both={d.pair.engaged}
            showShortcut={!d.mediaShortcuts}
            on={() => void d.stop()}
          />
        </header>
        <div className="content">
          {(d.pair.engaged || d.model === 'glide') && current !== 5 && <BalanceStrip d={d} />}
          {d.pair.fault && (
            <div role="alert" className="alert critical">
              <TriangleAlert />
              {d.pair.message}
              <button className="stop" onClick={() => void d.pair.stop()}>
                Retry stop
              </button>
            </div>
          )}
          {d.pair.engaged && d.pair.playing && ![0, 6].includes(current) && (
            <div className="pair-strip apart">
              <span>Manual Drive · {clock(d.pair.elapsed)}</span>
              <button className="textbtn" onClick={() => d.go(6)}>
                Open Manual Drive <ArrowRight size={15} />
              </button>
            </div>
          )}
          {d.pair.studio && ![0, 1].includes(current) && (
            <div className="pair-strip apart">
              <span>
                Paired Studio · {d.pair.state?.phase} · {clock(d.pairedProject.at)}
              </span>
              <button className="textbtn" onClick={() => d.go(1)}>
                Open Studio <ArrowRight size={15} />
              </button>
            </div>
          )}
          {d.pair.engaged && d.pairedProject.playing && ![0, 1].includes(current) && (
            <div className="pair-strip apart">
              <span>Studio simulation · {clock(d.pairedProject.at)}</span>
              <button className="textbtn" onClick={() => d.go(1)}>
                Open Studio <ArrowRight size={15} />
              </button>
            </div>
          )}
          {d.pair.mediaActive && ![0, 3, 6].includes(current) && (
            <div className="pair-strip apart">
              <span>
                Media Center · {clock(d.playlist.at)} · Glide{' '}
                {d.pair.remote.applied ? d.pair.remote.applied + '%' : 'off'}
              </span>
              <button className="textbtn" onClick={() => d.go(3)}>
                Open player <ArrowRight size={15} />
              </button>
            </div>
          )}
          {d.warning && (
            <div role="alert" className="alert critical">
              <TriangleAlert />
              {d.warning}
              <button className="stop" onClick={() => void d.stop()}>
                Retry stop
              </button>
            </div>
          )}
          {!d.pair.engaged && d.pump && (d.device || d.owner || ![2, 4].includes(current)) && (
            <PumpMeter d={d} />
          )}
          {d.manualOnly && [2, 3].includes(current) && (
            <p className="info firmware-info">
              This VacuPump supports Manual Drive. Sync firmware is required to play routines or
              videos.
            </p>
          )}
          {!d.pair.engaged && (
            <div hidden={current !== 6}>
              <ManualDrive
                key={[d.model, d.limits.low, d.limits.high, d.limits.minutes, d.limits.speed].join(
                  '-',
                )}
                d={d}
              />
            </div>
          )}
          {current === 7 && d.pilotAvailable && <Autopilot d={d} />}
          {current === 6 && d.pair.engaged && <PairedMode d={d} />}
          {current === 0 && (d.pair.engaged ? <PairOverview d={d} /> : <Dashboard d={d} />)}
          {current === 1 && (d.pair.engaged ? <PairStudio d={d} /> : <Studio d={d} />)}
          {d.pair.engaged ? (
            current === 2 && <PairGenerator d={d} />
          ) : (
            <div hidden={current !== 2}>
              <Generator key={d.model} d={d} />
            </div>
          )}
          <Media d={d} />
          {current === 4 && (d.pair.engaged ? <PairLibrary d={d} /> : <Library d={d} />)}
          {d.pair.engaged && <PairPromptDialog d={d} />}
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
            Exit fullscreen without stopping video <kbd>Esc</kbd>
          </div>
          <div className="apart">
            Stop Studio, Autopilot or Manual Drive <kbd>Esc</kbd>
          </div>
          <div className="apart">
            Global stop while connected <kbd>Ctrl + Shift + Space</kbd>
          </div>
          <p>
            Check shortcut availability in Settings. Software stop requires a working network. Keep
            the physical power or release control accessible.
          </p>
          <p>
            <strong>{models[d.model]}</strong> · {profiles[d.model].help}
          </p>
          {!d.pair.engaged && d.model === 'ultra' && (
            <p>
              With the Ultra button feed online, press Pause on the device to pause a session or
              video, or pause Autopilot. Press it again to resume an unchanged run. In Manual Drive
              it ends the run.
            </p>
          )}
          <p>
            {d.pair.engaged
              ? 'Media Center syncs the Ultra to video. Start Glide separately and drag its fullscreen panel by the grip. Pausing stops both. In Studio, pause both before seeking.'
              : profiles[d.model].formats + '.'}{' '}
            PulseDeck {packageInfo.version}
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
