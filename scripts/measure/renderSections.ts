import { unmappedProduction, type SubsystemRow } from './matrix.js'
import type { RepoFacts } from './repoFacts.js'
import type { DimensionScore } from './score.js'
import type { SlocReport } from './sloc.js'
import type { AuditCounts } from './signals.js'
import {
  formatPercent,
  historyBlock,
  integer,
  markdownTable,
  packageCoverage,
  type ReportInput,
} from './render.js'

function heading(input: ReportInput): string {
  const lines = [
    '# Codebase measurement',
    '',
    `Measured on ${input.measuredOn} (UTC). HEAD \`${input.sha}\` committed ${input.headCommitDate}.`,
  ]
  if (input.dirty) {
    lines.push(
      '',
      'The worktree has uncommitted changes, so these counts include files that are not in that commit.',
    )
  }
  return lines.join('\n')
}

function sizeSection(sloc: SlocReport): string {
  return [
    '',
    '## Size',
    '',
    markdownTable(
      ['Metric', 'Value'],
      [
        ['Total TypeScript / TSX lines', integer(sloc.totalLines)],
        ['Production lines', integer(sloc.productionLines)],
        ['Test lines', integer(sloc.testLines)],
        ['Test-to-code ratio', formatPercent(sloc.testRatio == null ? null : sloc.testRatio * 100)],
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
    '',
    '### By area',
    '',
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
    '',
    '### Domain-specific production lines',
    '',
    markdownTable(
      ['Area', 'Lines'],
      sloc.domainLines.map((area) => [area.area, integer(area.lines)]),
    ),
  ].join('\n')
}

function coverageSection(input: ReportInput): string {
  const lines = ['', '## Coverage', '']
  if (input.coverageFiles == null) {
    lines.push('Not measured. Re-run with `--coverage`.')
    return lines.join('\n')
  }
  lines.push(
    input.integrationMeasured
      ? 'Unit coverage for every package below. API totals merge the MySQL integration run.'
      : 'Unit coverage only. Integration coverage was not measured.',
    '',
    `Weighted branch coverage (services and CDR at 70%): ${formatPercent(input.weightedBranch)}`,
    '',
    markdownTable(
      ['Package', 'Files measured', 'Line %', 'Branch %'],
      packageCoverage(input.coverageFiles).map((pkg) => [
        pkg.id,
        integer(pkg.files),
        formatPercent(pkg.linesPercent),
        formatPercent(pkg.branchesPercent),
      ]),
    ),
  )
  return lines.join('\n')
}

function disciplineSection(input: ReportInput): string {
  return [
    '',
    '## Discipline over time',
    '',
    'Merges are excluded. A production-src commit changes a non-test `.ts` or `.tsx` file under `src/`.',
    '',
    historyBlock('Trailing 90 days', input.history.trailing90),
    '',
    historyBlock('All history', input.history.all),
  ].join('\n')
}

function signalRows(facts: RepoFacts, openHigh: number): string[][] {
  return [
    ['Guarded route modules', integer(facts.guardedRoutes.length)],
    ['Guarded routes with no 403 denial test', integer(facts.untestedGuardedRoutes.length)],
    ['Test files asserting 403', integer(facts.testsAsserting403.length)],
    ['MySQL integration files', integer(facts.mysqlIntegrationFiles.length)],
    ['Browser end-to-end config', facts.browserE2e ? 'yes' : 'no'],
    ['Post-deploy smoke script', facts.smoke ? 'yes' : 'no'],
    ['Coverage gate', facts.coverageGate],
    ['Files named by a coverage gate', integer(facts.gatedCoveragePaths.length)],
    ['TypeScript strict', facts.strict ? 'yes' : 'no'],
    ['Zod schema files', integer(facts.zodSchemaFiles)],
    [
      'Charter tiers (automated / reviewable / aspirational)',
      `${facts.tiers.automated} / ${facts.tiers.reviewable} / ${facts.tiers.aspirational}`,
    ],
    ['audit.log( call sites', integer(facts.auditLogCalls)],
    ['Rate-limit modules', integer(facts.rateLimitFiles.length)],
    ['CSP disabled in Helmet', facts.contentSecurityPolicyDisabled ? 'yes' : 'no'],
    ['Open Critical + High findings', integer(openHigh)],
    ['Accepted tradeoff rows', facts.tradeoffRows == null ? 'n/m' : integer(facts.tradeoffRows)],
    ['R8 exception rows', facts.exceptionRows == null ? 'n/m' : integer(facts.exceptionRows)],
    ['ADRs', integer(facts.adrCount)],
    ['CloudWatch alarms', integer(facts.ops.alarms.length)],
    [
      'Prod backup retention (days)',
      facts.ops.prodBackupRetentionDays == null
        ? 'n/m'
        : integer(facts.ops.prodBackupRetentionDays),
    ],
    ['Prod Aurora deletion protection', facts.ops.prodAuroraDeletionProtection ? 'yes' : 'no'],
    ['Versioned buckets', integer(facts.ops.versionedBuckets)],
    ['WAF resources', integer(facts.ops.wafResources)],
    ['GuardDuty referenced from envs', facts.ops.guardDutyInEnvs ? 'yes' : 'no'],
  ]
}

function signalsSection(facts: RepoFacts): string {
  const openHigh = facts.findings.reduce(
    (total, log) => total + log.counts.critical + log.counts.high,
    0,
  )
  return [
    '',
    '## Validation signals',
    '',
    markdownTable(['Signal', 'Value'], signalRows(facts, openHigh)),
  ].join('\n')
}

function ciSection(facts: RepoFacts): string {
  return [
    '',
    '### CI commands',
    '',
    `PR jobs: ${facts.pr.jobs.join(', ') || 'none'}`,
    '',
    `PR commands: ${facts.pr.commands.join(', ') || 'none'}`,
    '',
    `Deploy-test commands: ${facts.deploy.commands.join(', ') || 'none'}`,
    '',
    `Release commands: ${facts.release.commands.join(', ') || 'none'}`,
  ].join('\n')
}

function findingsSection(facts: RepoFacts): string {
  return [
    '',
    '### Findings by log',
    '',
    markdownTable(
      ['Log', 'Critical', 'High', 'Medium', 'Low', 'Informational'],
      facts.findings.map((log) => [
        log.file,
        integer(log.counts.critical),
        integer(log.counts.high),
        integer(log.counts.medium),
        integer(log.counts.low),
        integer(log.counts.informational),
      ]),
    ),
  ].join('\n')
}

function routesSection(facts: RepoFacts): string {
  const body =
    facts.untestedGuardedRoutes.length === 0
      ? 'None.'
      : facts.untestedGuardedRoutes.map((route) => `- \`${route}\``).join('\n')
  return ['', '### Guarded routes with no 403 denial test', '', body].join('\n')
}

function ingestSection(facts: RepoFacts): string {
  return [
    '',
    '### Ingest evidence (for the judgment dimensions)',
    '',
    `Lease modules: ${facts.leaseFiles.map((file) => `\`${file}\``).join(', ') || 'none'}`,
    '',
    `Files mentioning park, disagreement, byte mismatch, or retry caps: ${facts.quarantineFiles.length}`,
  ].join('\n')
}

function dimensionsSection(dimensions: DimensionScore[]): string {
  return [
    '',
    '## Hardening dimensions',
    '',
    'Dimensions 6 and 7 stay unscored until a person assigns them. Composite H is omitted until then.',
    '',
    markdownTable(
      ['Dimension', 'Mode', 'Score', 'Evidence'],
      dimensions.map((dimension) => [
        dimension.title,
        dimension.mode,
        dimension.score == null ? 'n/m' : String(dimension.score),
        dimension.evidence,
      ]),
    ),
  ].join('\n')
}

function subsystemTable(subsystems: SubsystemRow[]): string {
  return markdownTable(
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
    subsystems.map((row) => [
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
  )
}

function residualNotes(input: ReportInput): string {
  const notes = input.subsystems.map((row) => {
    const names = row.untestedGuardedRoutes.map((route) => route.split('/').pop()).join(', ')
    const named = names.length > 0 ? ` (${names})` : ''
    return `- **${row.wbs}** (${row.residual.rating}): ${row.residual.reason}${named}`
  })
  const unmapped = unmappedProduction(input.sloc.typescriptFiles)
  const buckets = unmapped.top.map((bucket) => `- \`${bucket.bucket}\`: ${integer(bucket.lines)}`)
  return [
    '',
    '### Residual notes',
    '',
    ...notes,
    '',
    `Production lines on no subsystem prefix: ${integer(unmapped.lines)}. Largest remaining buckets:`,
    '',
    ...buckets,
  ].join('\n')
}

