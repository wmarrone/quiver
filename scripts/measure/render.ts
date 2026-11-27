import type { FileRollup } from './coverage.js'
import { packageIdFor, percent, sumRollups } from './coverage.js'
import type { HistorySummary } from './history.js'
import type { SubsystemRow } from './matrix.js'
import type { RepoFacts } from './repoFacts.js'
import type { DimensionScore } from './score.js'
import type { SlocReport } from './sloc.js'
import type { AuditCounts } from './signals.js'

export type PackageCoverage = {
  id: string
  files: number
  linesPercent: number | null
  branchesPercent: number | null
}

export function packageCoverage(files: FileRollup[]): PackageCoverage[] {
  const ids = ['api', 'web', 'apex', 'care', 'types', 'core-ui', 'api-client']
  return ids.map((id) => {
    const totals = sumRollups(files.filter((file) => packageIdFor(file.path) === id))
    return {
      id,
      files: totals.files,
      linesPercent: percent(totals.linesCovered, totals.linesTotal),
      branchesPercent: percent(totals.branchesCovered, totals.branchesTotal),
    }
  })
}

export function markdownTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((header, index) =>
    Math.max(header.length, ...rows.map((row) => (row[index] ?? '').length)),
  )
  const format = (row: string[]) =>
    `| ${row.map((cell, index) => cell.padEnd(widths[index] ?? 0)).join(' | ')} |`
  const separator = `| ${widths.map((width) => '-'.repeat(width)).join(' | ')} |`
  return [format(headers), separator, ...rows.map(format)].join('\n')
}

export function integer(value: number): string {
  return value.toLocaleString('en-US')
}

export function formatPercent(value: number | null): string {
  if (value == null) return 'n/m'
  return `${value.toFixed(1)}%`
}

export function formatRatio(value: number | null): string {
  return formatPercent(value == null ? null : value * 100)
}

export function historyBlock(title: string, summary: HistorySummary): string {
  return [
    `### ${title}`,
    '',
    markdownTable(
      ['Signal', 'Value'],
      [
        ['Production-src commits', integer(summary.srcCommits)],
        ['Of those, also changing a test', integer(summary.srcWithTests)],
        ['Test-accompanied ratio', formatRatio(summary.testAccompaniedRatio)],
        ['Test-only commits', integer(summary.testOnlyCommits)],
        ['Net production lines', integer(summary.productionLinesNet)],
        ['Net test lines', integer(summary.testLinesNet)],
      ],
    ),
  ].join('\n')
}

export type ReportInput = {
  measuredOn: string
  sha: string
  headCommitDate: string
  dirty: boolean
  sloc: SlocReport
  facts: RepoFacts
  history: { trailing90: HistorySummary; all: HistorySummary }
  coverageFiles: FileRollup[] | null
  integrationMeasured: boolean
  weightedBranch: number | null
  dimensions: DimensionScore[]
  subsystems: SubsystemRow[]
  audit: AuditCounts | null
}

export { renderReport } from './renderSections.js'
