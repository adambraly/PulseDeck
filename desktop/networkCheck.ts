import { spawn } from 'node:child_process'
import { lstat, mkdir, open, rmdir, unlink } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import type { PairState } from '../src/paired.ts'

const pairedFile = /^paired-\d{17}-[0-9a-f-]{36}\.jsonl$/
type Status = PairState['networkCheck']
type Launch = (
  executable: string,
  profile: string,
  file: string,
  ready: () => void,
  done: (saved: boolean) => void,
) => () => void

// The child has no device connection. Closing stdin ends the capture, even on a parent crash.
const launch: Launch = (executable, profile, file, ready, done) => {
  const env: NodeJS.ProcessEnv = { PULSEDECK_NETWORK_PROFILE: resolve(profile) }
  for (const name of [
    'SystemRoot',
    'WINDIR',
    'TEMP',
    'TMP',
    'USERPROFILE',
    'LOCALAPPDATA',
    'ProgramFiles',
    'DOTNET_ROOT',
    'DOTNET_ROOT_X64',
  ]) {
    if (process.env[name]) env[name] = process.env[name]
  }
  const child = spawn(executable, ['--paired', file], {
    windowsHide: true,
    shell: false,
    stdio: ['pipe', 'pipe', 'ignore'],
    env,
  })
  let ending = false
  let acknowledged = false
  const error = () => done(false)
  child.once('error', error)
  child.stdin.on('error', error)
  child.stdout.on('error', error)
  child.stdout.once('data', () => {
    acknowledged = true
    if (!ending) ready()
  })
  child.once('close', (code) => done(ending && acknowledged && code === 0))
  return () => {
    ending = true
    child.stdin.end()
  }
}

export class PairedNetwork {
  private readonly profile: string
  private readonly executable: string
  private readonly marker: string
  private readonly spawnCheck: Launch
  private current = 0
  private status: Status = 'off'
  enabled = false
  notify?: () => void
  constructor(profile: string, executable: string, start: Launch = launch) {
    this.profile = profile
    this.marker = join(profile, 'paired-network.enabled')
    this.executable = executable
    this.spawnCheck = start
  }
  get state() {
    return this.status
  }
  async load() {
    this.enabled = await lstat(this.marker).then(
      (f) => f.isFile(),
      () => false,
    )
    this.status = this.enabled ? 'ready' : 'off'
  }
  async configure(enabled: boolean) {
    if (enabled === this.enabled) return
    if (enabled) {
      if (!(await lstat(this.executable)).isFile()) throw Error('Network Check is missing.')
      await this.directory()
      await (await open(this.marker, 'wx', 0o600)).close()
    } else await unlink(this.marker)
    this.current++
    this.enabled = enabled
    this.status = enabled ? 'ready' : 'off'
  }
  async directory() {
    const parent = join(this.profile, 'NetworkChecks')
    const folder = join(parent, 'Paired')
    for (const path of [parent, folder]) {
      await mkdir(path, { recursive: true, mode: 0o700 })
      const info = await lstat(path)
      if (!info.isDirectory() || info.isSymbolicLink()) throw Error('Invalid reports folder.')
    }
    return folder
  }
  // Called only after a matching timing log rotates. Leave standalone checks and other files alone.
  async rotate(file: string) {
    if (!pairedFile.test(file)) return
    let path = this.profile
    for (const part of ['NetworkChecks', 'Paired', file.slice(0, -6)]) {
      path = join(path, part)
      const info = await lstat(path).catch(() => undefined)
      if (!info?.isDirectory() || info.isSymbolicLink()) return
    }
    for (const name of ['summary.txt', 'network.csv', 'device-requests.csv']) {
      const target = join(path, name)
      if (
        await lstat(target).then(
          (f) => f.isFile(),
          () => false,
        )
      )
        await unlink(target)
    }
    await rmdir(path).catch(() => {}) // A user may have added other files.
  }
  start(file: string) {
    if (!this.enabled || !pairedFile.test(file)) return
    const id = ++this.current
    let done = false
    const update = (status: Status) => {
      if (this.current !== id || done) return
      this.status = status
      this.notify?.()
    }
    const finish = (saved: boolean) => {
      update(saved ? 'saved' : 'error')
      done = true
    }
    update('starting')
    try {
      const stop = this.spawnCheck(
        this.executable,
        this.profile,
        file,
        () => update('recording'),
        finish,
      )
      return () => {
        update('saving')
        try {
          stop()
        } catch {
          finish(false)
        }
      }
    } catch {
      finish(false)
      return
    }
  }
}
