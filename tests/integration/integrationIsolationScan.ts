import { readdirSync, readFileSync, statSync } from 'node:fs'
import path from 'node:path'

type SourceFile = { path: string; text: string }

const CALLS = [
  { kind: 'GET_LOCK', pattern: /GET_LOCK\s*\(/g, lookbehind: 2000 },
  {
    kind: 'CREATE USER',
    pattern: /CREATE\s+USER\s+(?:IF\s+NOT\s+EXISTS\s+)?['`"]/gi,
    lookbehind: 0,
  },
  { kind: 'GRANT', pattern: /GRANT\s+/g, lookbehind: 2500 },
  // Kind omits the space so this file's source does not match its own pattern.
  { kind: 'SET_GLOBAL', pattern: /SET\s+GLOBAL\b/gi, lookbehind: 0 },
] as const

/** Fixed `quiver_consent_purge` account — only these append-only purge tests may create it. */
const CONSENT_PURGE_CREATE_USER_FILES = new Set([
  'tests/integration/questionnaires/consent.api.integration.test.ts',
  'tests/integration/questionnaires/signature.api.integration.test.ts',
])

function usesDbName(text: string, index: number, lookbehind: number): boolean {
  const start = Math.max(0, index - lookbehind)
  const end = Math.min(text.length, index + 500)
  return text.slice(start, end).includes('DB_NAME')
}

function hasNonZeroListen(text: string): boolean {
  const pattern = /\.listen\s*\(([^)]*)\)/g
  for (const match of text.matchAll(pattern)) {
    const arg = match[1]?.trim() ?? ''
    if (arg === '0' || arg.startsWith('0,') || arg.startsWith('0 ')) continue
    return true
  }
  return false
}

/**
 * Flags server-scoped MySQL calls that do not build their name from `DB_NAME`.
 * `CREATE USER` for the consent purge account is allowed only in the listed
 * append-only purge tests, and only while no other file creates a fixed user.
 * A non-zero `listen()` is also flagged.
 */
export function isolationViolations(files: readonly SourceFile[]): string[] {
  const violations: string[] = []
  const fixedUserFiles = new Set<string>()
  for (const file of files) {
    for (const call of CALLS) {
      for (const match of file.text.matchAll(call.pattern)) {
        const index = match.index ?? 0
        if (usesDbName(file.text, index, call.lookbehind)) continue
        if (call.kind === 'CREATE USER') {
          fixedUserFiles.add(file.path)
          continue
        }
        violations.push(`${file.path}: ${call.kind} does not build its name from DB_NAME`)
      }
    }
    if (hasNonZeroListen(file.text)) {
      violations.push(`${file.path}: listen() on a non-zero port`)
    }
  }
  const fixed = [...fixedUserFiles]
  const onlyPurgeTests =
    fixed.length > 0 && fixed.every((file) => CONSENT_PURGE_CREATE_USER_FILES.has(file))
  if (!onlyPurgeTests) {
    for (const file of fixed) {
      violations.push(`${file}: CREATE USER does not build its name from DB_NAME`)
    }
  }
  return violations
}

function walk(dir: string, out: string[]): void {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === 'himsa13') continue
    const full = path.join(dir, entry)
    const stat = statSync(full)
    if (stat.isDirectory()) {
      walk(full, out)
      continue
    }
    if (entry.endsWith('.ts')) out.push(full)
  }
}

/** Integration sources only. Licensed fixture trees are not read. */
export function integrationSourceFiles(repoRoot: string): SourceFile[] {
  const files: string[] = []
  walk(path.join(repoRoot, 'tests/integration'), files)
  const apiRoot = path.join(repoRoot, 'apps/api/src')
  const apiFiles: string[] = []
  walk(apiRoot, apiFiles)
  for (const file of apiFiles) {
    if (file.endsWith('.integration.test.ts')) files.push(file)
  }
  return files.map((file) => ({
    path: path.relative(repoRoot, file),
    text: readFileSync(file, 'utf8'),
  }))
}

export function repoIsolationViolations(repoRoot: string): string[] {
  return isolationViolations(integrationSourceFiles(repoRoot))
}
