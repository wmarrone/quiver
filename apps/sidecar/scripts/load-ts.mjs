import { Buffer } from 'node:buffer'
import * as esbuild from 'esbuild'

const moduleCache = new Map()

/**
 * Compile and import a local TypeScript module into Node without duplicating source
 * logic in plain JS. Works identically on Node 22 and Node 24.
 */
export async function loadTsModule(tsFilePath) {
  const cached = moduleCache.get(tsFilePath)
  if (cached) return cached

  const result = await esbuild.build({
    entryPoints: [tsFilePath],
    bundle: true,
    write: false,
    format: 'esm',
    platform: 'node',
    target: ['node22'],
    logLevel: 'silent',
  })

  const output = result.outputFiles?.[0]
  if (!output) {
    throw new Error(`Failed to compile TypeScript module: ${tsFilePath}`)
  }
  const encoded = Buffer.from(output.text, 'utf8').toString('base64')
  const loaded = await import(`data:text/javascript;base64,${encoded}`)
  moduleCache.set(tsFilePath, loaded)
  return loaded
}
