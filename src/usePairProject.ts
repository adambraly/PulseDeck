import { useState, useRef, useMemo, useEffect } from 'react'
import { clamp, uid, type Saved } from './engine.ts'
import {
  planPair,
  pairStarters,
  pairPrompts,
  generatePair,
  readPairProject,
  type PairProject,
  type PairStep,
} from './pairProject.ts'
import { type PairLimits } from './paired.ts'

import type { usePair } from './usePair.ts'
// Simulation and the reported live playhead share rendering, never a start action.
export function usePairProject(
  limits: PairLimits,
  engaged: boolean,
  blocked: boolean,
  pair: ReturnType<typeof usePair>,
  data: Saved,
  patch: (s: Partial<Saved>) => void,
  note: (s: string) => void,
  go: (page: number) => void,
) {
  const starters = useMemo(() => pairStarters(limits), [limits])
  const [draft, setDraft] = useState<PairProject | null>(null)
  const project = draft ?? starters[0]
  const [request, setRequest] = useState<string>(pairPrompts[0][1])
  const [result, setResult] = useState<ReturnType<typeof generatePair> | null>(null)
  const [error, setError] = useState('')
  const [at, setAt] = useState(0)
  const [playing, setPlaying] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [pending, setPending] = useState<PairProject | null>(null)
  const [selected, select] = useState(0)
  const stamp = useRef(0)
  const saved = data.pairedProjects ?? []
  const inspect = (source: PairProject) => {
    try {
      return { timeline: planPair(source, limits), issue: '' }
    } catch (e) {
      return { timeline: undefined, issue: (e as Error).message }
    }
  }
  const { timeline, issue } = useMemo(() => inspect(project), [project, limits])
  const preview = useMemo(() => (result ? inspect(result.project) : undefined), [result, limits])
  const duration = timeline?.duration ?? 0
  const index = Math.max(0, timeline?.spans.findLastIndex((s) => at >= s.start) ?? 0)
  const issues = timeline?.issues ?? [issue]
  const locked = playing || pair.studioBusy
  const canSeek = !pair.studioBusy || (pair.paused && !pair.requesting)
  const canPlay = !!timeline && !issues.length && !blocked && engaged && !pair.studioBusy
  const liveRef = useRef(false)
  useEffect(() => {
    const s = pair.studio
    if (!s) {
      if (liveRef.current) {
        setAt(0)
        select(0)
      }
      liveRef.current = false
      return
    }
    liveRef.current = true
    setPlaying(false)
    const sync = () =>
      setAt(Math.min(s.duration, s.at + (pair.running ? Math.max(0, Date.now() - s.stamp) : 0)))
    sync()
    if (!pair.running) return
    const timer = setInterval(sync, 60)
    return () => clearInterval(timer)
  }, [pair.running, pair.paused, pair.running ? pair.studio?.stamp : !!pair.studio])
  function startLive() {
    if (playing || blocked || !timeline || issues.length || !engaged) return
    void pair.playStudio(project, at >= duration ? 0 : at)
  }
  const [seed, setSeed] = useState(23)
  function prompt(text: string) {
    setRequest(text)
    setResult(null)
    setError('')
  }
  function generate(text = request, vary = false) {
    const next = vary ? seed + 1 : 23
    setSeed(next)
    prompt(text)
    try {
      setResult(generatePair(text, limits, next))
    } catch (e) {
      setError((e as Error).message)
    }
  }
  function stop() {
    setPlaying(false)
    setAt(0)
    select(0)
  }
  function seek(ms: number) {
    if (!canSeek) return
    const t = clamp(ms, 0, duration)
    stamp.current = performance.now() - t
    setAt(t)
    select(Math.max(0, timeline?.spans.findLastIndex((s) => t >= s.start) ?? 0))
  }
  function jump(i: number) {
    if (!canSeek) return
    if (timeline) seek(timeline.spans[i].start)
    else {
      setAt(project.steps.slice(0, i).reduce((t, s) => t + s.secs * 1000, 0))
      select(i)
    }
  }
  function toggle() {
    if (playing) {
      setPlaying(false)
      return
    }
    if (!canPlay) return
    seek(at >= duration ? 0 : at)
    setPlaying(true)
  }
  useEffect(() => {
    if (!engaged || blocked) {
      setPlaying(false)
      setAt(0)
      setPending(null)
    }
  }, [engaged, blocked])
  useEffect(() => {
    if (!playing || !canPlay) {
      setPlaying(false)
      return
    }
    const id = window.setInterval(() => {
      const t = Math.min(duration, performance.now() - stamp.current)
      setAt(t)
      if (t >= duration) {
        setPlaying(false)
        select(project.steps.length - 1)
      }
    }, 50)
    return () => clearInterval(id)
  }, [playing, canPlay, duration])
  useEffect(() => {
    if (playing || pair.studio) select(index)
  }, [index, playing, !!pair.studio])
  function load(p: PairProject, discard = false) {
    if (locked) return
    if (dirty && !discard) {
      setPending(p)
      return
    }
    setPending(null)
    stop()
    setDraft(structuredClone(p))
    setDirty(false)
    go(1)
  }
  function edit(p: PairProject, i = selected) {
    if (locked) return
    const k = clamp(i, 0, p.steps.length - 1)
    if (
      p.steps !== project.steps &&
      (!timeline ||
        k !== selected ||
        p.steps[k]?.secs !== project.steps[k]?.secs ||
        p.steps.length !== project.steps.length)
    ) {
      setAt(p.steps.slice(0, k).reduce((t, s) => t + s.secs * 1000, 0))
      select(k)
    }
    setDraft(p)
    setDirty(true)
  }
  function update(v: Partial<PairStep>) {
    edit({ ...project, steps: project.steps.map((s, i) => (i === selected ? { ...s, ...v } : s)) })
  }
  function save(copy = false) {
    if (locked || !timeline || issues.length) return
    const next = copy
      ? { ...project, id: uid(), title: project.title.slice(0, 64) + ' copy' }
      : { ...project, id: draft ? project.id : uid() }
    const items = [next, ...saved.filter((p) => p.id !== next.id)]
    if (JSON.stringify({ ...data, pairedProjects: items }).length >= 50000000)
      return note('Library full. Export a project before removing it.')
    patch({ pairedProjects: items })
    setDirty(false)
    setDraft(next)
    note('Saved to paired projects.')
  }
  function remove(id: string) {
    if (locked) return
    patch({ pairedProjects: saved.filter((s) => s.id !== id) })
    if (project.id === id) setDirty(true)
  }
  async function importFile(file: File) {
    try {
      if (file.size > 400000) throw Error('Choose a smaller paired project.')
      const p = readPairProject(await file.text())
      load(p)
    } catch (e) {
      note((e as Error).message)
    }
  }
  return {
    project,
    result,
    request,
    prompt,
    generate,
    error,
    preview,
    timeline,
    issue,
    issues,
    selected,
    index,
    at,
    playing,
    locked,
    canSeek,
    startLive,
    seek,
    jump,
    stop,
    toggle,
    canPlay,
    edit,
    load,
    dirty,
    pending,
    cancel: () => setPending(null),
    saved,
    starters,
    update,
    save,
    remove,
    importFile,
  }
}
