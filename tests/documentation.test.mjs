import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('README, manifest and lockfile describe the same build', () => {
  const { version } = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  const readme = read('README.md')
  assert.deepEqual(
    [...readme.matchAll(/PulseDeck (\d+\.\d+\.\d+)/g)].map((match) => match[1]),
    [version],
  )
  const sections = new Set(
    [...readme.matchAll(/^#+ (.*)$/gm)].map((match) =>
      match[1]
        .toLowerCase()
        .replace(/[^\w\s-]/g, '')
        .replaceAll(' ', '-'),
    ),
  )
  for (const [, href] of readme.matchAll(/\]\(([^)]+)\)/g)) {
    if (href.startsWith('#'))
      assert.ok(sections.has(href.slice(1)), 'Missing README section ' + href)
    else if (!href.startsWith('https://'))
      assert.ok(
        existsSync(new URL('../' + href.split('#')[0], import.meta.url)),
        'Missing file ' + href,
      )
  }
})
