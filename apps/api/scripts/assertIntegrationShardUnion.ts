import { readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'

export type ShardSummary = {
  shard: string
  files: string[]
  testCount: number
  skipped: number
  todo: number
}

type ShardReportFile = {
  name?: unknown
  assertionResults?: unknown
}

/**
 * Vitest 3.2 JsonReporter writes `testResults[].name` as the absolute file
 * path. `numPendingTests` counts skipped tests and tests still running.
 * `numTodoTests` counts todo tests. Assertion `status` is `skipped` or `todo`.
 */
export function parseShardReport(raw: unknown, shard: string, root: string): ShardSummary {
  if (!isRecord(raw)) throw new Error(`shard ${shard} report is not an object`)
  const testCount = requiredCount(raw, 'numTotalTests', shard)
  const pending = requiredCount(raw, 'numPendingTests', shard)
  const todoCount = requiredCount(raw, 'numTodoTests', shard)
  if (!Array.isArray(raw.testResults)) {
    throw new Error(`shard ${shard} report is missing testResults`)
  }
  const files: string[] = []
  let skipped = 0
  let todo = 0
  let assertions = 0
  for (const entry of raw.testResults) {
    if (!isRecord(entry)) throw new Error(`shard ${shard} test result is not an object`)
    const file = entry.name
    if (typeof file !== 'string' || file.length === 0) {
      throw new Error(`shard ${shard} test result is missing name`)
    }
    files.push(repoRelative(root, file))
    if (!Array.isArray(entry.assertionResults)) {
      throw new Error(`shard ${shard} test result is missing assertionResults`)
    }
    for (const assertion of entry.assertionResults) {
      if (!isRecord(assertion) || typeof assertion.status !== 'string') {
        throw new Error(`shard ${shard} assertion is missing status`)
      }
      assertions += 1
      if (assertion.status === 'skipped') skipped += 1
      if (assertion.status === 'todo') todo += 1
    }
  }
  if (assertions !== testCount) {
    throw new Error(`shard ${shard} numTotalTests does not match assertion results`)
  }
  if (pending !== skipped || todoCount !== todo) {
    throw new Error(`shard ${shard} skipped plus todo counts do not match assertion results`)
  }
  return { shard, files, testCount, skipped, todo }
}

/** `vitest list --filesOnly --json` is an array of `{ file }` absolute paths. */
export function parseListedFiles(raw: unknown, root: string): string[] {
  if (!Array.isArray(raw)) throw new Error('vitest list JSON is not an array')
  return raw.map((entry, index) => {
    if (!isRecord(entry) || typeof entry.file !== 'string' || entry.file.length === 0) {
      throw new Error(`vitest list entry ${index} is missing file`)
    }
    return repoRelative(root, entry.file)
  })
}

export function unionViolations(
  listed: readonly string[],
  shards: readonly ShardSummary[],
): string[] {
  const violations: string[] = []
  const found = new Map<string, string[]>()
  for (const shard of shards) {
    if (shard.testCount === 0) violations.push(`shard ${shard.shard} ran 0 tests`)
    const skippedPlusTodo = shard.skipped + shard.todo
    if (skippedPlusTodo > 0) {
      violations.push(`shard ${shard.shard} skipped plus todo is ${skippedPlusTodo}`)
    }
    for (const file of shard.files) {
      const where = found.get(file) ?? []
      where.push(shard.shard)
      found.set(file, where)
    }
  }
  const listedOnce = new Set<string>()
  for (const file of listed) {
    if (listedOnce.has(file)) violations.push(`listed file appears twice: ${file}`)
    listedOnce.add(file)
    if (!found.has(file)) violations.push(`listed file missing from shard reports: ${file}`)
  }
  for (const [file, where] of found) {
    if (where.length > 1) violations.push(`file appears twice: ${file} (${where.join(', ')})`)
    if (!listedOnce.has(file)) {
      violations.push(`reported file is not listed: ${file} (${where.join(', ')})`)
    }
  }
  const merged = shards.reduce((count, shard) => count + shard.files.length, 0)
  if (merged !== listed.length) {
    violations.push(`merged file count ${merged} != listed count ${listed.length}`)
  }
  return violations.sort()
}

export function findShardReports(dir: string): { shard: string; file: string }[] {
  const found: { shard: string; file: string }[] = []
  const stack = [dir]
  while (stack.length > 0) {
    const current = stack.pop()
    if (current == null) break
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name)
      if (entry.isDirectory()) {
        stack.push(full)
        continue
      }
      if (entry.name !== 'shard-results.json') continue
      const rel = path.relative(dir, full)
      const shard = rel.split(path.sep)[0]
      if (shard == null || shard.length === 0 || shard === 'shard-results.json') {
        throw new Error('shard-results.json is not inside a shard directory')
      }
      found.push({ shard, file: full })
    }
  }
  if (found.length === 0) throw new Error('no shard reports found')
  const byShard = new Map<string, string[]>()
  for (const item of found) {
    const files = byShard.get(item.shard) ?? []
    files.push(item.file)
    byShard.set(item.shard, files)
  }
  const reports: { shard: string; file: string }[] = []
  for (const [shard, files] of byShard) {
    if (files.length !== 1) {
      throw new Error(`shard ${shard} has ${files.length} shard-results.json files`)
    }
    const file = files[0]
    if (file == null) throw new Error(`shard ${shard} is missing shard-results.json`)
    reports.push({ shard, file })
  }
  reports.sort((left, right) => left.shard.localeCompare(right.shard))
  return reports
}

export function repoRelative(root: string, file: string): string {
  const abs = path.isAbsolute(file) ? path.resolve(file) : path.resolve(root, file)
  const rel = path.relative(root, abs)
  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new Error(`file is outside the workspace: ${file}`)
  }
  return rel.split(path.sep).join('/')
}

function main(): void {
  const root = process.argv[2]
  const listedPath = process.argv[3]
  const reportsDir = process.argv[4]
  if (root == null || root.length === 0 || listedPath == null || reportsDir == null) {
    console.error(
      'usage: assertIntegrationShardUnion.ts <workspace> <listed.json> <shard-reports-dir>',
    )
    process.exit(2)
  }
  try {
    const listed = parseListedFiles(JSON.parse(readFileSync(listedPath, 'utf8')), root)
    const shards = findShardReports(reportsDir).map(({ shard, file }) =>
      parseShardReport(JSON.parse(readFileSync(file, 'utf8')), shard, root),
    )
    const violations = unionViolations(listed, shards)
    if (violations.length > 0) {
      for (const violation of violations) console.error(violation)
      process.exit(1)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'shard union check failed')
    process.exit(1)
  }
}

function requiredCount(raw: Record<string, unknown>, key: string, shard: string): number {
  const value = raw[key]
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new Error(`shard ${shard} report is missing ${key}`)
  }
  return value
}

function isRecord(value: unknown): value is Record<string, unknown> & ShardReportFile {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

const invokedDirectly = process.argv[1]?.endsWith('assertIntegrationShardUnion.ts')
if (invokedDirectly) main()
