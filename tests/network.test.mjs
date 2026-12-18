import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdir, mkdtemp, readdir, readFile, writeFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as wait } from 'node:timers/promises'
import { PairLogs } from '../desktop/timingLog.ts'
import { PairedNetwork } from '../desktop/networkCheck.ts'

const baseline = { ultra: [], glide: [] }
async function fixture(launch) {
  await mkdir('test-output', { recursive: true })
  const folder = await mkdtemp(join('test-output', 'network-'))
  const exe = join(folder, 'simulated-helper')
  await writeFile(exe, 'fixture')
  const network = new PairedNetwork(folder, exe, launch)
  const logs = new PairLogs(folder, 'test', network)
  await logs.load()
  return { folder, exe, logs, network }
}
test('Automatic checks require opt-in, persist in this profile and stop with timing logging', async () => {
  const calls = []
  const { folder, exe, network, logs } = await fixture((...args) => {
    calls.push(args)
    return () => {}
  })
  assert.equal(logs.start('manual', 0, baseline), undefined)
  await logs.configure(true)
  logs.start('studio', 0, baseline).finish('Stopped.', [])
  await logs.flush()
  assert.equal(calls.length, 0)
  await network.configure(true)
  const restored = new PairedNetwork(folder, exe)
  await restored.load()
  assert.equal(restored.state, 'ready')
  await logs.configure(false)
  await restored.load()
  assert.equal(restored.state, 'off')
  assert.deepEqual(await readdir(await network.directory()), [])
})
test('One network capture per live log includes pause, resume and the final reply', async () => {
  const launched = [],
    finished = []
  const { network, logs } = await fixture((_exe, folder, file, ready, done) => {
    launched.push(file)
    ready()
    return () => {
      const rows = readFileSync(join(folder, 'Timing', file), 'utf8')
        .trim()
        .split('\n')
        .map(JSON.parse)
      finished.push(rows)
      done(true)
    }
  })
  await logs.configure(true)
  await network.configure(true)
  const session = logs.start('studio', 0, baseline)
  await logs.flush()
  session.pause(30)
  session.resume(50)
  await logs.flush()
  assert.equal(network.state, 'recording')
  assert.equal(launched.length, 1)
  assert.equal(finished.length, 0)
  const reply = session.request('ultra', 'state', undefined, 'first')
  session.stopping('Stopped.')
  reply('ok', 200)
  session.finish('Stopped.', [])
  await logs.flush()
  assert.equal(network.state, 'saved')
  assert.deepEqual(
    finished[0].map((row) => row.event),
    ['start', 'pause', 'resume', 'request', 'stopping', 'reply', 'end'],
  )
  logs.start('manual', 0, baseline).finish('Stopped.', [])
  await logs.flush()
  assert.equal(launched.length, 2)
  assert.notEqual(launched[0], launched[1])
  assert.equal(finished[1][0].mode, 'manual')
})
test('A helper launch failure or late completion never breaks logging or replaces the next result', async () => {
  const complete = []
  let count = 0
  const { network, logs } = await fixture((_exe, _profile, _file, ready, done) => {
    if (++count === 1) throw Error('Unavailable')
    ready()
    complete.push(done)
    return () => {}
  })
  await logs.configure(true)
  await network.configure(true)
  logs.start('manual', 0, baseline).finish('Stopped.', [])
  await logs.flush()
  assert.equal(network.state, 'error')
  assert.equal(logs.failed, false)
  logs.start('studio', 0, baseline).finish('Stopped.', [])
  await logs.flush()
  assert.equal(network.state, 'saving')
  const active = logs.start('manual', 0, baseline)
  await logs.flush()
  complete[0](false)
  assert.equal(network.state, 'recording')
  active.finish('Stopped.', [])
  await logs.flush()
  complete[1](true)
  assert.equal(network.state, 'saved')
  assert.equal((await readdir(logs.folder)).length, 3)
})
test('Report rotation preserves standalone reports and unrelated files', async () => {
  const { network, logs, folder } = await fixture((_exe, _profile, _file, ready, done) => {
    ready()
    return () => done(true)
  })
  await logs.configure(true)
  await network.configure(true)
  const root = await network.directory()
  const standalone = join(folder, 'NetworkChecks', 'check-standalone')
  await mkdir(standalone)
  await writeFile(join(standalone, 'summary.txt'), 'previous run')
  const dirs = []
  for (let i = 0; i < 7; i++) {
    logs.start('manual', 0, baseline).finish('Stopped.', [])
    await logs.flush()
    const name = (await readdir(logs.folder)).sort().at(-1)
    const dir = join(root, name.slice(0, -6))
    dirs.push(dir)
    await mkdir(dir)
    for (const file of ['network.csv', 'summary.txt', 'device-requests.csv'])
      await writeFile(join(dir, file), 'example')
    if (i === 0) await writeFile(join(dir, 'notes.txt'), 'preserve')
    await wait(4)
  }
  for (let n = 0; n < 50 && (await readdir(root)).length > 6; n++) await wait(10)
  assert.deepEqual(await readdir(dirs[0]), ['notes.txt'])
  assert.equal((await readdir(root)).length, 6)
  assert.equal(await readFile(join(standalone, 'summary.txt'), 'utf8'), 'previous run')
  assert.equal(await readFile(join(dirs[2], 'summary.txt'), 'utf8'), 'example')
})
