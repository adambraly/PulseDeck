import { useState } from 'react'
import {
  ArrowRight,
  Link2,
  Check,
  KeyRound,
  LockKeyhole,
  Plug,
  ShieldCheck,
  Trash2,
  Unplug,
} from 'lucide-react'
import { models, type Model } from './engine.ts'
import { valveLabel } from './glide.ts'
import type { Deck } from './useDeck.ts'
import { Switch } from './ui.tsx'
import { DeviceArt } from './visuals.tsx'

function TokenPanel({ d, stored }: { d: Deck; stored: boolean }) {
  const [editing, setEditing] = useState(false)
  const [removing, setRemoving] = useState(false)
  const [token, setToken] = useState('')
  const [remember, setRemember] = useState(false)
  const [connecting, setConnecting] = useState(false)
  const model = models[d.model]
  const dev = d.device
  const locked = d.deviceLocked || connecting
  const enter = !dev && (!stored || editing)

  async function submit() {
    // Only the saved-token button may request a lookup with an empty value.
    if (locked || dev || (enter && !token.trim())) return
    setConnecting(true)
    setToken('')
    try {
      await d.connect(enter ? token.trim() : '', enter && remember)
    } finally {
      setConnecting(false)
    }
  }

  if (removing && stored)
    return (
      <div className="token-box forget-box" role="group" aria-label="Confirm token removal">
        <div className="token-main">
          <span className="key-tile">
            <Trash2 />
          </span>
          <div className="grow">
            <strong>Forget the saved token for {model}?</strong>
            <p>
              This removes the copy on this PC.{' '}
              {dev ? 'Your current connection stays active. ' : ''}You’ll need a token to reconnect.
            </p>
          </div>
          <div className="row">
            <button
              className="secondary"
              autoFocus
              disabled={d.busy}
              onClick={() => setRemoving(false)}
            >
              Cancel
            </button>
            <button className="stop" disabled={d.busy} onClick={() => void d.forget()}>
              Remove saved token
            </button>
          </div>
        </div>
      </div>
    )

  if (enter)
    return (
      <div className="token-box token-entry">
        <div className="apart">
          <label htmlFor="connection-token">
            <KeyRound size={16} />
            {editing ? 'New token for ' : 'Device token for '}
            {model}
          </label>
          {editing && (
            <button
              className="textbtn muted"
              disabled={connecting}
              onClick={() => {
                setToken('')
                setRemember(false)
                setEditing(false)
              }}
            >
              Cancel
            </button>
          )}
        </div>
        <div className="row">
          <input
            type="password"
            id="connection-token"
            aria-label="Device token"
            autoFocus={editing}
            aria-describedby="token-saving"
            disabled={locked}
            autoComplete="off"
            spellCheck={false}
            className="grow"
            placeholder="Paste your device token"
            value={token}
            onChange={(e) => setToken(e.currentTarget.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.repeat) void submit()
            }}
          />
          <button
            className="primary"
            disabled={locked || !token.trim()}
            onClick={() => void submit()}
          >
            <Plug />
            {connecting
              ? 'Connecting…'
              : stored
                ? remember
                  ? 'Connect & replace'
                  : 'Connect once'
                : 'Connect'}
          </button>
        </div>
        <div className="row token-choice">
          <Switch
            name={stored ? 'Replace saved token' : 'Remember token'}
            checked={remember}
            on={setRemember}
            disabled={locked}
          />
          <span>{stored ? 'Replace saved token' : 'Remember token'}</span>
          <small id="token-saving">
            {remember
              ? stored
                ? 'The saved token changes only after a successful connection.'
                : 'Saved on this PC with Windows encryption after connecting.'
              : stored
                ? 'One-time use. Your saved token stays unchanged.'
                : 'Use once without saving on this PC.'}
          </small>
        </div>
      </div>
    )

  const temporary = !!dev && !d.usingSavedToken
  return (
    <div className={'token-box ' + (stored ? 'has-token' : '')}>
      <div className="token-main">
        <span className="key-tile">{stored ? <ShieldCheck /> : <KeyRound />}</span>
        <div className="grow" role="status">
          <strong>
            {dev
              ? temporary
                ? 'Using a one-time token'
                : 'Using your saved token'
              : 'Token saved for ' + model}
          </strong>
          <p>
            {stored
              ? temporary
                ? 'Your saved token is unchanged and available for the next connection.'
                : 'Encrypted by Windows and stored on this PC.'
              : 'No token saved on this PC. Enter a token next time you connect.'}
          </p>
        </div>
        {dev ? (
          <button className="secondary" disabled={d.busy} onClick={() => void d.disconnect()}>
            <Unplug />
            Disconnect
          </button>
        ) : (
          <button className="primary" disabled={locked} onClick={() => void submit()}>
            <Plug />
            {connecting ? 'Connecting…' : 'Connect with saved token'}
          </button>
        )}
      </div>
      {stored && (
        <div className="token-actions">
          {!dev && (
            <button className="textbtn" disabled={locked} onClick={() => setEditing(true)}>
              <KeyRound size={14} />
              Use another token
            </button>
          )}
          <button className="textbtn muted" disabled={d.busy} onClick={() => setRemoving(true)}>
            <Trash2 size={14} />
            Forget token
          </button>
        </div>
      )}
    </div>
  )
}

