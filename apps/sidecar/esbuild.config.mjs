import * as esbuild from 'esbuild'
import { readFile, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { loadTsModule } from './scripts/load-ts.mjs'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)

export async function buildSidecar(options = {}) {
  const env = options.env ?? process.env
  const outdir = options.outdir ?? path.join(__dirname, 'dist')
  const logLevel = options.logLevel ?? 'info'

  const targetsMod = await loadTsModule(path.join(__dirname, 'src/targets.ts'))
  const versionMod = await loadTsModule(path.join(__dirname, 'src/version.ts'))
  const manifestMod = await loadTsModule(path.join(__dirname, 'src/manifest.ts'))

  const target = targetsMod.resolveSidecarTarget(env)
  const config = targetsMod.getSidecarTargetConfig(target)
  const versionInfo = versionMod.resolveSidecarVersion(target, env)
  const manifest = manifestMod.buildManifest(config, versionInfo)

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
    minifySyntax: true,
    sourcemap: false,
    logLevel,
    define: {
      __SIDECAR_TARGET__: JSON.stringify(config.target),
      __SUNO_APP_ORIGIN__: JSON.stringify(config.sunoOrigin),
      __SUNO_PATH_PREFIX__: JSON.stringify(config.sunoPathPrefix),
      __ARROW_API_ORIGIN__: JSON.stringify(config.apiOrigin),
      __ARROW_SIGN_IN_URL__: JSON.stringify(config.signInUrl),
    },
  })

  await writeFile(
    path.join(outdir, 'manifest.json'),
    `${JSON.stringify(manifest, null, 2)}\n`,
    'utf8',
  )

  for (const name of ['content.js', 'main.js', 'worker.js']) {
    const emitted = await readFile(path.join(outdir, name), 'utf8')
    if (/(?:^|\n)\s*(?:import|export)\b/.test(emitted)) {
      throw new Error(
        `${name} must be a classic IIFE with no top-level import/export (Chrome Load unpacked treats content scripts as classic)`,
      )
    }
  }

  return { target, config, versionInfo, manifest, outdir }
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  await buildSidecar()
}
