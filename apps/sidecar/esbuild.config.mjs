import * as esbuild from 'esbuild'
import { rm, readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outdir = path.join(__dirname, 'dist')

await rm(outdir, { recursive: true, force: true })

await esbuild.build({
  entryPoints: [
    path.join(__dirname, 'src/content.ts'),
    path.join(__dirname, 'src/main.ts'),
    path.join(__dirname, 'src/worker.ts'),
  ],
  outdir,
  entryNames: '[name]',
  bundle: true,
  platform: 'browser',
  target: ['chrome120'],
  format: 'iife',
  sourcemap: false,
  logLevel: 'info',
})

for (const name of ['content.js', 'main.js', 'worker.js']) {
  const emitted = await readFile(path.join(outdir, name), 'utf8')
  if (/(?:^|\n)\s*(?:import|export)\b/.test(emitted)) {
    throw new Error(
      `${name} must be a classic IIFE with no top-level import/export (Chrome Load unpacked treats content scripts as classic)`,
    )
  }
}
