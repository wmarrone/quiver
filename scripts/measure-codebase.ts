import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runMeasure } from './measure/runMeasure.js'

async function main(): Promise<void> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  await runMeasure({ repoRoot, argv: process.argv.slice(2) })
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
  process.stderr.write(`[measure] ${message}\n`)
  process.exit(1)
})
