const fs = require('node:fs'),
  path = require('node:path')
const { execFileSync } = require('node:child_process')
const directory = 'release/PulseDeck'
fs.mkdirSync(directory, { recursive: true })
// Build the companion separately so a missing runtime can never block playback.
execFileSync('dotnet', ['publish', 'tools/NetworkCheck', '-c', 'Release', '-o', directory], {
  stdio: 'inherit',
  windowsHide: true,
})
const src = path.dirname(require('electron'))
fs.cpSync(src, directory, { recursive: true, force: true })
// Electron ships its own MIT license under the same name as the project license.
fs.copyFileSync(path.join(src, 'LICENSE'), path.join(directory, 'LICENSE-electron.txt'))
for (const file of ['LICENSE', 'THIRD_PARTY_NOTICES.md'])
  fs.copyFileSync(file, path.join(directory, file))
fs.renameSync(directory + '/electron.exe', directory + '/PulseDeck.exe')
fs.rmSync(directory + '/resources/default_app.asar', { force: true })
const app = directory + '/resources/app'
fs.mkdirSync(app, { recursive: true })
fs.cpSync('dist', app + '/dist', { recursive: true })
const { name, productName, version, main, license } = require('../package.json')
fs.writeFileSync(app + '/package.json', JSON.stringify({ name, productName, version, main, license }))
fs.copyFileSync('README.md', directory + '/Read me.txt')
for (const pkg of [
  'react',
  'react-dom',
  'scheduler',
  'lucide-react',
  '@fontsource-variable/inter',
  '@fontsource-variable/manrope',
]) {
  const folder = 'node_modules/' + pkg
  const lic = fs.readdirSync(folder).find((x) => x.startsWith('LICENSE'))
  if (!lic) throw new Error('Missing license for ' + pkg)
  fs.copyFileSync(folder + '/' + lic, directory + '/LICENSE-' + pkg.split('/').pop() + '.txt')
}
async function brand() {
  const { NtExecutable, NtExecutableResource, Resource, Data } = await import('resedit')
  const file = path.join(directory, 'PulseDeck.exe')
  const exe = NtExecutable.from(fs.readFileSync(file), { ignoreCert: true })
  const resources = NtExecutableResource.from(exe)
  const logo = Data.RawIconItem.from(fs.readFileSync('dist/icon.png'), 256, 256, 32)
  for (const group of Resource.IconGroupEntry.fromEntries(resources.entries)) {
    Resource.IconGroupEntry.replaceIconsForResource(resources.entries, group.id, group.lang, [logo])
  }
  const vi = Resource.VersionInfo.fromEntries(resources.entries)[0]
  vi.setFileVersion(version, 1033)
  vi.setProductVersion(version, 1033)
  vi.setStringValues(
    { lang: 1033, codepage: 1200 },
    {
      CompanyName: 'PulseDeck',
      ProductName: productName,
      FileDescription: 'PulseDeck session studio',
      OriginalFilename: productName + '.exe',
      InternalName: productName,
    },
  )
  vi.outputToResourceEntries(resources.entries)
  resources.outputResource(exe)
  fs.writeFileSync(file, Buffer.from(exe.generate()))
  console.log('Built ' + path.resolve(directory))
}
brand().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
