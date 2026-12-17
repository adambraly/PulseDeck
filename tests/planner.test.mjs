import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { resolve, join } from 'node:path'
test('MCP plans stay in the local draft folder and cannot control a device', () => {
  mkdirSync('test-output', { recursive: true })
  const dir = mkdtempSync(resolve('test-output', 'draft-test-'))
  const lines = [
    { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25' } },
    { method: 'notifications/initialized' },
    { id: 2, method: 'tools/list' },
    {
      id: 3,
      method: 'tools/call',
      params: {
        name: 'draft_session',
        arguments: { title: 'Preview', minutes: 10, style: 'Smooth' },
      },
    },
    { id: 4, method: 'tools/call', params: { name: 'draft_session', arguments: { minutes: -1 } } },
    { id: 5, method: 'tools/call', params: { name: 'start' } },
  ]
  const proc = spawnSync(process.execPath, ['--experimental-strip-types', 'desktop/planner.ts'], {
    encoding: 'utf8',
    env: { ...process.env, APPDATA: dir },
    input: lines.map((msg) => JSON.stringify({ ...msg, jsonrpc: '2.0' })).join('\n') + '\n',
  })
  assert.equal(proc.status, 0, proc.stderr)
  const results = proc.stdout
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
  assert.equal(results[1].result.tools.length, 1)
  assert.equal(results[2].result.isError, undefined)
  assert.equal(results[3].result.isError, true)
  assert.equal(results[4].error.code, -32601)
  const folder = join(dir, 'PulseDeck', 'Drafts'),
    files = readdirSync(folder)
  assert.equal(files.length, 1)
  assert.equal(JSON.parse(readFileSync(join(folder, files[0]))).title, 'Preview')
})
