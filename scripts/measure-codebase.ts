import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { weightedBranchPercent } from './measure/coverage'
import { parseGitNumstat, summarizeHistory, type HistorySummary } from './measure/history'
import { buildSubsystemRows } from './measure/matrix'
import { runProcess } from './measure/process'
import { renderReport } from './measure/render'
import { collectRepoFacts } from './measure/repoFacts'
import { runCoverage } from './measure/runCoverage'
import {
  DIMENSION_TITLES,
  scoreCi,
  scoreIntegration,
  scoreNegativePath,
  scoreOperations,
  scoreStatic,
  scoreTestDepth,
  type DimensionScore,
} from './measure/score'
import { collectSloc } from './measure/sloc'
import { parseAuditJson, type AuditCounts } from './measure/signals'

type Flags = { coverage: boolean; integration: boolean; audit: boolean }

function parseFlags(argv: string[]): Flags {
  const known = new Set(['--coverage', '--integration', '--audit'])
  for (const arg of argv) {
    if (!known.has(arg)) {
      throw new Error(
        `Unknown argument ${arg}. Expected --coverage, --integration, and/or --audit.`,
      )
    }
  }
  const integration = argv.includes('--integration')
  return {
    coverage: argv.includes('--coverage') || integration,
    integration,
    audit: argv.includes('--audit'),
  }
}

async function git(repoRoot: string, args: string[]): Promise<string> {
  const result = await runProcess('git', args, { cwd: repoRoot, inherit: false })
  if (result.code !== 0) {
    throw new Error(result.stderr.trim() || `git ${args.join(' ')} failed`)
  }
  return result.stdout
}

async function history(repoRoot: string, extra: string[]): Promise<HistorySummary> {
  const text = await git(repoRoot, [
    'log',
    '--no-merges',
    '--numstat',
    `--format=commit %H`,
    ...extra,
  ])
  return summarizeHistory(parseGitNumstat(text))
}

async function auditAdvisories(repoRoot: string): Promise<AuditCounts | null> {
  process.stderr.write('\n[measure] pnpm audit\n')
  const result = await runProcess('pnpm', ['audit', '--json'], { cwd: repoRoot, inherit: false })
  const parsed = parseAuditJson(result.stdout)
  if (parsed == null) {
    process.stderr.write(`[measure] could not parse pnpm audit JSON (exit ${result.code})\n`)
    return null
  }
  return parsed
}

function has(commands: string[], command: string): boolean {
  return commands.includes(command)
}

