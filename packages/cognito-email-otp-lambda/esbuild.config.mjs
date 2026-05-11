import * as esbuild from 'esbuild'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const outdir = path.resolve(__dirname, 'dist')

await esbuild.build({
  entryPoints: [
    path.join(__dirname, 'src/defineAuth.ts'),
    path.join(__dirname, 'src/createAuth.ts'),
    path.join(__dirname, 'src/verifyAuth.ts'),
  ],
  outdir,
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: false,
  logLevel: 'info',
})
