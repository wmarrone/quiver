/**
 * CI guardrail: reject contract-phase DDL in migrations unless explicitly marked,
 * and require every migration file's exported class to appear in the TypeORM
 * `migrations` array in `apps/api/src/db/data-source.ts` unless the file's first
 * 120 lines include `@migration-unregistered`.
 * Run: pnpm migration:lint
 *
 * Default = expand-only. If a file matches a disallowed pattern, it must declare
 * `@migration-phase: contract` in the first 120 lines (JSDoc or // comments).
 */
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = dirname(fileURLToPath(import.meta.url))
const migrationsDir = join(__dirname, '..', 'apps', 'api', 'src', 'migrations')
const dataSourcePath = join(__dirname, '..', 'apps', 'api', 'src', 'db', 'data-source.ts')

/** Lint only `up()` — `down()` is expected to contain reversals (DROP, etc.). */
const DISALLOWED_PATTERNS: { id: string; re: RegExp }[] = [
  { id: 'DROP_COLUMN', re: /\bDROP\s+COLUMN\b/i },
  { id: 'DROP_TABLE', re: /\bDROP\s+TABLE\b/i },
  { id: 'RENAME_TABLE', re: /\bRENAME\s+TABLE\b/i },
  { id: 'RENAME_COLUMN', re: /\bRENAME\s+COLUMN\b/i },
  { id: 'TRUNCATE', re: /\bTRUNCATE\s+TABLE\b/i },
]

/**
 * Detect `ADD COLUMN <name> <type> NOT NULL` without `DEFAULT` (or `GENERATED`).
 * Old replicas writing rows would fail until the new schema's default is in place,
 * which is exactly the N-1 hazard expand-only is meant to prevent.
 *
 * Strategy: extract each template-literal SQL string, then for each `ADD COLUMN`
 * within it, look at the segment up to the next `ADD COLUMN` or end-of-statement
 * and check the NOT NULL / DEFAULT pairing.
 */
function findAddColumnNotNullWithoutDefault(upSource: string): boolean {
  // Match a TS template-literal: opening backtick, then any escape sequence
  // (e.g. `\`` for an embedded backtick) or non-backtick character, then a
  // closing backtick. This is what TypeORM migrations use for SQL strings.
  const TEMPLATE_LITERAL = /`((?:\\.|[^`])*)`/g
  let lit: RegExpExecArray | null
  while ((lit = TEMPLATE_LITERAL.exec(upSource)) !== null) {
    // The literal source still has `\`` (escaped backticks for column names);
    // collapse them to plain backticks for SQL-pattern matching.
    const sql = lit[1].replace(/\\`/g, '`')
    const ADD_COLUMN_SEGMENT = /\bADD\s+COLUMN\b([\s\S]*?)(?=\bADD\s+COLUMN\b|$)/gi
    let seg: RegExpExecArray | null
    while ((seg = ADD_COLUMN_SEGMENT.exec(sql)) !== null) {
      const body = seg[1]
      if (/\bGENERATED\b/i.test(body)) continue
      if (/\bNOT\s+NULL\b/i.test(body) && !/\bDEFAULT\b/i.test(body)) {
        return true
      }
    }
  }
  return false
}

function extractUpMethodSource(content: string): string {
  const marker = /public\s+async\s+up\s*\([^)]*\)\s*:\s*Promise<void>\s*\{/s
  const match = marker.exec(content)
  if (match == null || match.index === undefined) {
    console.warn(
      '[migration-lint] Could not find public async up() — falling back to whole file (false positives possible)',
    )
    return content
  }
  let i = match.index + match[0].length
  let depth = 1
  const start = i
  while (i < content.length && depth > 0) {
    const ch = content[i]
    if (ch === '{') depth += 1
    else if (ch === '}') depth -= 1
    i += 1
  }
  return content.slice(start, i - 1)
}

const CONTRACT_PHASE_RE = /@migration-phase\s*:\s*contract\b/i
const UNREGISTERED_RE = /@migration-unregistered\b/i
const HEAD_LINES = 120

function head(content: string): string {
  const lines = content.split(/\r?\n/)
  return lines.slice(0, HEAD_LINES).join('\n')
}

