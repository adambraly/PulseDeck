import { compatible } from './profiles.ts'
import {
  check,
  clock,
  duration,
  importMotion,
  uid,
  validate,
  compile,
  coverTimeline,
  checkLimits,
  type Limits,
  type Model,
  type Plan,
} from './engine.ts'
export type Link = {
  name: string
  original: Plan
  plan: Plan
  kind: 'Matched' | 'Manual' | 'Fitted'
}
export type Clip = {
  name: string
  url: string
  ms: number
  link?: Link
  problem?: string
  videoError?: string
}
export const stem = (name: string) =>
  name
    .replace(/(?:\.pulse\.json|\.[^.]+)$/i, '')
    .normalize('NFC')
    .toLowerCase()
// Strip technical and release suffixes only. Never match on a title prefix.
export function titleKey(name: string) {
  let value = stem(name).trim()
  const technical =
    /^(?:(?:[248]k|[0-9]{3,4}p)(?:[ ._-]?(?:24|25|30|50|60|90|120)(?:fps)?)?|(?:24|25|30|50|60|90|120)fps|u?hd|fhd|hdr10?|sdr|[hx]\.?26[45]|hevc|av1|web[ ._-]?(?:dl|rip))$/i
  // A distributor credit following a resolution tag isn't part of the title.
  const credit = value.match(/\[([^\[\]]+)\]\s*-\s*\[[^\[\]]+\]$/)
  if (credit && technical.test(credit[1])) value = value.slice(0, credit.index).trim()
  for (;;) {
    const suffix = value.match(/\s*(?:[-_.]\s*)?[\[(]([^\[\]()]+)[\])]$/)
    if (suffix && technical.test(suffix[1].trim())) {
      value = value.slice(0, suffix.index).trim()
      continue
    }
    const tag = value.match(/[ ._-]+([^ ._-]+)$/)
    if (tag && technical.test(tag[1])) {
      value = value.slice(0, tag.index).trim()
      continue
    }
    break
  }
  return value.replace(/[ ._]+/g, ' ').trim()
}
export const matches = (video: string, script: string) =>
  stem(video) === stem(script) || (!!titleKey(video) && titleKey(video) === titleKey(script))