function subsystemSection(input: ReportInput): string {
  return [
    '',
    '## Subsystem matrix',
    '',
    'Residual risk follows criticality crossed with branch coverage below 40% or any guarded route that lacks a 403 denial test. Infra production lines are Terraform.',
    '',
    subsystemTable(input.subsystems),
    residualNotes(input),
  ].join('\n')
}

function auditSection(audit: AuditCounts | null): string {
  const lines = ['', '## Dependency advisories', '']
  if (audit == null) {
    lines.push('Not measured. Re-run with `--audit`.')
  } else {
    lines.push(
      'Point-in-time `pnpm audit`. CI does not run this scan.',
      '',
      markdownTable(
        ['Severity', 'Count'],
        [
          ['Critical', integer(audit.critical)],
          ['High', integer(audit.high)],
          ['Moderate', integer(audit.moderate)],
          ['Low', integer(audit.low)],
          ['Info', integer(audit.info)],
        ],
      ),
    )
  }
  return lines.join('\n')
}

export function renderReport(input: ReportInput): string {
  return [
    heading(input),
    sizeSection(input.sloc),
    coverageSection(input),
    disciplineSection(input),
    signalsSection(input.facts),
    ciSection(input.facts),
    findingsSection(input.facts),
    routesSection(input.facts),
    ingestSection(input.facts),
    dimensionsSection(input.dimensions),
    subsystemSection(input),
    auditSection(input.audit),
    '',
  ].join('\n')
}
