import { formatRounded } from './roundHalfEven.js'
import type { WeeklySnapshot } from './weeklySnapshot.js'

export type TrendScopeKind = 'total' | 'package' | 'domain'
export type TrendValueSource = 'measured' | 'override' | 'not_measured_weekly'

export type TrendRow = {
  commitSha: string
  commitDate: string
  runId: string
  methodStamp: string
  metric: string
  scopeKind: TrendScopeKind
  scope: string
  value: string
  unit: string
  valueSource: TrendValueSource
}

export const TREND_HEADER =
  'commit_sha,commit_date,run_id,method_stamp,metric,scope_kind,scope,value,unit,value_source'

const UNITS = new Set(['lines', 'count', 'percent', 'points', 'person_months', 'usd'])
const KINDS: TrendScopeKind[] = ['total', 'package', 'domain']
const REQUIRED_PACKAGES = ['api', 'web', 'apex', 'care', 'types', 'core-ui', 'api-client']

function share(prod: number, test: number): number {
  const total = prod + test
  return total === 0 ? 0 : (test / total) * 100
}

function measured(
  snapshot: WeeklySnapshot,
  metric: string,
  scopeKind: TrendScopeKind,
  scope: string,
  value: number,
  unit: string,
): TrendRow {
  return {
    commitSha: snapshot.commitSha,
    commitDate: snapshot.commitDate,
    runId: snapshot.run.id,
    methodStamp: snapshot.methodStamp,
    metric,
    scopeKind,
    scope,
    value: formatRounded(value),
    unit,
    valueSource: 'measured',
  }
}

function sizeRows(
  snapshot: WeeklySnapshot,
  scopeKind: TrendScopeKind,
  scope: string,
  prod: number,
  test: number,
  files: number,
  entities: number,
): TrendRow[] {
  return [
    measured(snapshot, 'sloc_prod', scopeKind, scope, prod, 'lines'),
    measured(snapshot, 'sloc_test', scopeKind, scope, test, 'lines'),
    measured(snapshot, 'file_count', scopeKind, scope, files, 'count'),
    measured(snapshot, 'entity_count', scopeKind, scope, entities, 'count'),
    measured(snapshot, 'test_share', scopeKind, scope, share(prod, test), 'percent'),
  ]
}

function coverageRows(snapshot: WeeklySnapshot): TrendRow[] {
  const coverage = snapshot.coverage
  if (coverage == null) return []
  const rows: TrendRow[] = []
  if (coverage.linesPercent != null) {
    rows.push(
      measured(snapshot, 'coverage_lines', 'total', 'all', coverage.linesPercent, 'percent'),
    )
  }
  if (coverage.branchesPercent != null) {
    rows.push(
      measured(snapshot, 'coverage_branches', 'total', 'all', coverage.branchesPercent, 'percent'),
    )
  }
  for (const pkg of coverage.packages) {
    if (pkg.linesPercent == null && pkg.branchesPercent == null) continue
    if (pkg.linesPercent != null) {
      rows.push(
        measured(snapshot, 'coverage_lines', 'package', pkg.id, pkg.linesPercent, 'percent'),
      )
    }
    if (pkg.branchesPercent != null) {
      rows.push(
        measured(snapshot, 'coverage_branches', 'package', pkg.id, pkg.branchesPercent, 'percent'),
      )
    }
  }
  return rows
}

function hardeningRows(snapshot: WeeklySnapshot): TrendRow[] {
  const rows: TrendRow[] = snapshot.hardening.map((dimension) => ({
    commitSha: snapshot.commitSha,
    commitDate: snapshot.commitDate,
    runId: snapshot.run.id,
    methodStamp: snapshot.methodStamp,
    metric: `hardening_${dimension.id}`,
    scopeKind: 'total' as const,
    scope: 'all',
    value: dimension.score == null ? '' : formatRounded(dimension.score),
    unit: 'points',
    valueSource: dimension.valueSource,
  }))
  rows.push({
    commitSha: snapshot.commitSha,
    commitDate: snapshot.commitDate,
    runId: snapshot.run.id,
    methodStamp: snapshot.methodStamp,
    metric: 'hardening_advisories',
    scopeKind: 'total',
    scope: 'all',
    value: '',
    unit: 'points',
    valueSource: 'not_measured_weekly',
  })
  if (snapshot.hardeningTotalWeekly != null) {
    rows.push(
      measured(
        snapshot,
        'hardening_total_weekly',
        'total',
        'all',
        snapshot.hardeningTotalWeekly,
        'points',
      ),
    )
  }
  return rows
}