export function candidates<T>(video: string, items: T[], name: (value: T) => string) {
  const exact = items.filter((item) => stem(name(item)) === stem(video))
  return exact.length ? exact : items.filter((item) => matches(video, name(item)))
}
export const tolerance = (video: number) => Math.min(5000, Math.floor(video * 0.02))
export const asSeconds = (ms: number) => Number((ms / 1000).toFixed(3)) + 's'
export function checkLength(script: number, video: number) {
  check(Number.isSafeInteger(video) && video > 0, 'Waiting for a finite video duration.')
  check(Number.isSafeInteger(script) && script > 0, 'No timed script selected.')
  const diff = Math.abs(script - video)
  check(
    diff <= tolerance(video),
    'Length mismatch. The script is ' +
      asSeconds(diff) +
      (script < video ? ' shorter' : ' longer') +
      ' than the video. Limit ' +
      asSeconds(tolerance(video)) +
      '.',
  )
  check(video <= 16777214, 'Video exceeds the supported sync timeline.')
  return video
}
export function blockReason(clip: Clip | undefined, pump: boolean) {
  if (!clip) return 'Choose a local video.'
  if (clip.videoError) return clip.videoError
  if (!clip.ms) return 'Reading video duration…'
  if (clip.problem) return clip.problem
  if (!clip.link) return 'No script paired. Import the script for this video.'
  if (!!clip.link.plan.pump !== pump) return 'This script is for a different device type.'
  try {
    checkLength(duration(clip.link.plan), clip.ms)
    return ''
  } catch (e) {
    return (e as Error).message
  }
}
export function readPlan(name: string, raw: string): Plan {
  check(raw.length <= 16000000, 'Maximum script size is 16 MB.')
  if (!name.toLowerCase().endsWith('.pulse.json')) return importMotion(raw, name)
  const obj = JSON.parse(raw)
  const plan: Plan = {
    id: uid(),
    title: obj.title,
    theme: Number.isInteger(obj.theme) && obj.theme >= 0 && obj.theme < 6 ? obj.theme : 0,
    pump: !!obj.pump,
    forModel: obj.forModel,
    ...(obj.glideRules !== undefined ? { glideRules: obj.glideRules } : {}),
    ...(obj.ultraRules !== undefined ? { ultraRules: obj.ultraRules } : {}),
    phases: obj.phases,
    points: obj.points,
    declaredMs: obj.declaredMs,
  }
  validate(plan)
  return plan
}
// A funscript's last action can precede the credits. A duration difference
// alone tells us nothing about a change of playback speed.
export function fitEligible(plan: Plan, target: number) {
  const gap = Math.abs(duration(plan) - target)
  return (
    !!plan.points &&
    !plan.pump &&
    Number.isSafeInteger(target) &&
    target > 0 &&
    target <= 16777214 &&
    gap > tolerance(target) &&
    gap <= target * 0.1
  )
}
export function fitToVideo(plan: Plan, target: number): Plan {
  validate(plan)
  if (!plan.points || !fitEligible(plan, target))
    throw Error(
      'Only motion tracks outside the normal tolerance and within 10% of the video can be fitted.',
    )
  // Preserve the original points, including the last action and all short intervals.
  // For an outro, declaredMs lets compilePlayback add a single hold at the video end.
  const result = {
    ...plan,
    id: uid(),
    points: plan.points.at(-1)!.at > target ? coverTimeline(plan.points, target) : plan.points,
    declaredMs: target,
    phases: [{ ...plan.phases[0], secs: target / 1000 }],
  }
  validate(result)
  checkLength(duration(result), target)
  return result
}
export function showTime(ms: number) {
  return clock(ms) + (ms % 1000 ? '.' + String(Math.floor(ms % 1000)).padStart(3, '0') : '')
}
export function seekVideo(video: HTMLVideoElement, ms: number) {
  check(Number.isFinite(video.duration) && !video.error, 'Video unavailable.')
  if (Math.abs(video.currentTime - ms / 1000) < 0.001 && !video.seeking && video.readyState >= 2)
    return Promise.resolve()
  return new Promise<void>((resolve, reject) => {
    function finish() {
      video.removeEventListener('seeked', finish)
      video.removeEventListener('error', finish)
      video.removeEventListener('loadeddata', loaded)
      clearTimeout(timer)
      if (
        video.seeking ||
        video.error ||
        video.readyState < 2 ||
        Math.abs(video.currentTime - ms / 1000) > 0.15
      )
        reject(Error('Could not seek the video. Playback stopped.'))
      else resolve()
    }
    function loaded() {
      if (!video.seeking) finish()
    }
    const timer = setTimeout(finish, 1800)
    video.addEventListener('seeked', finish)
    video.addEventListener('loadeddata', loaded)
    video.addEventListener('error', finish)
    video.currentTime = ms / 1000
  })
}
export function compilePlayback(
  plan: Plan,
  limits: Limits,
  model: Model,
  videoMs?: number,
  original = false,
) {
  if (videoMs === undefined || plan.pump) {
    if (videoMs !== undefined) checkLength(duration(plan), videoMs)
    return compile(plan, limits, model)
  }
  validate(plan)
  checkLimits(limits)
  check(
    compatible(plan, model),
    'Choose a project for this device. Valve timing requires VacuGlide 2 and travel requires AI Ultra.',
  )
  const end = checkLength(duration(plan), videoMs)
  // The vendor converts uploaded motion files to device-specific commands.
  // For original playback only extend a quiet tail or trim excess past the video.
  if (original && plan.points) {
    check(
      limits.speed === 100 && limits.low === 0 && limits.high === 100,
      'Original playback requires full media range.',
    )
    return { actions: coverTimeline(plan.points, end) }
  }
  const data = compile(plan, limits, model, end)
  if (data.actions && !plan.points) return { actions: coverTimeline(data.actions, end) }
  return data
}
