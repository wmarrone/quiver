import type { TrendRow } from './trendCsv.js'
import { rowsFromSnapshot } from './trendCsv.js'
import type { WeeklySnapshot } from './weeklySnapshot.js'

export type TrendCommit = {
  sha: string
  committedAt: string
  /** Accepted and ignored. The report prints the SHA and the committer timestamp only. */
  subject?: string
}

function rowKey(row: TrendRow): string {
  return `${row.metric}\t${row.scopeKind}\t${row.scope}`
}

function delta(previous: string, next: string): string | null {
  if (previous === '' || next === '') return null
  const change = Number(next) - Number(previous)
  if (!Number.isFinite(change) || change === 0) return null
  const text = Number.isInteger(change) ? String(change) : change.toFixed(2)
  return change > 0 ? `+${text}` : text
}

function lineFor(row: TrendRow, previous: TrendRow | undefined): string {
  if (row.valueSource === 'override') {
    const changed = previous != null && previous.value !== row.value
    const note = changed ? ' Hand-set value changed' : ''
    return `${row.metric} ${row.scopeKind} ${row.scope} hand-set ${row.value}${note}`
  }
  if (row.valueSource === 'not_measured_weekly') {
    return `${row.metric} ${row.scopeKind} ${row.scope} not measured this week`
  }
  const change = previous == null ? null : delta(previous.value, row.value)
  const suffix = change == null ? '' : ` ${change}`
  const label =
    row.metric === 'hardening_total_weekly' ? ' weekly total, advisories not measured' : ''
  return `${row.metric} ${row.scopeKind} ${row.scope} ${row.value}${label}${suffix}`
}

export function renderTrendReport(input: {
  snapshots: WeeklySnapshot[]
  commits: TrendCommit[]
}): string {
  const ordered = [...input.snapshots].sort(
    (left, right) =>
      left.commitDate.localeCompare(right.commitDate) ||
      left.commitSha.localeCompare(right.commitSha),
  )
  const latest = ordered[ordered.length - 1]
  const previous = ordered.length > 1 ? ordered[ordered.length - 2] : undefined
  const lines = ['# Valuation trend', '']
  if (latest != null && previous != null && latest.methodStamp !== previous.methodStamp) {
    lines.push('New baseline', '')
  }
  lines.push('## Commits', '')
  for (const commit of input.commits) {
    lines.push(`- \`${commit.sha}\` ${commit.committedAt}`)
  }
  lines.push('', '## Latest', '')
  if (latest != null) {
    const prior = new Map(
      (previous == null ? [] : rowsFromSnapshot(previous)).map((row) => [rowKey(row), row]),
    )
    for (const row of rowsFromSnapshot(latest)) lines.push(lineFor(row, prior.get(rowKey(row))))
  }
  lines.push('')
  return lines.join('\n')
}
