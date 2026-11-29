import { readFileSync } from 'node:fs'

import {
  findShardReports,
  parseListedFiles,
  parseShardReport,
  type ShardSummary,
} from './assertIntegrationShardUnion'

/**
 * Api and web unit shards. Unlike the integration union, skipped and todo
 * tests are not a violation: unit files that gate on the integration database
 * skip when that database is absent. A shard that ran no tests still fails.
 */
export function unitUnionViolations(
  listed: readonly string[],
  shards: readonly ShardSummary[],
): string[] {
  const violations: string[] = []
  const found = new Map<string, string[]>()
  for (const shard of shards) {
    if (shard.testCount === 0) violations.push(`shard ${shard.shard} ran 0 tests`)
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

/** Shard directory names from one suite, for example `unit-report-api-`. */
export function shardReportsForPrefix(
  reports: readonly { shard: string; file: string }[],
  prefix: string,
): { shard: string; file: string }[] {
  if (prefix.length === 0) throw new Error('shard prefix is empty')
  const selected = reports.filter((item) => item.shard.startsWith(prefix))
  if (selected.length === 0) throw new Error(`no shard reports found for ${prefix}`)
  return selected
}

export function checkUnitShardUnion(
  root: string,
  listedRaw: unknown,
  reportsDir: string,
  prefix: string,
): string[] {
  const listed = parseListedFiles(listedRaw, root)
  const shards = shardReportsForPrefix(findShardReports(reportsDir), prefix).map(
    ({ shard, file }) => parseShardReport(JSON.parse(readFileSync(file, 'utf8')), shard, root),
  )
  return unitUnionViolations(listed, shards)
}

function main(): void {
  const root = process.argv[2]
  const listedPath = process.argv[3]
  const reportsDir = process.argv[4]
  const prefix = process.argv[5]
  if (
    root == null ||
    root.length === 0 ||
    listedPath == null ||
    reportsDir == null ||
    prefix == null
  ) {
    console.error(
      'usage: assertUnitShardUnion.ts <workspace> <listed.json> <shard-reports-dir> <shard-prefix>',
    )
    process.exit(2)
  }
  try {
    const listedRaw = JSON.parse(readFileSync(listedPath, 'utf8')) as unknown
    const violations = checkUnitShardUnion(root, listedRaw, reportsDir, prefix)
    if (violations.length > 0) {
      for (const violation of violations) console.error(violation)
      process.exit(1)
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : 'unit shard union check failed')
    process.exit(1)
  }
}

const invokedDirectly = process.argv[1]?.endsWith('assertUnitShardUnion.ts')
if (invokedDirectly) main()
