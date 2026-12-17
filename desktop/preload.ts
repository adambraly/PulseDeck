import { contextBridge, ipcRenderer, webUtils } from 'electron'
const call =
  (channel: string) =>
  (...args: unknown[]) =>
    ipcRenderer.invoke(channel, ...args)
contextBridge.exposeInMainWorld('pulse', {
  drafts: call('drafts'),
  load: call('load'),
  save: call('save'),
  link: call('link'),
  unlink: call('unlink'),
  forget: call('forget'),
  start: call('start'),
  seek: call('seek'),
  drive: call('drive'),
  companion: (file: File) => ipcRenderer.invoke('companion', webUtils.getPathForFile(file)),
  fullscreen: call('fullscreen'),
  stop: call('stop'),
  heartbeat: () => ipcRenderer.send('heartbeat'),
  listen: (fn: (...args: unknown[]) => void) => {
    ipcRenderer.on('notice', (_, ...args) => fn(...args))
  },
})