function rebuildRows(snapshot: WeeklySnapshot): TrendRow[] {
  const specs: { metric: string; value: number; unit: string }[] = [
    { metric: 'rebuild_effort_low', value: snapshot.rebuild.effortLow, unit: 'person_months' },
    { metric: 'rebuild_effort_high', value: snapshot.rebuild.effortHigh, unit: 'person_months' },
    { metric: 'rebuild_usd_low', value: snapshot.rebuild.usdLow, unit: 'usd' },
    { metric: 'rebuild_usd_high', value: snapshot.rebuild.usdHigh, unit: 'usd' },
  ]
  return specs.map((spec) => ({
    commitSha: snapshot.commitSha,
    commitDate: snapshot.commitDate,
    runId: snapshot.run.id,
    methodStamp: snapshot.methodStamp,
    metric: spec.metric,
    scopeKind: 'total' as const,
    scope: 'all',
    value: formatRounded(spec.value),
    unit: spec.unit,
    valueSource: 'override' as const,
  }))
}

export function rowsFromSnapshot(snapshot: WeeklySnapshot): TrendRow[] {
  const present = new Set(snapshot.sloc.packages.map((pkg) => pkg.id))
  for (const id of REQUIRED_PACKAGES) {
    if (!present.has(id)) throw new Error(`missing sloc_prod package row: ${id}`)
  }
  const rows = [
    sizeRows(
      snapshot,
      'total',
      'all',
      snapshot.sloc.prod,
      snapshot.sloc.test,
      snapshot.sloc.files,
      snapshot.sloc.entities,
    ),
    ...snapshot.sloc.packages.map((pkg) =>
      sizeRows(snapshot, 'package', pkg.id, pkg.prod, pkg.test, pkg.files, pkg.entities),
    ),
    ...snapshot.sloc.domains.flatMap((domain) => [
      measured(snapshot, 'sloc_prod', 'domain', domain.name, domain.prod, 'lines'),
      measured(snapshot, 'sloc_test', 'domain', domain.name, domain.test, 'lines'),
      measured(
        snapshot,
        'test_share',
        'domain',
        domain.name,
        share(domain.prod, domain.test),
        'percent',
      ),
    ]),
    ...coverageRows(snapshot),
    ...hardeningRows(snapshot),
    ...rebuildRows(snapshot),
  ].flat()
  return rows
}

function quote(field: string): string {
  if (/[",\n\r]/.test(field)) return `"${field.replaceAll('"', '""')}"`
  return field
}

function compareRows(left: TrendRow, right: TrendRow): number {
  const kind = KINDS.indexOf(left.scopeKind) - KINDS.indexOf(right.scopeKind)
  return (
    left.commitDate.localeCompare(right.commitDate) ||
    left.commitSha.localeCompare(right.commitSha) ||
    (left.metric < right.metric ? -1 : left.metric > right.metric ? 1 : 0) ||
    kind ||
    left.scope.localeCompare(right.scope)
  )
}

export function assertTrendRow(row: TrendRow): void {
  if (!/^[0-9a-f]{40}$/.test(row.commitSha)) throw new Error('commit_sha must be 40 hex characters')
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(row.commitDate)) {
    throw new Error('commit_date must be YYYY-MM-DDTHH:mm:ssZ')
  }
  if (!/^\d+$/.test(row.runId)) throw new Error('run_id must be a decimal run id')
  if (!/^[0-9a-f]{64}$/.test(row.methodStamp))
    throw new Error('method_stamp must be 64 hex characters')
  if (!UNITS.has(row.unit)) throw new Error(`unit is not allowed: ${row.unit}`)
  if (row.valueSource === 'not_measured_weekly') {
    if (row.value !== '') throw new Error('not_measured_weekly rows have an empty value')
    return
  }
  if (row.value === '') throw new Error('value is empty')
}

export function renderTrendCsv(rows: TrendRow[]): string {
  const sorted = [...rows].sort(compareRows)
  const seen = new Set<string>()
  const lines = [TREND_HEADER]
  for (const row of sorted) {
    assertTrendRow(row)
    const key = `${row.commitSha}\t${row.metric}\t${row.scopeKind}\t${row.scope}`
    if (seen.has(key)) throw new Error(`duplicate trend key ${key}`)
    seen.add(key)
    lines.push(
      [
        row.commitSha,
        row.commitDate,
        row.runId,
        row.methodStamp,
        row.metric,
        row.scopeKind,
        row.scope,
        row.value,
        row.unit,
        row.valueSource,
      ]
        .map(quote)
        .join(','),
    )
  }
  return `${lines.join('\n')}\n`
}

export function buildTrendCsv(snapshots: WeeklySnapshot[]): string {
  return renderTrendCsv(snapshots.flatMap((snapshot) => rowsFromSnapshot(snapshot)))
}
