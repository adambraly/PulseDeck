import { useRef, useState } from 'react'
import { check, type Model } from './engine.ts'
import { compatible, profiles } from './profiles.ts'
import { candidates, matches, stem, fitToVideo, readPlan, type Clip, type Link } from './sync.ts'

type ScriptFile = { name: string; text: string }
export function usePlaylist(model: Model, notify: (text: string) => void) {
  const [clips, change] = useState<Clip[]>([])
  const [index, choose] = useState(0)
  const [loading, load] = useState(false)
  const [offsets, setOffsets] = useState({ ultra: 0, glide: 0, pump: 0 })
  const offset = offsets[model]
  const adjust = (value: number) => setOffsets((old) => ({ ...old, [model]: value }))
  const media = useRef<HTMLVideoElement>(null)
  const scripts = useRef(new Map<string, Link>())
  const positions = useRef(new Map<string, number>())
  const item = clips[index]
  const pos = useRef(0)
  const [at, setAt] = useState(0)
  function setTime(ms: number) {
    pos.current = ms
    setAt(ms)
  }
  function patch(url: string, edit: Partial<Clip>) {
    change((old) => old.map((c) => (c.url === url ? { ...c, ...edit } : c)))
  }
  function metadata(url: string, seconds: number, error = false) {
    const ok = Number.isFinite(seconds) && seconds > 0
    patch(url, {
      ms: ok ? Math.round(seconds * 1000) : 0,
      videoError: error
        ? 'Cannot play this video. Try a supported MP4 or WebM.'
        : ok
          ? undefined
          : 'This media has no finite duration. Sync requires a seekable file.',
    })
    const video = media.current
    if (ok && video?.src === url && pos.current > 0 && video.paused)
      video.currentTime = pos.current / 1000
  }
  function position(next: Clip | undefined) {
    if (item) positions.current.set(item.url, pos.current)
    setTime(next ? (positions.current.get(next.url) ?? 0) : 0)
  }
  function select(i: number) {
    if (i === index) return
    position(clips[i])
    choose(i)
  }
  function remove(i: number) {
    const left = clips.filter((_, j) => i !== j)
    const next = index > i ? index - 1 : Math.min(index, Math.max(0, left.length - 1))
    if (i === index) position(left[next])
    const url = clips[i].url
    URL.revokeObjectURL(url)
    positions.current.delete(url)
    change(left)
    choose(next)
  }
  function reset() {
    setTime(0)
    if (media.current && media.current.readyState) media.current.currentTime = 0
  }
  function pair(link?: Link, problem?: string) {
    reset()
    if (item) patch(item.url, { link, problem })
  }
  function linkFile(f: ScriptFile, kind: Link['kind']): Link {
    const plan = readPlan(f.name, f.text)
    check(compatible(plan, model), profiles[model].formats + '. Check the selected device.')
    return { original: plan, plan, kind, name: f.name }
  }
  async function read(f: File) {
    check(f.size <= 16000000, 'Maximum script size is 16 MB.')
    return { name: f.name, text: await f.text() }
  }
  async function importScript(f: File) {
    load(true)
    try {
      const link = linkFile(
        await read(f),
        item && matches(item.name, f.name) ? 'Matched' : 'Manual',
      )
      scripts.current.set(stem(f.name), link)
      if (item) pair(link)
      else notify('Script ready. Add the video with the same file name.')
    } catch (e) {
      scripts.current.delete(stem(f.name))
      const text = 'Script import failed. ' + (e as Error).message
      if (item) pair(undefined, text)
      else notify(text)
    } finally {
      load(false)
    }
  }
  async function add(files: File[]) {
    if (!files.length) return
    load(true)
    const added: Clip[] = []
    try {
      const isScript = (f: File) => /\.(funscript|csv|json)$/i.test(f.name)
      const selected = files.filter(isScript)
      const videos = files.filter((f) => !isScript(f))
      if (!videos.length && selected.length === 1) return await importScript(selected[0])
      if (!videos.length) return notify('Select videos together with their matching scripts.')
      for (const file of videos) {
        const clip: Clip = { name: file.name, url: URL.createObjectURL(file), ms: 0 }
        added.push(clip)
        try {
          const group = candidates(file.name, selected, (f) => f.name)
          check(group.length <= 1, 'Multiple scripts match. Import one manually.')
          const source = group.length ? await read(group[0]) : await window.pulse.companion(file)
          if (source && 'problem' in source) throw Error(source.problem)
          const saved = candidates(file.name, [...scripts.current.values()], (v) => v.name)
          const fallback = saved.length === 1 ? saved[0] : undefined
          if (!source && saved.length > 1)
            throw Error('Multiple matching scripts. Choose one manually.')
          if (source) clip.link = linkFile(source, 'Matched')
          else if (fallback && compatible(fallback.plan, model))
            clip.link = { ...fallback, kind: 'Matched' }
        } catch (e) {
          clip.problem = (e as Error).message
        }
      }
      change((old) => [...old, ...added])
      position(added[0])
      choose(clips.length)
      if (selected.some((s) => !videos.some((v) => matches(v.name, s.name))))
        notify('Some scripts did not match. Select a video and import its script manually.')
    } finally {
      load(false)
    }
  }
  function fit() {
    const link = item?.link
    if (!link) return
    try {
      const undo = link.kind === 'Fitted'
      const plan = undo ? link.original : fitToVideo(link.original, item.ms)
      pair({
        ...link,
        plan,
        kind: undo ? (matches(item.name, link.name) ? 'Matched' : 'Manual') : 'Fitted',
      })
    } catch (e) {
      notify((e as Error).message)
    }
  }
  return {
    item,
    clips,
    index,
    at,
    loading,
    media,
    offset,
    adjust,
    metadata,
    setTime,
    reset,
    select,
    remove,
    pair,
    add,
    importScript,
    fit,
  }
}
export type Playlist = ReturnType<typeof usePlaylist>