function hasContractPhase(content: string): boolean {
  return CONTRACT_PHASE_RE.test(head(content))
}

function violationsForFile(content: string): string[] {
  const out: string[] = []
  const allowContract = hasContractPhase(content)
  const upOnly = extractUpMethodSource(content)
  for (const { id, re } of DISALLOWED_PATTERNS) {
    if (re.test(upOnly) && !allowContract) {
      out.push(id)
    }
  }
  if (!allowContract && findAddColumnNotNullWithoutDefault(upOnly)) {
    out.push('ADD_COLUMN_NOT_NULL_NO_DEFAULT')
  }
  return out
}

const EXPORTED_MIGRATION_CLASS = /export\s+class\s+(\w+)\s+implements\s+MigrationInterface/

function exportedMigrationClassName(content: string): string | null {
  const match = EXPORTED_MIGRATION_CLASS.exec(content)
  return match?.[1] ?? null
}

function extractMigrationsArraySource(dataSourceSource: string): string | null {
  const marker = /migrations:\s*\[/
  const match = marker.exec(dataSourceSource)
  if (match == null || match.index === undefined) return null
  let i = match.index + match[0].length
  let depth = 1
  const start = i
  while (i < dataSourceSource.length && depth > 0) {
    const ch = dataSourceSource[i]
    if (ch === '[') depth += 1
    else if (ch === ']') depth -= 1
    i += 1
  }
  return dataSourceSource.slice(start, i - 1)
}

function checkMigrationRegistration(entries: string[], dataSourceSource: string): boolean {
  const registered = extractMigrationsArraySource(dataSourceSource)
  if (registered == null) {
    console.error('[migration-lint] Cannot find `migrations: [` array in data-source.ts')
    return true
  }

  let failed = false
  for (const name of entries.sort()) {
    const full = join(migrationsDir, name)
    if (!statSync(full).isFile()) continue
    const content = readFileSync(full, 'utf8')
    if (UNREGISTERED_RE.test(head(content))) {
      console.log(`[migration-lint] SKIP ${name}: marked @migration-unregistered`)
      continue
    }
    const className = exportedMigrationClassName(content)
    if (className == null) {
      failed = true
      console.error(
        `[migration-lint] FAIL ${name}: no \`export class … implements MigrationInterface\``,
      )
      continue
    }
    if (!new RegExp(`\\b${className}\\b`).test(registered)) {
      failed = true
      console.error(
        `[migration-lint] FAIL ${name}: exported class ${className} is not registered in apps/api/src/db/data-source.ts`,
      )
    }
  }
  return failed
}

function main(): void {
  let entries: string[]
  try {
    entries = readdirSync(migrationsDir).filter((f) => f.endsWith('.ts'))
  } catch (e) {
    console.error(`[migration-lint] Cannot read ${migrationsDir}:`, e)
    process.exit(1)
    return
  }

  if (entries.length === 0) {
    console.error('[migration-lint] No migration files found')
    process.exit(1)
    return
  }

  let dataSourceSource: string
  try {
    dataSourceSource = readFileSync(dataSourcePath, 'utf8')
  } catch (e) {
    console.error(`[migration-lint] Cannot read ${dataSourcePath}:`, e)
    process.exit(1)
    return
  }

  let failed = checkMigrationRegistration(entries, dataSourceSource)
  for (const name of entries.sort()) {
    const full = join(migrationsDir, name)
    if (!statSync(full).isFile()) continue
    const content = readFileSync(full, 'utf8')
    const v = violationsForFile(content)
    if (v.length > 0) {
      failed = true
      console.error(
        `[migration-lint] FAIL ${name}: disallowed pattern(s) without @migration-phase: contract in first ${HEAD_LINES} lines: ${v.join(', ')}`,
      )
      console.error(
        `[migration-lint] Add a leading comment block with @migration-phase: contract and @migration-contract: <ticket-or-release-id> when intentionally shipping contract DDL.`,
      )
    } else {
      console.log(`[migration-lint] OK ${name}`)
    }
  }

  if (failed) {
    process.exit(1)
  }
}

main()
