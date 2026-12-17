const fs = require('node:fs'),
  es = require('esbuild')
fs.mkdirSync('dist', { recursive: true })
fs.copyFileSync('src/index.html', 'dist/index.html')
const bundle = { bundle: true, logLevel: 'info', legalComments: 'eof', minify: true }
es.buildSync({
  ...bundle,
  entryPoints: ['src/app.tsx'],
  outfile: 'dist/app.js',
  platform: 'browser',
  target: 'chrome135',
  loader: { '.woff2': 'file' },
})
es.buildSync({
  ...bundle,
  entryPoints: ['desktop/main.ts', 'desktop/preload.ts', 'desktop/planner.ts'],
  outdir: 'dist',
  outExtension: { '.js': '.cjs' },
  platform: 'node',
  target: 'node24',
  external: ['electron'],
})
for (const model of ['ultra', 'glide', 'pump'])
  fs.copyFileSync('src/' + model + '.webp', 'dist/' + model + '.webp')
require('./icon.cjs')
