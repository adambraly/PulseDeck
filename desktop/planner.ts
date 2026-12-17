// Standalone MCP server. No network, device credential, or execution interface.
import { createInterface } from 'node:readline'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { check, duration, generate, shapes, uid, validate, type Plan } from '../src/engine.ts'
const draftTool = {
  name: 'draft_session',
  description:
    'Create a local, editable PulseDeck draft for an Ultra or VacuGlide 2. Never connects to a device or starts playback. Defaults to 12 minutes. Supply phases for exact timing or use the generator options.',
  inputSchema: {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', maxLength: 70, minLength: 1 },
      minutes: { type: 'integer', minimum: 1, maximum: 120 },
      count: { type: 'integer', minimum: 2, maximum: 12 },
      ceiling: { type: 'integer', minimum: 5, maximum: 100 },
      style: { type: 'string', enum: ['Smooth', 'Mixed', 'Intervals'] },
      breaks: { type: 'boolean' },
      phases: {
        type: 'array',
        minItems: 1,
        maxItems: 100,
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['name', 'secs', 'level', 'shape'],
          properties: {
            name: { type: 'string', minLength: 1, maxLength: 48 },
            secs: { type: 'integer', minimum: 1, maximum: 3600 },
            level: {
              type: 'integer',
              minimum: 0,
              maximum: 100,
              description: 'Percentage of the local playback limit',
            },
            shape: { type: 'string', enum: shapes },
          },
        },
      },
    },
  },
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
}
function save(input: any) {
  check(input && typeof input === 'object' && !Array.isArray(input), 'Expected an options object.')
  check(
    Object.keys(input).every((k) => Object.hasOwn(draftTool.inputSchema.properties, k)),
    'Unknown option.',
  )
  check(
    input.breaks === undefined || typeof input.breaks === 'boolean',
    'Expected a boolean for breaks.',
  )
  check(
    input.style === undefined || ['Smooth', 'Mixed', 'Intervals'].includes(input.style),
    'Unknown style.',
  )
  const plan: Plan = generate(
    input.minutes ?? 12,
    input.count ?? 6,
    input.ceiling ?? 65,
    input.style ?? 'Mixed',
    input.breaks ?? true,
  )
  if (input.title !== undefined) plan.title = input.title
  if (input.phases !== undefined) {
    check(Array.isArray(input.phases) && input.phases.length <= 100, 'Expected 1–100 phases.')
    plan.phases = input.phases.map(({ name, secs, level, shape }: any) => ({
      name,
      secs,
      level: shape === 'Break' ? 0 : level,
      shape,
    }))
  }
  validate(plan)
  check(duration(plan) <= 7200000, 'Maximum draft duration is 120 minutes.')
  const base = process.env.APPDATA
  if (!base) throw Error('Windows application data directory unavailable.')
  const folder = join(base, 'PulseDeck', 'Drafts')
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, uid() + '.pulse.json'), JSON.stringify(plan), { flag: 'wx' })
  return 'Draft saved. In PulseDeck choose Generator, MCP drafts, then refresh. Review the plan in Session studio before playing.'
}
const send = (id: unknown, result?: unknown, error?: unknown) =>
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result, error }) + '\n')
const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
let ready = false
createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
  let message
  try {
    message = JSON.parse(line)
  } catch {
    send(null, undefined, { code: -32700, message: 'Parse error' })
    return
  }
  if (!message || message.jsonrpc !== '2.0' || typeof message.method !== 'string') {
    send(null, undefined, { code: -32600, message: 'Invalid request' })
    return
  }
  const { method, id, params } = message
  if (id === undefined) {
    if (method === 'notifications/initialized') ready = true
    return
  }
  if (method === 'initialize') {
    ready = false
    const v = params?.protocolVersion
    send(id, {
      protocolVersion: versions.includes(v) ? v : versions[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'pulsedeck-planner', version: '1.0.0' },
    })
  } else if (method === 'ping') send(id, {})
  else if (!ready) send(id, undefined, { code: -32600, message: 'Initialize first.' })
  else if (method === 'tools/list') send(id, { tools: [draftTool] })
  else if (method === 'tools/call' && params?.name === draftTool.name) {
    try {
      send(id, { content: [{ type: 'text', text: save(params.arguments ?? {}) }] })
    } catch (e) {
      send(id, {
        isError: true,
        content: [
          {
            type: 'text',
            text: (e as any)?.code ? 'Could not save the local draft.' : (e as Error).message,
          },
        ],
      })
    }
  } else send(id, undefined, { code: -32601, message: 'Unknown method or tool.' })
})