async function main(): Promise<void> {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
  const flags = parseFlags(process.argv.slice(2))
  if (flags.integration) {
    try {
      await readFile(path.join(repoRoot, 'apps/api/.env.test'), 'utf8')
    } catch {
      throw new Error(
        '--integration requires apps/api/.env.test (copy apps/api/.env.test.example) and a running test MySQL.',
      )
    }
  }
  const measuredOn = new Date().toISOString().slice(0, 10)
  const sha = (await git(repoRoot, ['rev-parse', '--short', 'HEAD'])).trim()
  const headCommitDate = (await git(repoRoot, ['log', '-1', '--format=%cs'])).trim()
  const dirty = (await git(repoRoot, ['status', '--porcelain'])).trim().length > 0

  process.stderr.write('[measure] size and signals\n')
  const [sloc, facts, trailing90, allHistory] = await Promise.all([
    collectSloc(repoRoot),
    collectRepoFacts(repoRoot),
    history(repoRoot, ['--since=90 days ago']),
    history(repoRoot, []),
  ])

  let coverageFiles = null
  let integrationMeasured = false
  if (flags.coverage) {
    const coverage = await runCoverage(repoRoot, { integration: flags.integration })
    coverageFiles = coverage.files
    integrationMeasured = coverage.integrationMeasured
  }

  const audit = flags.audit ? await auditAdvisories(repoRoot) : null
  const weighted = coverageFiles == null ? null : weightedBranchPercent(coverageFiles)
  const commitRatio =
    trailing90.srcCommits >= 10 ? trailing90.testAccompaniedRatio : allHistory.testAccompaniedRatio

  const testDepth = scoreTestDepth({ weightedBranchPercent: weighted, commitRatio })
  const negative = scoreNegativePath({
    guarded: facts.guardedRoutes.length,
    untested: facts.untestedGuardedRoutes.length,
  })
  const integration = scoreIntegration({
    mysqlSuites: facts.mysqlIntegrationFiles.length,
    browserE2e: facts.browserE2e,
    smoke: facts.smoke,
  })
  const dependencyScan = [facts.pr, facts.deploy, facts.release].some((workflow) =>
    ['pnpm audit', 'codeql', 'gitleaks', 'trivy'].some((command) =>
      has(workflow.commands, command),
    ),
  )
  const ci = scoreCi({
    prLint: has(facts.pr.commands, 'pnpm lint'),
    prTypecheck: has(facts.pr.commands, 'pnpm typecheck'),
    prUnit: has(facts.pr.commands, 'pnpm test'),
    prIntegration: has(facts.pr.commands, 'pnpm test:integration'),
    prMigrationLint: has(facts.pr.commands, 'pnpm migration:lint'),
    prTerraform: has(facts.pr.commands, 'terraform validate'),
    deployIntegration: has(facts.deploy.commands, 'pnpm test:integration'),
    dependencyScan,
    coverageGate: facts.coverageGate,
  })
  const staticScore = scoreStatic({
    strict: facts.strict,
    zodSchemaFiles: facts.zodSchemaFiles,
    migrationLintInCi: has(facts.pr.commands, 'pnpm migration:lint'),
    automated: facts.tiers.automated,
    reviewable: facts.tiers.reviewable,
    aspirational: facts.tiers.aspirational,
  })
  const operations = scoreOperations({
    alarms: facts.ops.alarms.length,
    prodBackupRetentionDays: facts.ops.prodBackupRetentionDays,
    prodDeletionProtection: facts.ops.prodAuroraDeletionProtection,
    versionedBuckets: facts.ops.versionedBuckets,
    wafOrGuardDuty: facts.ops.wafResources > 0 || facts.ops.guardDutyInEnvs,
  })

  const dimensions: DimensionScore[] = [
    { id: 'test-depth', title: DIMENSION_TITLES['test-depth'], mode: 'auto', ...testDepth },
    { id: 'negative-path', title: DIMENSION_TITLES['negative-path'], mode: 'auto', ...negative },
    { id: 'integration', title: DIMENSION_TITLES.integration, mode: 'auto', ...integration },
    { id: 'ci', title: DIMENSION_TITLES.ci, mode: 'auto', ...ci },
    { id: 'static', title: DIMENSION_TITLES.static, mode: 'auto', ...staticScore },
    {
      id: 'integrity',
      title: DIMENSION_TITLES.integrity,
      mode: 'judgment',
      score: null,
      evidence: `${facts.leaseFiles.length} lease modules; ${facts.quarantineFiles.length} ingest files mention park, disagreement, byte mismatch, or a retry cap`,
    },
    {
      id: 'security',
      title: DIMENSION_TITLES.security,
      mode: 'judgment',
      score: null,
      evidence: `${facts.auditLogCalls} audit.log calls; ${facts.rateLimitFiles.length} rate-limit modules; CSP disabled ${facts.contentSecurityPolicyDisabled ? 'yes' : 'no'}; open Critical+High ${facts.findings.reduce((total, log) => total + log.counts.critical + log.counts.high, 0)}`,
    },
    { id: 'operations', title: DIMENSION_TITLES.operations, mode: 'auto', ...operations },
  ]

  const subsystems = buildSubsystemRows({
    files: sloc.typescriptFiles,
    terraformLines: sloc.terraformLines,
    coverage: coverageFiles,
    untestedGuardedRoutes: facts.untestedGuardedRoutes,
    denialTestPaths: facts.testsAsserting403,
    integrationFiles: facts.mysqlIntegrationFiles,
    gatedCoveragePaths: facts.gatedCoveragePaths,
    alarmNames: facts.ops.alarms,
  })

  const { typescriptFiles: _files, ...slocPublic } = sloc
  const report = renderReport({
    measuredOn,
    sha,
    headCommitDate,
    dirty,
    sloc,
    facts,
    history: { trailing90, all: allHistory },
    coverageFiles,
    integrationMeasured,
    weightedBranch: weighted,
    dimensions,
    subsystems,
    audit,
  })

  const summary = {
    measuredOn,
    sha,
    headCommitDate,
    dirty,
    sloc: slocPublic,
    history: { trailing90, all: allHistory },
    coverageMeasured: coverageFiles != null,
    integrationMeasured,
    weightedBranchPercent: weighted,
    dimensions,
    subsystems,
    audit,
    untestedGuardedRoutes: facts.untestedGuardedRoutes,
    gatedCoveragePathCount: facts.gatedCoveragePaths.length,
    findings: facts.findings,
    tradeoffRows: facts.tradeoffRows,
    exceptionRows: facts.exceptionRows,
  }

  const outDir = path.join(repoRoot, 'coverage', 'measure')
  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
  await writeFile(path.join(outDir, 'report.md'), report)
  process.stdout.write(report)
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? (error.stack ?? error.message) : String(error)
  process.stderr.write(`[measure] ${message}\n`)
  process.exit(1)
})
