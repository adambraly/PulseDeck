import { test } from 'node:test'
import { createHash } from 'node:crypto'
import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'

const read = (file) => readFileSync(new URL('../' + file, import.meta.url), 'utf8')

test('README leads with the app name and the manifest and lockfile agree', () => {
  const { version } = JSON.parse(read('package.json'))
  const lock = JSON.parse(read('package-lock.json'))
  assert.equal(lock.version, version)
  assert.equal(lock.packages[''].version, version)
  const readme = read('README.md')
  assert.match(readme, /^# PulseDeck\r?\n\r?\n\*\*PulseDeck\*\* is /)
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

test('Project and helper publish the unmodified PolyForm terms and identify third-party materials', () => {
  const spdx = 'PolyForm-Noncommercial-1.0.0'
  assert.equal(JSON.parse(read('package.json')).license, spdx)
  assert.equal(JSON.parse(read('package-lock.json')).packages[''].license, spdx)
  // SHA-256 of https://polyformproject.org/licenses/noncommercial/1.0.0.txt
  assert.equal(
    createHash('sha256').update(read('LICENSE')).digest('hex'),
    'ffcca38841adb694b6f380647e15f17c446a4d1656fed51a1e2041d064c94cc8',
  )
  const notices = read('THIRD_PARTY_NOTICES.md')
  const readme = read('README.md')
  for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    assert.ok(readme.includes('](' + file + ')'))
    assert.ok(read('tools/NetworkCheck/README.md').includes('](../../' + file + ')'))
  }
  for (const file of ['src/ultra.webp', 'src/glide.webp', 'src/pump.webp']) {
    assert.ok(notices.includes(file))
  }
  const artwork = [...readme.matchAll(/\((https:\/\/[^()]+\.webp)\)/g)]
  assert.equal(artwork.length, 3)
  for (const [, url] of artwork) assert.ok(notices.includes(url))
})
