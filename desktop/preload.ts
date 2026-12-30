import { contextBridge, ipcRenderer, webUtils } from 'electron'
const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)
contextBridge.exposeInMainWorld('pulse', {
  drafts: call('drafts'),
  load: call('load'),
  valveBalance: call('valve-balance'),
  watchBalance: (fn: (s: unknown) => void) =>
    ipcRenderer.on('balance-notice', (_, state) => fn(state)),
  pilotPulse: call('pilot-pulse'),
  pilotValves: call('pilot-valves'),
  save: call('save'),
  pairLogSetting: call('pair-log-setting'),
  openTimingFolder: call('pair-log-open'),
  pairNetworkSetting: call('pair-network-setting'),
  openNetworkFolder: call('pair-network-open'),
  pairLink: call('pair-link'),
  pairUnlink: call('pair-unlink'),
  pairStudio: call('pair-studio'),
  pairMedia: call('pair-media'),
  pairMediaGlide: call('pair-media-glide'),
  pairMediaSeek: call('pair-media-seek'),
  pairPause: call('pair-pause'),
  pairStart: call('pair-start'),
  pairEdit: call('pair-edit'),
  pairStroke: call('pair-stroke'),
  pairListen: (fn: (state: unknown) => void) =>
    ipcRenderer.on('pair-notice', (_, state) => fn(state)),
  link: call('link'),
  unlink: call('unlink'),
  forget: call('forget'),
  start: call('start'),
  seek: call('seek'),
  drive: call('drive'),
  automation: call('automation'),
  stroke: call('stroke'),
  strokeHeld: () => ipcRenderer.send('stroke-held'),
  companion: (file: File) => ipcRenderer.invoke('companion', webUtils.getPathForFile(file)),
  fullscreen: call('fullscreen'),
  mediaShortcuts: (enabled: boolean) => ipcRenderer.send('media-shortcuts', enabled),
  stop: call('stop'),
  heartbeat: () => ipcRenderer.send('heartbeat'),
  listen: (fn: (...args: unknown[]) => void) => {
    ipcRenderer.on('notice', (_, ...args) => fn(...args))
  },
})
