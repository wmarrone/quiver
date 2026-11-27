import type { FileRollup } from './coverage.js'
import { packageIdFor, percent, sumRollups } from './coverage.js'
import type { HistorySummary } from './history.js'
import type { SubsystemRow } from './matrix.js'
import { unmappedProduction } from './matrix.js'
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

function integer(value: number): string {
  return value.toLocaleString('en-US')
}

export function formatPercent(value: number | null): string {
  if (value == null) return 'n/m'
  return `${value.toFixed(1)}%`
}

export function formatRatio(value: number | null): string {
  return formatPercent(value == null ? null : value * 100)
}

function historyBlock(title: string, summary: HistorySummary): string {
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

export function renderReport(input: {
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
}): string {
  const sloc = input.sloc
  const sections: string[] = []
  sections.push(`# Codebase measurement`)
  sections.push('')
  sections.push(
    `Measured on ${input.measuredOn} (UTC). HEAD \`${input.sha}\` committed ${input.headCommitDate}.`,
  )
  if (input.dirty) {
    sections.push('')
    sections.push(
      'The worktree has uncommitted changes, so these counts include files that are not in that commit.',
    )
  }
  sections.push('')
  sections.push('## Size')
  sections.push('')
  sections.push(
    markdownTable(
      ['Metric', 'Value'],
      [
        ['Total TypeScript / TSX lines', integer(sloc.totalLines)],
        ['Production lines', integer(sloc.productionLines)],
        ['Test lines', integer(sloc.testLines)],
        ['Test-to-code ratio', formatRatio(sloc.testRatio)],
        ['Source files', integer(sloc.totalFiles)],
        ['Test files', integer(sloc.testFiles)],
        ['DB entities', integer(sloc.entities)],
        ['DB migrations', integer(sloc.migrations)],
        ['API route files', integer(sloc.routeFiles)],
        ['API route modules', integer(sloc.routeModules)],
        ['API service files', integer(sloc.serviceFiles)],
        ['React component files', integer(sloc.componentFiles)],
        ['React components', integer(sloc.reactComponents)],
        ['Terraform lines', integer(sloc.terraformLines)],
      ],
    ),
  )
  sections.push('')
  sections.push('### By area')
  sections.push('')
  sections.push(
    markdownTable(
      ['Area', 'Files', 'Lines'],
      [
        ...sloc.areas.map((area) => [area.area, integer(area.files), integer(area.lines)]),
        [
          sloc.cognitoAndBranding.area,
          integer(sloc.cognitoAndBranding.files),
          integer(sloc.cognitoAndBranding.lines),
        ],
      ],
    ),
  )
  sections.push('')
  sections.push('### Domain-specific production lines')
  sections.push('')
  sections.push(
    markdownTable(
      ['Area', 'Lines'],
      sloc.domainLines.map((area) => [area.area, integer(area.lines)]),
    ),
  )

  sections.push('')
  sections.push('## Coverage')
  sections.push('')
  if (input.coverageFiles == null) {
    sections.push('Not measured. Re-run with `--coverage`.')
  } else {
    sections.push(
      input.integrationMeasured
        ? 'Unit coverage for every package below. API totals merge the MySQL integration run.'
        : 'Unit coverage only. Integration coverage was not measured.',
    )
    sections.push('')
    sections.push(
      `Weighted branch coverage (services and CDR at 70%): ${formatPercent(input.weightedBranch)}`,
    )
    sections.push('')
    const packages = packageCoverage(input.coverageFiles)
    sections.push(
      markdownTable(
        ['Package', 'Files measured', 'Line %', 'Branch %'],
        packages.map((pkg) => [
          pkg.id,
          integer(pkg.files),
          formatPercent(pkg.linesPercent),
          formatPercent(pkg.branchesPercent),
        ]),
      ),
    )
  }

  sections.push('')
  sections.push('## Discipline over time')
  sections.push('')
  sections.push(
    'Merges are excluded. A production-src commit changes a non-test `.ts` or `.tsx` file under `src/`.',
  )
  sections.push('')
  sections.push(historyBlock('Trailing 90 days', input.history.trailing90))
  sections.push('')
  sections.push(historyBlock('All history', input.history.all))

  sections.push('')
  sections.push('## Validation signals')
  sections.push('')
  const openHigh = input.facts.findings.reduce(
    (total, log) => total + log.counts.critical + log.counts.high,
    0,
  )
  sections.push(
    markdownTable(
      ['Signal', 'Value'],
      [
        ['Guarded route modules', integer(input.facts.guardedRoutes.length)],
        [
          'Guarded routes with no 403 denial test',
          integer(input.facts.untestedGuardedRoutes.length),
        ],
        ['Test files asserting 403', integer(input.facts.testsAsserting403.length)],
        ['MySQL integration files', integer(input.facts.mysqlIntegrationFiles.length)],
        ['Browser end-to-end config', input.facts.browserE2e ? 'yes' : 'no'],
        ['Post-deploy smoke script', input.facts.smoke ? 'yes' : 'no'],
        ['Coverage gate', input.facts.coverageGate],
        ['Files named by a coverage gate', integer(input.facts.gatedCoveragePaths.length)],
        ['TypeScript strict', input.facts.strict ? 'yes' : 'no'],
        ['Zod schema files', integer(input.facts.zodSchemaFiles)],
        [
          'Charter tiers (automated / reviewable / aspirational)',
          `${input.facts.tiers.automated} / ${input.facts.tiers.reviewable} / ${input.facts.tiers.aspirational}`,
        ],
        ['audit.log( call sites', integer(input.facts.auditLogCalls)],
        ['Rate-limit modules', integer(input.facts.rateLimitFiles.length)],
        ['CSP disabled in Helmet', input.facts.contentSecurityPolicyDisabled ? 'yes' : 'no'],
        ['Open Critical + High findings', integer(openHigh)],
        [
          'Accepted tradeoff rows',
          input.facts.tradeoffRows == null ? 'n/m' : integer(input.facts.tradeoffRows),
        ],
        [
          'R8 exception rows',
          input.facts.exceptionRows == null ? 'n/m' : integer(input.facts.exceptionRows),
        ],
        ['ADRs', integer(input.facts.adrCount)],
        ['CloudWatch alarms', integer(input.facts.ops.alarms.length)],
        [
          'Prod backup retention (days)',
          input.facts.ops.prodBackupRetentionDays == null
            ? 'n/m'
            : integer(input.facts.ops.prodBackupRetentionDays),
        ],
        [
          'Prod Aurora deletion protection',
          input.facts.ops.prodAuroraDeletionProtection ? 'yes' : 'no',
        ],
        ['Versioned buckets', integer(input.facts.ops.versionedBuckets)],
        ['WAF resources', integer(input.facts.ops.wafResources)],
        ['GuardDuty referenced from envs', input.facts.ops.guardDutyInEnvs ? 'yes' : 'no'],
      ],
    ),
  )

  sections.push('')
  sections.push('### CI commands')
  sections.push('')
  sections.push(`PR jobs: ${input.facts.pr.jobs.join(', ') || 'none'}`)
  sections.push('')
  sections.push(`PR commands: ${input.facts.pr.commands.join(', ') || 'none'}`)
  sections.push('')
  sections.push(`Deploy-test commands: ${input.facts.deploy.commands.join(', ') || 'none'}`)
  sections.push('')
  sections.push(`Release commands: ${input.facts.release.commands.join(', ') || 'none'}`)

  sections.push('')
  sections.push('### Findings by log')
  sections.push('')
  sections.push(
    markdownTable(
      ['Log', 'Critical', 'High', 'Medium', 'Low', 'Informational'],
      input.facts.findings.map((log) => [
        log.file,
        integer(log.counts.critical),
        integer(log.counts.high),
        integer(log.counts.medium),
        integer(log.counts.low),
        integer(log.counts.informational),
      ]),
    ),
  )

  sections.push('')
  sections.push('### Guarded routes with no 403 denial test')
  sections.push('')
  if (input.facts.untestedGuardedRoutes.length === 0) {
    sections.push('None.')
  } else {
    sections.push(input.facts.untestedGuardedRoutes.map((route) => `- \`${route}\``).join('\n'))
  }

  sections.push('')
  sections.push('### Ingest evidence (for the judgment dimensions)')
  sections.push('')
  sections.push(
    `Lease modules: ${input.facts.leaseFiles.map((file) => `\`${file}\``).join(', ') || 'none'}`,
  )
  sections.push('')
  sections.push(
    `Files mentioning park, disagreement, byte mismatch, or retry caps: ${input.facts.quarantineFiles.length}`,
  )

  sections.push('')
  sections.push('## Hardening dimensions')
  sections.push('')
  sections.push(
    'Dimensions 6 and 7 stay unscored until a person assigns them. Composite H is omitted until then.',
  )
  sections.push('')
  sections.push(
    markdownTable(
      ['Dimension', 'Mode', 'Score', 'Evidence'],
      input.dimensions.map((dimension) => [
        dimension.title,
        dimension.mode,
        dimension.score == null ? 'n/m' : String(dimension.score),
        dimension.evidence,
      ]),
    ),
  )

  sections.push('')
  sections.push('## Subsystem matrix')
  sections.push('')
  sections.push(
    'Residual risk follows criticality crossed with branch coverage below 40% or any guarded route that lacks a 403 denial test. Infra production lines are Terraform.',
  )
  sections.push('')
  sections.push(
    markdownTable(
      [
        'Subsystem',
        'Criticality',
        'Prod lines',
        'Test files',
        'Line %',
        'Branch %',
        'Denial tests',
        'Routes lacking 403',
        'MySQL suites',
        'Gated',
        'Alarms',
        'Residual',
      ],
      input.subsystems.map((row) => [
        row.wbs,
        row.criticality,
        integer(row.productionLines),
        integer(row.testFiles),
        formatPercent(row.linesPercent),
        formatPercent(row.branchesPercent),
        integer(row.denialTests),
        integer(row.untestedGuardedRoutes.length),
        integer(row.integrationSuites),
        row.coverageGated ? 'yes' : 'no',
        integer(row.alarms.length),
        row.residual.rating,
      ]),
    ),
  )
  sections.push('')
  sections.push('### Residual notes')
  sections.push('')
  for (const row of input.subsystems) {
    const names = row.untestedGuardedRoutes.map((route) => route.split('/').pop()).join(', ')
    const named = names.length > 0 ? ` (${names})` : ''
    sections.push(`- **${row.wbs}** (${row.residual.rating}): ${row.residual.reason}${named}`)
  }
  const unmapped = unmappedProduction(input.sloc.typescriptFiles)
  sections.push('')
  sections.push(
    `Production lines on no subsystem prefix: ${integer(unmapped.lines)}. Largest remaining buckets:`,
  )
  sections.push('')
  for (const bucket of unmapped.top) {
    sections.push(`- \`${bucket.bucket}\`: ${integer(bucket.lines)}`)
  }

  sections.push('')
  sections.push('## Dependency advisories')
  sections.push('')
  if (input.audit == null) {
    sections.push('Not measured. Re-run with `--audit`.')
  } else {
    sections.push('Point-in-time `pnpm audit`. CI does not run this scan.')
    sections.push('')
    sections.push(
      markdownTable(
        ['Severity', 'Count'],
        [
          ['Critical', integer(input.audit.critical)],
          ['High', integer(input.audit.high)],
          ['Moderate', integer(input.audit.moderate)],
          ['Low', integer(input.audit.low)],
          ['Info', integer(input.audit.info)],
        ],
      ),
    )
  }
  sections.push('')
  return sections.join('\n')
}
