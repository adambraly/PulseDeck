import { useState, useRef } from 'react'
import {
  ArrowDown,
  ArrowUp,
  ChevronRight,
  Check,
  Download,
  Copy,
  Dices,
  FileUp,
  Layers3,
  Plus,
  Save,
  Search,
  Sparkles,
  Trash2,
  WandSparkles,
  History,
  SlidersHorizontal,
} from 'lucide-react'
import { fromInches } from './pressure.ts'
import { HoldInput } from './Pump.tsx'
import type { Deck } from './useDeck.ts'
import {
  clock,
  duration,
  phase,
  uid,
  shapes,
  generate,
  type Plan,
  type Shape,
  type Phase,
} from './engine.ts'
import { Graph, accents } from './visuals.tsx'
import { Modal, Range, TabChoice, Switch, Stats, Phases } from './ui.tsx'
import { Transport, Bar, Covers } from './dashboard.tsx'
export function Import({ d, dest = 1 }: { d: Deck; dest?: number }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        type="file"
        aria-label="Import script file"
        hidden
        ref={ref}
        accept={d.pump ? '.json' : '.funscript,.csv,.json'}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void d.importFile(f, dest)
          e.target.value = ''
        }}
      />
      <button className="secondary" disabled={d.locked} onClick={() => ref.current?.click()}>
        <FileUp />
        Import script
      </button>
    </>
  )
}
function add(d: Deck) {
  d.pick(
    {
      title: 'New session',
      id: uid(),
      theme: 0,
      pump: d.pump,
      phases: d.pump
        ? [phase('Hold', 5, fromInches(0.5), 'Hold'), phase('Release', 10, 0, 'Break')]
        : [phase('Warm up', 60, 30, 'Rise')],
    },
    1,
  )
}
export function Studio({ d }: { d: Deck }) {
  const { plan, locked, update, show, pump } = d
  const edit = (i: number, change: Partial<Phase>) =>
    update({ ...plan, phases: plan.phases.map((s, j) => (j === i ? { ...s, ...change } : s)) })
  function move(i: number, to: number) {
    const phases = [...plan.phases]
    const [item] = phases.splice(i, 1)
    if (to >= 0) phases.splice(to, 0, item)
    update({ ...plan, phases })
  }
  return (
    <div className="stack">
      <div className="row wrap">
        <button className="secondary" disabled={locked} onClick={() => add(d)}>
          <Plus />
          New
        </button>
        <Import d={d} />
        <button className="secondary" onClick={() => show('export')}>
          <Download />
          Export
        </button>
        <span className="spacer" />
        <button className="primary" disabled={locked} onClick={() => d.save()}>
          <Save />
          Save to library
        </button>
      </div>
      <section className="panel stack">
        <div className="row">
          <input
            className="title-field"
            aria-label="Session title"
            disabled={locked}
            value={plan.title}
            maxLength={70}
            placeholder="Session title"
            onChange={(e) => update({ ...plan, title: e.target.value })}
          />
          <div className="row swatches">
            {accents.map((c, i) => (
              <button
                disabled={locked}
                key={c}
                style={{ background: c }}
                aria-label={'Cover ' + (i + 1)}
                onClick={() => update({ ...plan, theme: i })}
              >
                {plan.theme === i && <Check size={13} />}
              </button>
            ))}
          </div>
        </div>
        <Graph plan={plan} at={d.at} />
        <Bar d={d} />
        <div className="apart">
          <Transport d={d} />
          <Stats plan={plan} />
        </div>
      </section>
      {d.prepared.issue && (
        <button className="alert" onClick={() => d.go(5)}>
          {d.prepared.issue}
          <ChevronRight />
        </button>
      )}
      {plan.points ? (
        <section className="panel stack">
          <h2>Imported motion</h2>
          <p>
            The graph shows the source positions. Playback and motion exports apply your limits. A
            project export preserves the original points.
          </p>
          <Range
            name="Speed limit"
            min={1}
            disabled={locked}
            value={d.limits.speed}
            on={(speed) => d.adjust({ speed })}
          />
        </section>
      ) : (
        <section className="panel stack">
          <div className="apart">
            <h2>
              <Layers3 />
              Phase editor
            </h2>
            <button
              className="secondary"
              disabled={locked || plan.phases.length >= 100}
              onClick={() =>
                update({
                  ...plan,
                  phases: [
                    ...plan.phases,
                    pump ? phase('Release', 10, 0, 'Break') : phase('New phase', 60, 45, 'Wave'),
                  ],
                })
              }
            >
              <Plus />
              Add phase
            </button>
          </div>
          <p>
            {pump
              ? 'Set holds in 0.5 inHg steps up to your vacuum limit. Older values stay unchanged until edited. End with a break to release vacuum.'
              : 'Intensity is a percentage of the speed limit. A break holds the current position.'}
          </p>
          <fieldset disabled={locked} className="phase-table">
            <div className="phase-edit labels">
              <span />
              <span>Phase name</span>
              <span>Pattern</span>
              <span>Seconds</span>
              <span>{pump ? 'Target (inHg)' : 'Intensity %'}</span>
              <span />
            </div>
            {plan.phases.map((s, i) => (
              <div className="phase-edit" key={i}>
                <b style={{ color: accents[i % 6] }}>{String(i + 1).padStart(2, '0')}</b>
                <input
                  aria-label={'Phase ' + (i + 1)}
                  value={s.name}
                  maxLength={48}
                  onChange={(e) => edit(i, { name: e.target.value })}
                />
                <select
                  aria-label={'Pattern ' + (i + 1)}
                  value={s.shape}
                  onChange={(e) => {
                    const shape = e.target.value as Shape
                    edit(i, {
                      shape,
                      level: shape === 'Break' ? 0 : s.level || (pump ? fromInches(0.5) : 45),
                    })
                  }}
                >
                  {(pump ? ['Hold', 'Break'] : shapes).map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
                <input
                  aria-label={'Duration ' + (i + 1)}
                  type="number"
                  min={1}
                  max={3600}
                  value={s.secs || ''}
                  onChange={(e) =>
                    edit(i, { secs: Math.max(0, Math.min(3600, Math.floor(+e.target.value))) })
                  }
                  onBlur={() => {
                    if (!s.secs) edit(i, { secs: 1 })
                  }}
                />
                {pump ? (
                  s.shape === 'Hold' ? (
                    <HoldInput index={i} level={s.level} on={(level) => edit(i, { level })} />
                  ) : (
                    <small className="release-label">Release</small>
                  )
                ) : (
                  <input
                    aria-label={'Intensity ' + (i + 1)}
                    type="number"
                    disabled={s.shape === 'Break'}
                    min={0}
                    max={100}
                    value={s.level}
                    onChange={(e) =>
                      edit(i, {
                        level: Math.max(0, Math.min(100, Math.floor(+e.target.value))),
                      })
                    }
                  />
                )}
                <div className="row arrows">
                  <button
                    className="icon"
                    disabled={i === 0}
                    title="Move earlier"
                    onClick={() => move(i, i - 1)}
                  >
                    <ArrowUp />
                  </button>
                  <button
                    className="icon"
                    disabled={i === plan.phases.length - 1}
                    title="Move later"
                    onClick={() => move(i, i + 1)}
                  >
                    <ArrowDown />
                  </button>
                  <button
                    className="icon"
                    title="Remove phase"
                    disabled={plan.phases.length === 1}
                    onClick={() => move(i, -1)}
                  >
                    <Trash2 />
                  </button>
                </div>
              </div>
            ))}
          </fieldset>
        </section>
      )}
      {d.dialog === 'export' && (
        <Modal title="Export session" close={() => show('')}>
          <p>
            Project files preserve editable phases.{' '}
            {pump
              ? 'Projects and device exports use kPa internally. The editor displays inHg.'
              : 'Device formats include your current limits.'}
          </p>
          {['project', ...(pump ? ['exercises'] : ['funscript', 'csv'])].map((format) => (
            <button
              className="secondary full"
              key={format}
              onClick={() => {
                d.exportPlan(format)
                show('')
              }}
            >
              <Download />
              {format === 'project'
                ? 'PulseDeck project (.pulse.json)'
                : format === 'exercises'
                  ? 'Pump exercises (.json)'
                  : format === 'csv'
                    ? 'CSV (.csv)'
                    : 'Funscript (.funscript)'}
            </button>
          ))}
        </Modal>
      )}
    </div>
  )
}
export function Generator({ d }: { d: Deck }) {
  const [inbox, fill] = useState<{ plans: Plan[]; config: string }>({ plans: [], config: '' })
  async function refresh() {
    try {
      fill(await window.pulse.drafts())
      d.show('inbox')
    } catch {
      d.note('Could not read local drafts.')
    }
  }
  const [minutes, m] = useState(12),
    [count, n] = useState(6),
    [peak, p] = useState(70),
    [style, shape] = useState('Mixed'),
    [breaks, toggle] = useState(true)
  const [draft, setDraft] = useState(() => generate(12, 6, 70, 'Mixed', true)),
    [phrase, say] = useState('')
  function roll() {
    const time = phrase.match(/(\d+)\s*min/i),
      amount = phrase.match(/(\d+)\s*(phases|parts|blocks)/i),
      level = phrase.match(/(\d+)\s*%/)
    const kind = phrase.match(/smooth|intervals|mixed/i)?.[0].toLowerCase()
    const nextStyle = kind ? kind[0].toUpperCase() + kind.slice(1) : style
    const rest = /no breaks|without breaks/i.test(phrase)
      ? false
      : /breaks|rests/i.test(phrase) || breaks
    const t = time ? +time[1] : minutes,
      c = amount ? +amount[1] : count,
      a = level ? +level[1] : peak
    if (phrase && !time && !amount && !level && !kind && !/breaks|rests/i.test(phrase))
      return d.note('Try “10 min, smooth, 5 phases, 60%, breaks”.')
    try {
      const next = generate(t, c, a, nextStyle, rest)
      setDraft(next)
      m(t)
      n(c)
      p(a)
      shape(nextStyle)
      toggle(rest)
      say('')
    } catch (e) {
      d.note((e as Error).message)
    }
  }
  if (d.pump)
    return (
      <section className="panel stack">
        <h2>Pressure sessions</h2>
        <p>
          Pressure is never randomized. Create a hold and release routine in Session studio, then
          set a vacuum limit in Settings.
        </p>
        <button className="primary fit" disabled={d.locked} onClick={() => add(d)}>
          Create pressure plan
        </button>
      </section>
    )
  return (
    <div className="stack">
      <section className="panel stack">
        <div className="apart">
          <h2>
            <Sparkles />
            Quick prompt
          </h2>
          <button className="textbtn" onClick={refresh}>
            MCP drafts <ChevronRight size={15} />
          </button>
        </div>
        <p>Local keyword planner. Specify minutes, pattern, phases, peak percentage or breaks.</p>
        <div className="row">
          <input
            className="grow"
            aria-label="Quick prompt"
            value={phrase}
            onChange={(e) => say(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') roll()
            }}
            placeholder="12 min, smooth, 6 phases, 65%, with breaks"
          />
          <button className="primary" onClick={roll}>
            <WandSparkles />
            Generate
          </button>
        </div>
      </section>
      <div className="split equal">
        <section className="panel stack">
          <h2>
            <SlidersHorizontal />
            Preferences
          </h2>
          <TabChoice choices={['Mixed', 'Smooth', 'Intervals']} value={style} on={shape} />
          <Range name="Duration" unit=" min" min={1} max={120} value={minutes} on={m} />
          <Range name="Phases" unit="" min={2} max={12} value={count} on={n} />
          <Range name="Peak ceiling" min={5} max={100} value={peak} on={p} />
          <div className="apart">
            Include breaks <Switch name="Include breaks" checked={breaks} on={toggle} />
          </div>
          <button className="secondary full" onClick={roll}>
            <Dices />
            Generate variation
          </button>
        </section>
        <section className="panel stack">
          <div className="apart">
            <h2>{draft.title}</h2>
            <Stats plan={draft} />
          </div>
          <Graph plan={draft} />
          <Phases plan={draft} at={0} seek={() => {}} playing={false} locked />
          <button className="primary full" disabled={d.locked} onClick={() => d.pick(draft, 1)}>
            Open in studio <ChevronRight />
          </button>
        </section>
      </div>
      {d.dialog === 'inbox' && d.page === 2 && (
        <Modal title="MCP drafts" close={() => d.show('')}>
          <div className="apart">
            <small>{inbox.plans.length} recent local drafts</small>
            <button className="textbtn" onClick={refresh}>
              Refresh
            </button>
          </div>
          {inbox.plans.length > 0 && (
            <div className="phase-list">
              {inbox.plans.map((p) => (
                <button
                  className="phase"
                  key={p.id}
                  disabled={d.locked}
                  onClick={() => {
                    d.show('')
                    d.pick(p, 1)
                  }}
                >
                  <span className="truncate">{p.title}</span>
                  <span className="spacer" />
                  <small>{clock(duration(p))}</small>
                  <ChevronRight size={15} />
                </button>
              ))}
            </div>
          )}
          <p>
            Connect an MCP desktop client using the configuration below. The local planner needs
            Node.js 22.12 or later and offers one tool, draft_session. It cannot access your token
            or control a device.
          </p>
          <textarea
            aria-label="MCP configuration"
            readOnly
            rows={10}
            value={inbox.config}
            onFocus={(e) => e.target.select()}
          />
          <small>
            Draft files stay in %APPDATA%\\PulseDeck\\Drafts. Open one here to review it. No client
            is connected automatically.
          </small>
        </Modal>
      )}
    </div>
  )
}
export function Library({ d }: { d: Deck }) {
  const [q, search] = useState(''),
    [tab, select] = useState('All'),
    [del, remove] = useState<Plan | null>(null)
  const items = d.list.filter(
    (p) =>
      p.title.toLowerCase().includes(q.toLowerCase()) &&
      (tab === 'All' ||
        (tab === 'Favorites' ? d.data.favorites.includes(p.id) : d.data.plans.includes(p))),
  )
  return (
    <div className="stack">
      <div className="row wrap">
        <div className="search">
          <Search />
          <input placeholder="Search library" value={q} onChange={(e) => search(e.target.value)} />
        </div>
        <span className="spacer" />
        <Import d={d} />
        <button className="primary" disabled={d.locked} onClick={() => add(d)}>
          <Plus />
          New session
        </button>
      </div>
      <TabChoice choices={['All', 'Favorites', 'Saved', 'History']} value={tab} on={select} />
      {tab === 'History' ? (
        <section className="panel stack">
          <div className="apart">
            <h2>
              <History />
              Playback history
            </h2>
            <button className="textbtn" onClick={() => d.patch({ history: [] })}>
              Clear history
            </button>
          </div>
          <p>
            {d.data.privateMode
              ? 'Private mode is on. History is disabled in Settings.'
              : d.data.history.length +
                ' sessions · ' +
                clock(d.data.history.reduce((sum, h) => sum + h.ms, 0)) +
                ' total'}
          </p>
          {d.data.history.map((h) => (
            <div key={h.time} className="apart history">
              <b>{h.title}</b>
              <small>
                {h.live ? 'Device' : 'Simulation'} · {new Date(h.time).toLocaleString()}
              </small>
              <b>{clock(h.ms)}</b>
            </div>
          ))}
        </section>
      ) : (
        <>
          {!items.length && (
            <section className="panel empty">
              No matching sessions. Save a session from the studio or try another filter.
            </section>
          )}
          <Covers d={d} items={items} />
          {items.some((p) => d.data.plans.includes(p)) && (
            <section className="panel stack">
              <h2>Manage saved sessions</h2>
              {items
                .filter((p) => d.data.plans.includes(p))
                .map((p) => (
                  <div className="row history" key={p.id}>
                    <b>{p.title}</b>
                    <span className="spacer" />
                    <button className="textbtn" disabled={d.locked} onClick={() => d.pick(p, 1)}>
                      Edit
                    </button>
                    <button
                      className="icon"
                      disabled={d.locked}
                      title="Duplicate"
                      onClick={() =>
                        d.pick({ ...p, id: uid(), title: (p.title + ' copy').slice(0, 70) }, 1)
                      }
                    >
                      <Copy />
                    </button>
                    <button className="icon" title="Delete" onClick={() => remove(p)}>
                      <Trash2 />
                    </button>
                  </div>
                ))}
            </section>
          )}
        </>
      )}
      {del && (
        <Modal title="Delete saved session?" close={() => remove(null)}>
          <p>{del.title} will be removed from your library.</p>
          <button
            className="stop full"
            onClick={() => {
              d.patch({
                plans: d.data.plans.filter((p) => p !== del),
                favorites: d.data.favorites.filter((id) => id !== del.id),
              })
              remove(null)
            }}
          >
            Delete session
          </button>
        </Modal>
      )}
    </div>
  )
}
