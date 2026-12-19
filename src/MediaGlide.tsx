import { useEffect, useRef, useState } from 'react'
import { ChevronDown, GripVertical, Pin, PinOff, Play, Square, Wind } from 'lucide-react'
import type { Deck } from './useDeck.ts'
import { clamp } from './engine.ts'
import { strokeName } from './glide.ts'
import { Hold } from './PairedMode.tsx'
import { DeviceArt } from './visuals.tsx'
import { Range } from './ui.tsx'
import './mediaGlide.css'

type Point = { x: number; y: number }

import { BalanceStrip } from './ValveBalance.tsx'
// Keep the header in the same place while the controls expand. Reserve space
// for Stop both above the panel and the video transport below it.
export function MediaGlide({ d, full }: { d: Deck; full: boolean }) {
  const p = d.pair
  const r = p.remote
  const card = useRef<HTMLElement>(null)
  const bounds = useRef<HTMLDivElement>(null)
  const origin = useRef<{ id: number; dx: number; dy: number } | undefined>(undefined)
  const [position, move] = useState<Point>({ x: 1, y: 0.35 })
  const [pinned, pin] = useState(false)
  const [hover, show] = useState(false)
  const [keyboard, focus] = useState(false)
  const [dragging, drag] = useState(false)
  const [sliding, slide] = useState(false)
  const expanded = !full || pinned || hover || keyboard || dragging || sliding || !!p.held
  const on = r.applied > 0
  const moving = r.adjusting === 'start' || r.adjusting === 'stop'
  const active = r.activeVideo && !d.seeking && !d.mediaBusy && !p.fault
  const live = p.live
  const release = useRef(p.release)
  release.current = p.release
  useEffect(() => {
    show(false)
    focus(false)
    slide(false)
    drag(false)
    origin.current = undefined
    return () => release.current()
  }, [full])
  const place = (x: number, y: number) => {
    const area = bounds.current!.getBoundingClientRect()
    const el = card.current!
    move({
      x: clamp((x - area.left) / Math.max(1, area.width - el.offsetWidth), 0, 1),
      y: clamp((y - area.top) / Math.max(1, area.height - el.offsetHeight), 0, 1),
    })
  }
  const label = p.fault
    ? 'Check device'
    : d.otherPairMode
      ? 'In use'
      : p.stopping
        ? 'Stopping…'
        : moving
          ? r.adjusting === 'stop'
            ? 'Stopping…'
            : 'Starting…'
          : on
            ? (live ? 'Live' : 'Sim') + ' · ' + r.applied + '%'
            : 'Off'
  return (
    <div className="gm-area" ref={bounds}>
      <section
        ref={card}
        className={'gm-card' + (expanded ? ' expanded' : '') + (dragging ? ' dragging' : '')}
        aria-label="VacuGlide 2 media controls"
        style={
          full
            ? {
                left: position.x * 100 + '%',
                top: 'calc((100% - var(--gm-height)) * ' + position.y + ')',
                transform: 'translateX(-' + position.x * 100 + '%)',
              }
            : undefined
        }
        onPointerEnter={(e) => {
          if (e.pointerType !== 'touch') show(true)
        }}
        onPointerLeave={() => show(false)}
        onFocus={(e) => {
          if (e.target.matches(':focus-visible')) focus(true)
        }}
        onBlur={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) focus(false)
        }}
      >
        <div className="gm-head">
          {full ? (
            <button
              className="gm-grip"
              title="Drag to move or use arrow keys"
              aria-label="Move Glide controls"
              onPointerDown={(e) => {
                if (!e.isPrimary || e.button !== 0) return
                const rect = card.current!.getBoundingClientRect()
                origin.current = {
                  id: e.pointerId,
                  dx: e.clientX - rect.left,
                  dy: e.clientY - rect.top,
                }
                e.currentTarget.setPointerCapture(e.pointerId)
                drag(true)
              }}
              onPointerMove={(e) => {
                const start = origin.current
                if (start?.id === e.pointerId) place(e.clientX - start.dx, e.clientY - start.dy)
              }}
              onLostPointerCapture={() => {
                origin.current = undefined
                drag(false)
              }}
              onKeyDown={(e) => {
                const step = e.shiftKey ? 60 : 15
                const x = e.key === 'ArrowRight' ? step : e.key === 'ArrowLeft' ? -step : 0
                const y = e.key === 'ArrowDown' ? step : e.key === 'ArrowUp' ? -step : 0
                if (!x && !y) return
                e.preventDefault()
                const rect = card.current!.getBoundingClientRect()
                place(rect.left + x, rect.top + y)
              }}
            >
              <GripVertical size={17} />
            </button>
          ) : (
            <DeviceArt model="glide" />
          )}
          {full ? (
            <button
              className="gm-toggle"
              aria-expanded={expanded}
              onClick={() => {
                pin(!expanded)
                show(false)
                focus(false)
              }}
              title={expanded ? 'Collapse Glide controls' : 'Show Glide controls'}
            >
              VacuGlide 2<ChevronDown size={14} />
            </button>
          ) : (
            <div className="gm-name">
              <b>VacuGlide 2</b>
              <small>Manual control</small>
            </div>
          )}
          <span className={'gm-state' + (on ? ' running' : '')} role="status">
            {label}
          </span>
          {full && (
            <button
              className="gm-pin"
              title={pinned ? 'Unpin controls' : 'Pin controls'}
              aria-label="Pin Glide controls"
              aria-pressed={pinned}
              onClick={() => pin(!pinned)}
            >
              {pinned ? <PinOff size={15} /> : <Pin size={15} />}
            </button>
          )}
        </div>
        <div className="gm-body" hidden={!expanded}>
          <div
            onPointerDown={(e) => {
              if (e.target instanceof HTMLInputElement) slide(true)
            }}
            onPointerUp={() => slide(false)}
            onPointerCancel={() => slide(false)}
            onLostPointerCapture={() => slide(false)}
          >
            <Range
              name="Glide speed"
              value={r.speed}
              min={1}
              max={p.limits.glide.speed}
              disabled={
                !!p.held || !!moving || p.fault || p.limits.glide.speed === 1 || d.otherPairMode
              }
              on={r.selectSpeed}
            />
            <div className="apart gm-scale">
              <small>1%</small>
              <small>Limit {p.limits.glide.speed}%</small>
            </div>
          </div>
          <button
            className={on ? 'stop' : 'primary'}
            disabled={on ? r.adjusting === 'stop' : !active || !!r.adjusting}
            onClick={on ? r.stop : r.start}
          >
            {on ? <Square size={14} fill="currentColor" /> : <Play size={15} fill="currentColor" />}
            {on ? 'Stop Glide' : live ? 'Start Glide' : 'Simulate Glide'}
          </button>
          <div className="gm-strokes">
            <div className="gm-caption">
              <Wind size={15} />
              Hold to adjust
            </div>
            <div className="row">
              <Hold d={d} side="minus" disabled={!active || !on} />
              <Hold d={d} side="plus" disabled={!active || !on} />
            </div>
          </div>
          <BalanceStrip d={d} compact />
          <small className="gm-help">
            {p.fault
              ? 'Check both physical controls.'
              : d.otherPairMode
                ? 'Stop the other run before playing.'
                : !r.activeVideo
                  ? 'Play the video to enable Glide.'
                  : !on
                    ? 'Glide starts separately from Ultra.'
                    : p.held
                      ? 'Holding ' + strokeName(p.held)
                      : r.adjusting
                        ? 'Updating speed…'
                        : 'Pausing the video stops both.'}
          </small>
        </div>
      </section>
    </div>
  )
}
