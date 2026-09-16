import * as esbuild from 'esbuild'
import { rm, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outfile = path.join(__dirname, 'dist/content.js')

await rm(path.join(__dirname, 'dist'), { recursive: true, force: true })

await esbuild.build({
  entryPoints: [path.join(__dirname, 'src/content.ts')],
  outfile,
  bundle: true,
  platform: 'browser',
  target: ['chrome120'],
  format: 'iife',
  sourcemap: false,
  logLevel: 'info',
})

const emitted = await readFile(outfile, 'utf8')
if (/(?:^|\n)\s*(?:import|export)\b/.test(emitted)) {
  throw new Error(
    'dist/content.js must be a classic IIFE with no top-level import/export (Chrome Load unpacked treats this content script as classic)',
  )
}
