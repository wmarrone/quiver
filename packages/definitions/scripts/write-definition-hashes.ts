import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { computationFingerprint, flaggedEntryHash } from '../src/definitionFingerprint.js'
import { FLAGGED_SCOPE_TESTS, type FlaggedHash } from '../src/definitionHashCheck.js'
import { DEFINITION_VERSION } from '../src/version.js'

const packageRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const repoRoot = join(packageRoot, '../..')

function fileHash(repoPath: string): string {
  return createHash('sha256')
    .update(readFileSync(join(repoRoot, repoPath)))
    .digest('hex')
}

const flagged: Record<string, FlaggedHash> = {}
for (const [id, scopeTest] of Object.entries(FLAGGED_SCOPE_TESTS)) {
  flagged[id] = {
    entryHash: flaggedEntryHash(id),
    scopeTest,
    scopeTestHash: fileHash(scopeTest),
  }
}

const baseline = {
  definitionVersion: DEFINITION_VERSION,
  fingerprint: computationFingerprint(),
  flagged,
}

writeFileSync(
  join(packageRoot, 'baselines/definition-hashes.json'),
  `${JSON.stringify(baseline, null, 2)}\n`,
)