function PairShortcut({ d }: { d: Deck }) {
  const connected = d.device?.model
  const missing = (['ultra', 'glide'] as const).filter(
    (model) => model !== connected && !d.remembered.includes(model),
  )
  const detail =
    connected === 'pump'
      ? 'Disconnect VacuPump first'
      : d.owner
        ? 'Stop playback to pair'
        : !d.canOpenPair
          ? 'Finish the current operation first'
          : connected
            ? connected === 'ultra'
              ? 'Add VacuGlide 2'
              : 'Add AI Ultra'
            : !missing.length
              ? 'Both tokens saved'
              : missing.length === 1
                ? 'One token saved'
                : 'Try in simulation or connect both'
  return (
    <button
      type="button"
      className="pair-shortcut"
      aria-label="Pair two devices"
      aria-describedby="pair-shortcut-detail"
      disabled={!d.canOpenPair}
      onClick={d.openPairSetup}
    >
      <span className="pair-shortcut-art" aria-hidden="true">
        <DeviceArt model="ultra" />
        <span>
          <Link2 size={17} />
        </span>
        <DeviceArt model="glide" />
      </span>
      <span className="model-details pair-shortcut-copy">
        <strong>Pair two devices</strong>
        <small id="pair-shortcut-detail" className={detail === 'Both tokens saved' ? 'saved' : ''}>
          {detail === 'Both tokens saved' && <LockKeyhole size={13} />}
          AI Ultra + VacuGlide 2 <span>·</span> {detail}
        </small>
      </span>
      <span className="pair-shortcut-action">
        Set up pair <ArrowRight size={16} />
      </span>
    </button>
  )
}

export function DeviceConnection({ d }: { d: Deck }) {
  const dev = d.device
  const stored = d.remembered.includes(d.model)
  const lost = dev?.mode === 'UNREACHABLE'
  return (
    <section className="panel stack connection-panel" aria-labelledby="connection-title">
      <div className="apart">
        <h2 id="connection-title">
          <Plug />
          Device connection
        </h2>
        <span className={'connection-state ' + (lost ? 'lost' : dev ? 'online' : '')}>
          <i />
          {lost ? 'Connection lost' : dev ? 'Connected' : 'Not connected'}
        </span>
      </div>
      <PairShortcut d={d} />
      <div className="device-choices" role="group" aria-label="Device model">
        {(Object.keys(models) as Model[]).map((m) => {
          const selected = m === d.model
          const saved = d.remembered.includes(m)
          return (
            <button
              key={m}
              aria-pressed={selected}
              aria-label={models[m]}
              aria-describedby={'token-status-' + m}
              disabled={!!dev || d.deviceLocked}
              onClick={() => d.switchModel(m)}
            >
              <DeviceArt model={m} />
              <span className="model-details">
                <strong>{models[m]}</strong>
                <small id={'token-status-' + m} className={saved ? 'saved' : ''}>
                  {saved ? <LockKeyhole size={13} /> : <KeyRound size={13} />}
                  {saved ? 'Token saved' : 'No saved token'}
                </small>
              </span>
              {selected && <Check size={14} className="model-check" />}
            </button>
          )
        })}
      </div>
      <TokenPanel key={d.model + '-' + !!dev + '-' + stored} d={d} stored={stored} />
      {dev ? (
        <div className="metrics">
          {Object.entries({
            Status: dev.mode.replaceAll('_', ' ').toLowerCase(),
            Firmware: dev.firmware,
            'Global stop': dev.hotkey ? 'Ctrl + Shift + Space' : 'Unavailable',
            ...(d.model === 'glide' && { 'Stroke control': valveLabel(dev) }),
            ...(!d.pump && { 'Button feed': dev.events ? 'Online' : 'Unavailable' }),
            ...(d.pump && { 'Script support': dev.pumpSync ? 'Available' : 'Manual only' }),
            ...(d.model === 'ultra' && dev.temp !== undefined ? { Motor: dev.temp + ' °C' } : {}),
          }).map(([k, v]) => (
            <div key={k}>
              <small>{k}</small>
              <b>{v}</b>
            </div>
          ))}
        </div>
      ) : (
        <small className="connection-hint">
          {d.deviceLocked
            ? 'Stop playback or finish the current operation to connect.'
            : 'Enable online mode on your device before connecting.'}
        </small>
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
          Autoblow keeps uploaded scripts for 9 days and may log commands. Videos stay on this PC.
          Saved projects do not expire.
        </p>
      </div>
    </section>
  )
}
