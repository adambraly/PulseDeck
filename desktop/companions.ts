import { lstat, readFile, readdir } from 'node:fs/promises'
import { extname, isAbsolute, basename, dirname, join } from 'node:path'
import { candidates } from '../src/sync.ts'
// Resolve a unique local script. Only read the selected candidate.
export async function companion(file: string) {
  if (
    !file ||
    !isAbsolute(file) ||
    !/^([A-Z]):[\\/]/i.test(file) ||
    !/^\.(mp4|m4v|webm|mov|ogv|mkv|avi|mpeg|mpg)$/i.test(extname(file))
  )
    return null
  if (!(await lstat(file).catch(() => null))?.isFile()) return null
  const folder = dirname(file)
  const names = await readdir(folder, { withFileTypes: true }).catch(() => [])
  const hits = candidates(
    basename(file),
    names.filter((f) => f.isFile() && /\.(funscript|csv|pulse\.json)$/i.test(f.name)),
    (f) => f.name,
  )
  if (!hits.length) return null
  if (hits.length > 1) return { problem: 'Multiple matching scripts found. Import one manually.' }
  const path = join(folder, hits[0].name)
  const st = await lstat(path).catch(() => null)
  if (!st?.isFile() || st.isSymbolicLink()) return null
  if (st.size > 16000000) return { problem: 'The matching script exceeds 16 MB.' }
  try {
    return { name: basename(path), text: await readFile(path, 'utf8') }
  } catch {
    return { problem: 'Unable to read the matching script. Import it manually.' }
  }
}
