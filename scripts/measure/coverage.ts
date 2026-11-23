/**
 * Coverage rollups from Vitest's v8 JSON (`coverage-final.json`).
 * Hit counts are summed on merge. A line or branch counts as covered when hits > 0,
 * so overlapping unit and integration runs do not double-count.
 */

export type FileCoverage = {
  s: Record<string, number>
  b?: Record<string, number[]>
  statementMap: Record<string, { start: { line: number } }>
  branchMap?: Record<string, unknown>
}

export type CoverageJson = Record<string, FileCoverage>

export type FileRollup = {
  path: string
  linesTotal: number
  linesCovered: number
  branchesTotal: number
  branchesCovered: number
}

export type Totals = {
  linesTotal: number
  linesCovered: number
  branchesTotal: number
  branchesCovered: number
  files: number
}

export function emptyTotals(): Totals {
  return { linesTotal: 0, linesCovered: 0, branchesTotal: 0, branchesCovered: 0, files: 0 }
}

export function addTotals(left: Totals, right: Totals): Totals {
  return {
    linesTotal: left.linesTotal + right.linesTotal,
    linesCovered: left.linesCovered + right.linesCovered,
    branchesTotal: left.branchesTotal + right.branchesTotal,
    branchesCovered: left.branchesCovered + right.branchesCovered,
    files: left.files + right.files,
  }
}

export function percent(covered: number, total: number): number | null {
  if (total === 0) return null
  return (covered / total) * 100
}

export function mergeCoverage(left: CoverageJson, right: CoverageJson): CoverageJson {
  const out: CoverageJson = structuredClone(left)
  for (const [file, coverage] of Object.entries(right)) {
    const existing = out[file]
    if (existing == null) {
      out[file] = coverage
      continue
    }
    for (const [id, hits] of Object.entries(coverage.s)) {
      existing.s[id] = (existing.s[id] ?? 0) + hits
      if (existing.statementMap[id] == null && coverage.statementMap[id] != null) {
        existing.statementMap[id] = coverage.statementMap[id]
      }
    }
    for (const [id, arms] of Object.entries(coverage.b ?? {})) {
      existing.b ??= {}
      const current = existing.b[id]
      if (current == null) {
        existing.b[id] = arms
        existing.branchMap ??= {}
        existing.branchMap[id] = coverage.branchMap?.[id]
        continue
      }
      existing.b[id] = current.map((count, index) => count + (arms[index] ?? 0))
    }
  }
  return out
}

export function rollupFile(filePath: string, file: FileCoverage): FileRollup {
  const hitsByLine = new Map<number, number>()
  for (const [id, meta] of Object.entries(file.statementMap)) {
    const line = meta.start.line
    hitsByLine.set(line, (hitsByLine.get(line) ?? 0) + (file.s[id] ?? 0))
  }
  let linesCovered = 0
  for (const hits of hitsByLine.values()) {
    if (hits > 0) linesCovered += 1
  }
  let branchesTotal = 0
  let branchesCovered = 0
  for (const arms of Object.values(file.b ?? {})) {
    for (const hits of arms) {
      branchesTotal += 1
      if (hits > 0) branchesCovered += 1
    }
  }
  return {
    path: filePath,
    linesTotal: hitsByLine.size,
    linesCovered,
    branchesTotal,
    branchesCovered,
  }
}

export function rollupCoverage(coverage: CoverageJson): FileRollup[] {
  return Object.entries(coverage)
    .filter(([file]) => file !== 'total')
    .map(([file, data]) => rollupFile(file, data))
}

export function sumRollups(files: FileRollup[]): Totals {
  return files.reduce(
    (totals, file) =>
      addTotals(totals, {
        linesTotal: file.linesTotal,
        linesCovered: file.linesCovered,
        branchesTotal: file.branchesTotal,
        branchesCovered: file.branchesCovered,
        files: 1,
      }),
    emptyTotals(),
  )
}

/** Build a one-statement-per-line coverage object for tests. */
export function coverageFromHits(
  filePath: string,
  lines: number[],
  branches: number[][] = [],
): CoverageJson {
  const s: Record<string, number> = {}
  const statementMap: FileCoverage['statementMap'] = {}
  lines.forEach((hits, index) => {
    const id = String(index)
    s[id] = hits
    statementMap[id] = { start: { line: index + 1 } }
  })
  const b: Record<string, number[]> = {}
  branches.forEach((arms, index) => {
    b[String(index)] = arms
  })
  return { [filePath]: { s, b, statementMap, branchMap: {} } }
}

export function toRepoRelative(filePath: string, repoRoot: string): string {
  const normalized = filePath.split('\\').join('/')
  const root = repoRoot.split('\\').join('/').replace(/\/$/, '')
  if (normalized.startsWith(`${root}/`)) return normalized.slice(root.length + 1)
  return normalized.replace(/^\.\//, '')
}

const PACKAGE_PREFIXES: { prefix: string; id: string }[] = [
  { prefix: 'apps/api/', id: 'api' },
  { prefix: 'apps/web/', id: 'web' },
  { prefix: 'apps/apex/', id: 'apex' },
  { prefix: 'apps/care/', id: 'care' },
  { prefix: 'packages/types/', id: 'types' },
  { prefix: 'packages/core-ui/', id: 'core-ui' },
  { prefix: 'packages/api-client/', id: 'api-client' },
]

export function packageIdFor(filePath: string): string | null {
  const normalized = filePath.split('\\').join('/')
  const match = PACKAGE_PREFIXES.find(
    (entry) => normalized.startsWith(entry.prefix) || normalized.includes(`/${entry.prefix}`),
  )
  return match?.id ?? null
}

/** Domain code R10.3 says to weight: API services and CDR adapters. */
export function isDomainPath(relativePath: string): boolean {
  return (
    relativePath.includes('apps/api/src/services/') || relativePath.includes('apps/api/src/cdr/')
  )
}

export function weightedBranchPercent(files: FileRollup[], domainWeight = 0.7): number | null {
  const domain = sumRollups(files.filter((file) => isDomainPath(file.path)))
  const rest = sumRollups(files.filter((file) => !isDomainPath(file.path)))
  const domainPct = percent(domain.branchesCovered, domain.branchesTotal)
  const restPct = percent(rest.branchesCovered, rest.branchesTotal)
  if (domainPct == null) return restPct
  if (restPct == null) return domainPct
  return domainWeight * domainPct + (1 - domainWeight) * restPct
}
