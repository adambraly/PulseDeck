import { useState, useRef, useMemo, useLayoutEffect } from 'react'
import {
  ArrowDown,
  BookOpen,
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
import {
  glideCopy,
  initialRecipe,
  motorDraft,
  phaseCount,
  regionBounds,
  valveSummary,
  type Recipe,
  type Pattern,
  type Region,
} from './recipes.ts'
import { MotorOptions, StudioLimits, PumpGenerator } from './PhaseControls.tsx'
import { parseGlidePrompt, glidePromptDraft, type GlidePrompt } from './glidePrompt.ts'
import { PromptGuide } from './PromptGuide.tsx'
import { promptGuide } from './promptGuide.ts'
import { parseUltraPrompt, ultraPromptDraft, type UltraPrompt } from './ultraPrompt.ts'
import { StudioTimeline } from './StudioTimeline.tsx'
import { compatible, hasValves, profiles, peakSpeed } from './profiles.ts'
import { fromInches } from './pressure.ts'
import { HoldInput } from './Pump.tsx'
import type { Deck } from './useDeck.ts'
import {
  clock,
  models,
  duration,
  locate,
  phase,
  uid,
  shapes,
  type Plan,
  type Shape,
  type Phase,
} from './engine.ts'
import { Graph, accents } from './visuals.tsx'
import { Modal, Range, TabChoice, Switch, Stats, Phases } from './ui.tsx'
import { Transport, Covers } from './dashboard.tsx'
export function Import({ d, dest = 1 }: { d: Deck; dest?: number }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <>
      <input
        type="file"
        aria-label="Import script file"
        hidden
        ref={ref}
        accept={d.pump ? '.pulse.json' : '.funscript,.csv,.json'}
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) void d.importFile(f, dest)
          e.target.value = ''
        }}
      />
      <button className="secondary" disabled={d.locked} onClick={() => ref.current?.click()}>
        <FileUp />
        {d.pump ? 'Import pressure project' : 'Import script'}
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
  const profile = profiles[d.model]
  const glide = d.model === 'glide'
  const t = Math.max(0, Math.min(duration(plan), d.at + d.limits.offset))
  const current = locate(plan, t).index
  const viewport = useRef<HTMLDivElement>(null)
  const [follow, setFollow] = useState(true)
  useLayoutEffect(() => {
    const list = viewport.current
    if (!follow || !list) return
    const row = list.querySelector<HTMLElement>('[aria-current="step"]')
    if (!row) return
    // Only move the phase list. The timeline, controls and page keep their positions.
    const align = () => {
      if (list.contains(document.activeElement) && !d.playing) return
      const heading = list.querySelector<HTMLElement>('.labels')?.offsetHeight ?? 0
      list.scrollTop = row.offsetTop - heading - 10
    }
    align()
    const observer = new ResizeObserver(align)
    observer.observe(list)
    return () => observer.disconnect()
  }, [follow, current, d.playing, plan.id])
  const motionDefaults = () => {
    const speed = plan.ultraRules?.minSpeed ?? plan.glideRules?.minSpeed
    const bounds = plan.ultraRules
    return {
      ...(speed !== undefined ? { level: speed, fixedSpeed: true } : {}),
      ...(bounds?.low !== undefined && bounds.high !== undefined
        ? { travel: { low: bounds.low, high: bounds.high } }
        : {}),
    }
  }
  const edit = (i: number, change: Partial<Phase>) =>
    update({ ...plan, phases: plan.phases.map((s, j) => (j === i ? { ...s, ...change } : s)) })
  function move(i: number, to: number) {
    const phases = [...plan.phases]
    const [item] = phases.splice(i, 1)
    if (to >= 0) phases.splice(to, 0, item)
    update({ ...plan, phases })
  }
  return (
    <div className="stack studio">
      <div className="row wrap">
        <button className="secondary" disabled={locked} onClick={() => add(d)}>
          <Plus />
          New
        </button>
        <Import d={d} />
        {glide && !plan.points && !hasValves(plan) && !plan.glideRules && (
          <button className="secondary" disabled={locked} onClick={() => show('glide-copy')}>
            <Copy />
            Make Glide copy
          </button>
        )}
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
        <StudioTimeline d={d} t={t} />
        <div className="apart">
          <Transport d={d} />
          <Stats plan={plan} />
        </div>
      </section>
      {d.prepared.issue && (
        <div role="alert" className="alert">
          {d.prepared.issue}
          <span className="spacer" />
          <button className="textbtn" onClick={() => d.go(5)}>
            Settings <ChevronRight />
          </button>
        </div>
      )}
      {plan.points ? (
        <section className="panel stack">
          <h2>Imported motion</h2>
          <p>
            The graph shows the source positions.{' '}
            {glide
              ? 'VacuGlide 2 converts the rate of position changes to motor speed. Both valves stay closed.'
              : 'AI Ultra follows the prepared travel and speed limits.'}{' '}
            Project export preserves the original points.
          </p>
          <StudioLimits d={d} />
        </section>
      ) : (
        <section className="panel stack">
          <div className="apart">
            <h2>
              <Layers3 />
              {profile.editor}
            </h2>
            <div className="row">
              <div className="row follow-control">
                Follow phase <Switch name="Follow phase" checked={follow} on={setFollow} />
              </div>
              {pump && (
                <button
                  className="secondary"
                  disabled={locked || plan.phases.length >= 100}
                  onClick={() => {
                    const phases = [...plan.phases]
                    phases.splice(
                      phases.at(-1)?.shape === 'Break' ? phases.length - 1 : phases.length,
                      0,
                      phase('Hold', 5, fromInches(0.5), 'Hold'),
                    )
                    update({ ...plan, phases })
                  }}
                >
                  <Plus />
                  Add hold
                </button>
              )}
              <button
                className="secondary"
                disabled={locked || plan.phases.length >= 100}
                onClick={() =>
                  update({
                    ...plan,
                    phases: [
                      ...plan.phases,
                      pump
                        ? phase('Release', 10, 0, 'Break')
                        : { ...phase('New phase', 60, 45, 'Steady'), ...motionDefaults() },
                    ],
                  })
                }
              >
                <Plus />
                {pump ? 'Add release' : 'Add phase'}
              </button>
            </div>
          </div>
          <StudioLimits d={d} />
          <details className="studio-guide">
            <summary>
              {pump
                ? 'Hold and release settings'
                : glide
                  ? 'How speed and valve timing work'
                  : 'How speed and travel work'}
            </summary>
            <p>
              {pump
                ? 'Set each hold in inHg. Release returns the target to ambient. Finish with a release.'
                : 'Speed is a percentage of full script speed. Patterns vary up to that peak. Preset speeds follow your limit until you edit them.'}
            </p>
            {d.model === 'ultra' && (
              <>
                <p>
                  Click a phase number while paused or simulating to jump to its start. Speed bars
                  show the planned script rate. The dot follows script positions. Each shaded band
                  shows the target travel for that phase.
                </p>
                <p>
                  Choose Low, Middle, High or Full range, or type two positions at least 10 points
                  apart. The motor travels toward new regions at the phase speed. Hold still keeps
                  the last position. Short moves can lower the speed. The app has no live position
                  measurement.
                </p>
              </>
            )}
            {glide && (
              <>
                <p>
                  Each color marks a phase. Select its number to jump there while paused or
                  simulating. Bar height shows planned speed. Wave varies the speed up to the phase
                  peak. The Stroke rows mark planned valve openings, with totals on the right.
                </p>
                <p>
                  <b>First pulse</b> sets the delay from the phase start. Zero starts immediately.{' '}
                  <b>Open for</b> sets the pulse length in milliseconds. <b>Closed gap</b> is the
                  wait between pulses in seconds. Zero gives one pulse.
                </p>
                <p>
                  <b>Max pulses</b> stops the group early. Leave it blank for as many complete
                  pulses as fit. Prompt limits still apply. Opening times are relative to each phase
                  and live timing depends on the network.
                </p>
              </>
            )}
          </details>
          <div className="phase-window" ref={viewport}>
            <fieldset
              disabled={locked}
              className={'phase-table ' + (pump ? 'pump-rows' : 'motor-rows')}
            >
              <div className="phase-edit labels">
                <span />
                <span>Phase name</span>
                <span>{pump ? 'Action' : 'Speed pattern'}</span>
                <span>Time (s)</span>
                <span>{pump ? 'Target (inHg)' : 'Peak %'}</span>
                {!pump && <span>{glide ? 'Valve' : 'Travel'}</span>}
                <span />
              </div>
              {plan.phases.map((s, i) => (
                <div
                  className="phase-edit"
                  key={i}
                  aria-current={i === current ? 'step' : undefined}
                  style={
                    {
                      '--phase-color': pump
                        ? '#ffb38c'
                        : s.shape === 'Break'
                          ? '#babcc8'
                          : accents[i % accents.length],
                    } as React.CSSProperties
                  }
                >
                  <b title={i === current ? 'Current phase' : 'Phase ' + (i + 1)}>
                    {String(i + 1).padStart(2, '0')}
                  </b>
                  <input
                    aria-label={'Phase ' + (i + 1)}
                    value={s.name}
                    maxLength={48}
                    onChange={(e) => edit(i, { name: e.target.value })}
                  />
                  <select
                    aria-label={(pump ? 'Action ' : 'Pattern ') + (i + 1)}
                    value={s.shape}
                    onChange={(e) => {
                      const shape = e.target.value as Shape
                      edit(i, {
                        shape,
                        level:
                          shape === 'Break'
                            ? 0
                            : s.level ||
                              (pump
                                ? fromInches(0.5)
                                : s.fixedSpeed
                                  ? Math.min(d.limits.speed, 20)
                                  : 45),
                        ...(shape === 'Break'
                          ? {
                              valve: undefined,
                              travel: undefined,
                              recovery: undefined,
                              dip: undefined,
                            }
                          : s.shape === 'Break'
                            ? motionDefaults()
                            : {}),
                      })
                    }}
                  >
                    {(pump ? ['Hold', 'Break'] : shapes).map((x) => (
                      <option key={x} value={x}>
                        {x === 'Break'
                          ? pump
                            ? 'Release'
                            : glide
                              ? 'Stop motor'
                              : 'Hold still'
                          : x}
                      </option>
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
                    <MotorOptions d={d} s={s} i={i} edit={edit} />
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
          </div>
        </section>
      )}
      {d.dialog === 'glide-copy' && (
        <Modal title="Make a Glide copy?" close={() => show('')}>
          <p>
            Keep the total duration, rest periods and peak speeds. PulseDeck splits long moving
            phases into shorter sections, restarts each speed pattern and adds alternating Stroke −
            and Stroke + pulses.
          </p>
          <p>
            Your saved original stays unchanged. This replaces the current working draft. Review the
            new timings before you play.
          </p>
          <button
            className="primary"
            onClick={() => {
              try {
                const copy = glideCopy(plan)
                d.pick(copy, 1)
                show('')
              } catch (error) {
                d.fail(error)
              }
            }}
          >
            Create editable copy
          </button>
        </Modal>
      )}
      {d.dialog === 'export' && (
        <Modal title="Export session" close={() => show('')}>
          <p>
            Project files preserve editable phases.{' '}
            {pump
              ? 'Projects and device exports use kPa internally. The editor displays inHg.'
              : hasValves(plan)
                ? 'Use the project to keep valve timing. Funscript and CSV contain only the motor speed track.'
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
  const [recipe, configure] = useState(() => initialRecipe(d.model, d.limits.minutes))
  const [seed, shuffle] = useState(() => Math.floor(Math.random() * 4294967296))
  const [phrase, say] = useState('')
  const promptField = useRef<HTMLTextAreaElement>(null)
  const guide = useMemo(
    () => promptGuide(d.model === 'glide' ? 'glide' : 'ultra', d.limits),
    [d.model, d.limits],
  )
  function insertExample(text: string) {
    say(text)
    setProblem('')
    d.show('')
    requestAnimationFrame(() => promptField.current?.focus())
  }
  const glide = d.model === 'glide'
  const [applied, setApplied] = useState<{
    text: string
    spec: GlidePrompt | UltraPrompt
    settings: string
    plan: Plan
  }>()
  const [problem, setProblem] = useState('')
  const spec = applied?.spec
  const draft = useMemo(
    () => applied?.plan ?? motorDraft(glide ? 'glide' : 'ultra', d.limits, recipe, seed),
    [glide, d.limits, recipe, seed, applied],
  )
  const { minutes, count, peak, style, breaks, region: travelBand, valve, gap: pulseGap } = recipe
  const change = (patch: Partial<Recipe>) => configure((prev) => ({ ...prev, ...patch }))
  const settings = [
    d.limits.speed,
    d.limits.minutes,
    glide ? '' : d.limits.low,
    glide ? '' : d.limits.high,
  ].join('/')
  const dirty =
    phrase.trim() !== (applied?.text ?? '') || (!!applied && applied.settings !== settings)
  const over = (spec?.rules.maxSpeed ?? 0) > d.limits.speed
  const ready = !dirty && !problem && !over
  function resetPrompt() {
    setProblem('')
    say('')
    setApplied(undefined)
  }
  function roll() {
    const nextSeed = Math.floor(Math.random() * 4294967296)
    if (!phrase.trim()) {
      resetPrompt()
      shuffle(nextSeed)
      return
    }
    try {
      const spec = glide
        ? parseGlidePrompt(phrase, recipe, d.limits.speed)
        : parseUltraPrompt(phrase, recipe, d.limits)
      const plan =
        'travelDescription' in spec
          ? ultraPromptDraft(spec, d.limits, nextSeed)
          : glidePromptDraft(spec, d.limits, nextSeed)
      setProblem('')
      setApplied({ text: phrase.trim(), spec, settings, plan })
    } catch (error) {
      setProblem((error as Error).message)
    }
  }
  if (d.pump) return <PumpGenerator d={d} />
  const matching = inbox.plans.filter((p) => compatible(p, d.model))
  const travel = regionBounds(travelBand, d.limits, 0)
  return (
    <div className="stack motor-generator">
      <section className="panel stack">
        <div className="apart">
          <h2>
            <Sparkles />
            {models[d.model]} · Quick prompt
          </h2>
          <div className="row">
            <button
              className="prompt-help"
              aria-haspopup="dialog"
              onClick={() => d.show('prompt-guide')}
            >
              <BookOpen size={15} />
              What can I type?
            </button>
            <button className="textbtn" onClick={refresh}>
              MCP drafts <ChevronRight size={15} />
            </button>
          </div>
        </div>
        {d.dialog === 'prompt-guide' && d.page === 2 && (
          <PromptGuide
            model={glide ? 'glide' : 'ultra'}
            limits={d.limits}
            entries={guide}
            hasText={!!phrase.trim()}
            close={() => d.show('')}
            choose={insertExample}
            append={(word) => insertExample(phrase.trim().replace(/[, ]+$/, '') + ', ' + word)}
          />
        )}
        <div className="row wrap glide-examples">
          <small>Try a prompt</small>
          {guide
            .filter((e) => e.shortcut)
            .map(({ shortcut, prompt }) => (
              <button key={shortcut} title={prompt} onClick={() => insertExample(prompt)}>
                {shortcut}
              </button>
            ))}
        </div>
        <div className="row">
          <textarea
            ref={promptField}
            className="glide-phrase grow"
            aria-label="Quick prompt"
            rows={2}
            maxLength={1000}
            value={phrase}
            onChange={(e) => {
              say(e.target.value)
              setProblem('')
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault()
                roll()
              }
            }}
            placeholder={
              glide
                ? '5 min, min speed 20%, max speed 35%, alternate max suction and Stroke + ×2'
                : '5 min, 6 phases, 20–35% speed, alternate low and high, smooth'
            }
          />
          <button className="primary" onClick={roll}>
            <WandSparkles /> Generate
          </button>
        </div>
        <div className="apart">
          <small>
            Local rules · Max speed uses your {d.limits.speed}% limit.{' '}
            {glide
              ? 'Max suction requests five Stroke − pulses. Pressure is not measured.'
              : 'Full travel uses your ' + d.limits.low + '–' + d.limits.high + '% range.'}
          </small>
          {(applied || phrase) && (
            <button className="textbtn" onClick={resetPrompt}>
              Clear prompt
            </button>
          )}
        </div>
        {problem ? (
          <div className="alert" role="alert">
            {problem}
            <span className="spacer" />
            <button className="textbtn" onClick={() => d.show('prompt-guide')}>
              Browse phrases <ChevronRight size={15} />
            </button>
          </div>
        ) : dirty ? (
          <small role="status">Generate to update the preview. The previous draft is locked.</small>
        ) : over ? (
          <div className="alert" role="alert">
            Requested speed exceeds your {d.limits.speed}% limit. Edit the prompt or review Settings
            before opening this draft.
            <button className="textbtn" onClick={() => d.go(5)}>
              Settings <ChevronRight />
            </button>
          </div>
        ) : null}
      </section>
      <div className="split equal">
        <section className="panel stack">
          {spec ? (
            <>
              <h2>
                <SlidersHorizontal /> Prompt settings
              </h2>
              <div
                className={
                  glide ? 'glide-interpretation' : 'glide-interpretation ultra-interpretation'
                }
                aria-label="Prompt settings"
              >
                <strong>
                  {spec.recipe.minutes} min ·{' '}
                  {'hold' in spec && spec.hold
                    ? draft.phases.filter((s) => s.shape !== 'Break').length +
                      ' moves + ' +
                      draft.phases.filter((s) => s.shape === 'Break').length +
                      ' holds'
                    : draft.phases.length + ' phases'}{' '}
                  ·{' '}
                  {spec.rules.minSpeed !== undefined && spec.rules.minSpeed === spec.rules.maxSpeed
                    ? 'Steady'
                    : spec.recipe.style === 'Rise'
                      ? 'Staircase'
                      : spec.recipe.style}{' '}
                  · {draft.phases.some((s) => s.shape === 'Break') ? 'With breaks' : 'No breaks'}
                </strong>
                {spec.summary.map((line, i) => (
                  <div key={i}>{line}</div>
                ))}
                {'custom' in spec && !spec.custom && (
                  <div>
                    {spec.recipe.valve === 'closed'
                      ? 'Both valves stay closed'
                      : 'Valve pattern · ' + spec.recipe.valve}
                  </div>
                )}
              </div>
              <small>
                Edit the prompt to change these settings.{' '}
                {glide
                  ? 'The pulse counts in the preview are totals for the full session.'
                  : 'The preview shows the target positions for each moving phase.'}
              </small>
            </>
          ) : (
            <>
              <h2>
                <SlidersHorizontal />
                Preferences
              </h2>
              <TabChoice
                choices={['Mixed', 'Smooth', 'Intervals']}
                value={style}
                on={(value) => change({ style: value })}
              />
              <Range
                name="Duration"
                unit=" min"
                min={1}
                max={120}
                value={minutes}
                on={(value) => change({ minutes: value, count: phaseCount(d.model, value) })}
              />
              <Range
                name="Phases"
                unit=""
                min={2}
                max={Math.min(100, minutes * 20)}
                value={count}
                on={(value) => change({ count: value })}
              />
              <Range
                name="Peak speed (% of limit)"
                min={5}
                max={100}
                value={peak}
                on={(value) => change({ peak: value })}
              />
              {d.model === 'ultra' ? (
                <label className="apart">
                  Travel region
                  <select
                    aria-label="Travel region"
                    value={travelBand}
                    onChange={(e) => change({ region: e.target.value as Region })}
                  >
                    <option value="vary">Vary travel</option>
                    <option value="all">Full allowed range</option>
                    <option value="low">Low</option>
                    <option value="middle">Middle</option>
                    <option value="high">High</option>
                  </select>
                </label>
              ) : (
                <>
                  <label className="apart">
                    Stroke valve
                    <select
                      aria-label="Draft valve"
                      value={valve}
                      onChange={(e) => change({ valve: e.target.value as Pattern })}
                    >
                      <option value="alternating">Alternating</option>
                      <option value="closed">Closed</option>
                      <option value="minus">Stroke −</option>
                      <option value="plus">Stroke +</option>
                    </select>
                  </label>
                  {(valve === 'minus' || valve === 'plus') && (
                    <label className="apart">
                      300 ms opening
                      <select
                        aria-label="Draft valve interval"
                        value={pulseGap}
                        onChange={(e) => change({ gap: Number(e.target.value) })}
                      >
                        <option value={0}>Once per phase</option>
                        {[5, 10, 15, 30].map((secs) => (
                          <option key={secs} value={secs}>
                            {secs} s closed
                          </option>
                        ))}
                      </select>
                    </label>
                  )}
                </>
              )}
              <div className="apart">
                Include breaks{' '}
                <Switch
                  name="Include breaks"
                  checked={breaks}
                  on={(value) => change({ breaks: value })}
                />
              </div>
            </>
          )}
          <button className="secondary full" disabled={!!problem || dirty} onClick={roll}>
            <Dices />
            Generate variation
          </button>
        </section>
        <section className="panel stack">
          <div className="apart">
            <h2>{draft.title}</h2>
            <Stats plan={draft} />
          </div>
          <small>
            {profiles[d.model].session} · Peak{' '}
            {Math.max(...draft.phases.map((s) => peakSpeed(s, d.limits.speed)))}% speed{' '}
            {glide
              ? ' · ' + valveSummary(draft)
              : spec && 'travelDescription' in spec
                ? ' · ' + spec.travelDescription
                : travelBand === 'vary'
                  ? ' · Variable travel'
                  : ' · ' +
                    (travel?.low ?? d.limits.low) +
                    '–' +
                    (travel?.high ?? d.limits.high) +
                    '% travel'}
          </small>
          <Graph plan={draft} cap={Math.max(d.limits.speed, spec?.rules.maxSpeed ?? 0)} />
          <Phases plan={draft} at={0} seek={() => {}} playing={false} preview locked />
          {(spec?.recipe.minutes ?? minutes) > d.limits.minutes && (
            <small>
              Shorten the draft or adjust the {d.limits.minutes} minute limit before playback.
            </small>
          )}
          <button
            className="primary full"
            disabled={d.locked || !ready}
            onClick={() => d.pick(draft, 1)}
          >
            Open in studio <ChevronRight />
          </button>
        </section>
      </div>
      {d.dialog === 'inbox' && d.page === 2 && (
        <Modal title="MCP drafts" close={() => d.show('')}>
          <div className="apart">
            <small>{matching.length} compatible local drafts</small>
            <button className="textbtn" onClick={refresh}>
              Refresh
            </button>
          </div>
          {matching.length > 0 && (
            <div className="phase-list">
              {matching.map((p) => (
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
      <small>
        {models[d.model]} ·{' '}
        {tab === 'History' ? 'History across devices' : profiles[d.model].formats}
      </small>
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
                {h.model ? models[h.model] + ' · ' : ''}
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
