import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { weightedBranchPercent, type FileRollup } from './coverage.js'
import { gitLogSinceArgs, formatUtcSeconds, parseUtcTimestamp } from './historyWindow.js'
import { parseGitNumstat, summarizeHistory, type HistorySummary } from './history.js'
import { buildSubsystemRows } from './matrix.js'
import { methodStamp, sha256Bytes, type MethodStampInput } from './methodStamp.js'
import { runProcess } from './process.js'
import { renderReport } from './render.js'
import { collectRepoFacts, type RepoFacts } from './repoFacts.js'
import { runCoverage, type CoverageRunTarget } from './runCoverage.js'
import {
  DIMENSION_TITLES,
  scoreCi,
  scoreIntegration,
  scoreNegativePath,
  scoreOperations,
  scoreStatic,
  scoreTestDepth,
  type DimensionScore,
} from './score.js'
import { collectSloc, type SlocReport } from './sloc.js'
import { parseAuditJson, type AuditCounts } from './signals.js'
import {
  buildWeeklySnapshot,
  type ValuationOverrides,
  type WeeklyRun,
  type WeeklySnapshot,
} from './weeklySnapshot.js'

export type MeasureFlags = { coverage: boolean; integration: boolean; audit: boolean }

export function parseFlags(argv: string[]): MeasureFlags {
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

async function listCommits(
  repoRoot: string,
  since: string,
  until: string,
): Promise<{ sha: string; committedAt: string }[]> {
  const text = await git(repoRoot, [
    'log',
    '--no-merges',
    `--since=${since}`,
    `--until=${until}`,
    '--format=%H %cI',
  ])
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map((line) => {
      const [sha = '', raw = ''] = line.split(' ')
      return { sha, committedAt: formatUtcSeconds(parseUtcTimestamp(raw)) }
    })
}

async function git(repoRoot: string, args: string[]): Promise<string> {
  const result = await runProcess('git', args, { cwd: repoRoot, inherit: false })
  if (result.code !== 0) throw new Error(result.stderr.trim() || `git ${args.join(' ')} failed`)
  return result.stdout
}

async function gitOptional(repoRoot: string, args: string[]): Promise<string> {
  const result = await runProcess('git', args, { cwd: repoRoot, inherit: false })
  return result.code === 0 ? result.stdout.trim() : ''
}

async function history(repoRoot: string, extra: string[]): Promise<HistorySummary> {
  const text = await git(repoRoot, [
    'log',
    '--no-merges',
    '--numstat',
    '--format=commit %H',
    ...extra,
  ])
  return summarizeHistory(parseGitNumstat(text))
}

async function readHead(
  repoRoot: string,
): Promise<{ sha: string; commitDate: string; dirty: boolean }> {
  const sha = (await git(repoRoot, ['rev-parse', 'HEAD'])).trim()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error('HEAD is not a full commit SHA')
  const commitDate = formatUtcSeconds(
    parseUtcTimestamp((await git(repoRoot, ['log', '-1', '--format=%cI'])).trim()),
  )
  const dirty = (await git(repoRoot, ['status', '--porcelain'])).trim().length > 0
  return { sha, commitDate, dirty }
}

async function buildStamp(repoRoot: string): Promise<{ stamp: string; input: MethodStampInput }> {
  const hash = createHash('sha256')
  for (const name of ['sloc.ts', 'walk.ts', 'coverage.ts', 'score.ts']) {
    try {
      hash.update(await readFile(path.join(repoRoot, 'scripts/measure', name)))
    } catch {
      hash.update('')
    }
  }
  let packageManager = 'unknown'
  try {
    const parsed = JSON.parse(await readFile(path.join(repoRoot, 'package.json'), 'utf8')) as {
      packageManager?: string
    }
    packageManager =
      (parsed.packageManager ?? 'unknown').split('@').pop()?.split('+')[0] ?? 'unknown'
  } catch {
    packageManager = 'unknown'
  }
  let lockfile = ''
  try {
    lockfile = sha256Bytes(await readFile(path.join(repoRoot, 'pnpm-lock.yaml')))
  } catch {
    lockfile = sha256Bytes('')
  }
  const input: MethodStampInput = {
    measureDirCommit: await gitOptional(repoRoot, [
      'log',
      '-1',
      '--format=%H',
      '--',
      'scripts/measure',
    ]),
    driverCommit: await gitOptional(repoRoot, [
      'log',
      '-1',
      '--format=%H',
      '--',
      'scripts/measure-codebase.ts',
    ]),
    scopeRules: hash.digest('hex'),
    node: process.version,
    packageManager,
    lockfile,
  }
  return { stamp: methodStamp(input), input }
}

function has(commands: string[], command: string): boolean {
  return commands.includes(command)
}

function dependencyScan(facts: RepoFacts): boolean {
  return [facts.pr, facts.deploy, facts.release].some((workflow) =>
    ['pnpm audit', 'codeql', 'gitleaks', 'trivy'].some((command) =>
      has(workflow.commands, command),
    ),
  )
}

function autoScores(facts: RepoFacts, weighted: number | null, commitRatio: number | null) {
  return {
    'test-depth': scoreTestDepth({ weightedBranchPercent: weighted, commitRatio }),
    'negative-path': scoreNegativePath({
      guarded: facts.guardedRoutes.length,
      untested: facts.untestedGuardedRoutes.length,
    }),
    integration: scoreIntegration({
      mysqlSuites: facts.mysqlIntegrationFiles.length,
      browserE2e: facts.browserE2e,
      smoke: facts.smoke,
    }),
    ci: scoreCi({
      prLint: has(facts.pr.commands, 'pnpm lint'),
      prTypecheck: has(facts.pr.commands, 'pnpm typecheck'),
      prUnit: has(facts.pr.commands, 'pnpm test'),
      prIntegration: has(facts.pr.commands, 'pnpm test:integration'),
      prMigrationLint: has(facts.pr.commands, 'pnpm migration:lint'),
      prTerraform: has(facts.pr.commands, 'terraform validate'),
      deployIntegration: has(facts.deploy.commands, 'pnpm test:integration'),
      dependencyScan: dependencyScan(facts),
      coverageGate: facts.coverageGate,
    }),
    static: scoreStatic({
      strict: facts.strict,
      zodSchemaFiles: facts.zodSchemaFiles,
      migrationLintInCi: has(facts.pr.commands, 'pnpm migration:lint'),
      automated: facts.tiers.automated,
      reviewable: facts.tiers.reviewable,
      aspirational: facts.tiers.aspirational,
    }),
    operations: scoreOperations({
      alarms: facts.ops.alarms.length,
      prodBackupRetentionDays: facts.ops.prodBackupRetentionDays,
      prodDeletionProtection: facts.ops.prodAuroraDeletionProtection,
      versionedBuckets: facts.ops.versionedBuckets,
      wafOrGuardDuty: facts.ops.wafResources > 0 || facts.ops.guardDutyInEnvs,
    }),
  }
}

function judgmentEvidence(facts: RepoFacts): { integrity: string; security: string } {
  const openHigh = facts.findings.reduce(
    (total, log) => total + log.counts.critical + log.counts.high,
    0,
  )
  return {
    integrity: `${facts.leaseFiles.length} lease modules; ${facts.quarantineFiles.length} ingest files mention park, disagreement, byte mismatch, or a retry cap`,
    security: `${facts.auditLogCalls} audit.log calls; ${facts.rateLimitFiles.length} rate-limit modules; CSP disabled ${facts.contentSecurityPolicyDisabled ? 'yes' : 'no'}; open Critical+High ${openHigh}`,
  }
}

function scoreDimensions(
  facts: RepoFacts,
  weighted: number | null,
  commitRatio: number | null,
): DimensionScore[] {
  const scored = autoScores(facts, weighted, commitRatio)
  const judgment = judgmentEvidence(facts)
  return [
    {
      id: 'test-depth',
      title: DIMENSION_TITLES['test-depth'],
      mode: 'auto',
      ...scored['test-depth'],
    },
    {
      id: 'negative-path',
      title: DIMENSION_TITLES['negative-path'],
      mode: 'auto',
      ...scored['negative-path'],
    },
    { id: 'integration', title: DIMENSION_TITLES.integration, mode: 'auto', ...scored.integration },
    { id: 'ci', title: DIMENSION_TITLES.ci, mode: 'auto', ...scored.ci },
    { id: 'static', title: DIMENSION_TITLES.static, mode: 'auto', ...scored.static },
    {
      id: 'integrity',
      title: DIMENSION_TITLES.integrity,
      mode: 'judgment',
      score: null,
      evidence: judgment.integrity,
    },
    {
      id: 'security',
      title: DIMENSION_TITLES.security,
      mode: 'judgment',
      score: null,
      evidence: judgment.security,
    },
    { id: 'operations', title: DIMENSION_TITLES.operations, mode: 'auto', ...scored.operations },
  ]
}

async function loadOverrides(repoRoot: string): Promise<ValuationOverrides> {
  const text = await readFile(path.join(repoRoot, 'scripts/valuation-overrides.json'), 'utf8')
  return JSON.parse(text) as ValuationOverrides
}

function runMetadata(env: NodeJS.ProcessEnv, commitDate: string): WeeklyRun {
  return {
    id: env.VALUATION_RUN_ID ?? '0',
    startedAt: env.VALUATION_RUN_STARTED_AT ?? commitDate,
    endedAt: env.VALUATION_RUN_ENDED_AT ?? commitDate,
    runnerLabel: 'ubuntu-24.04',
  }
}

export async function runMeasure(options: {
  repoRoot: string
  argv: string[]
  env?: NodeJS.ProcessEnv
  coverageTargets?: CoverageRunTarget[]
  absoluteTargets?: boolean
  processCwd?: string
  write?: boolean
}): Promise<{ report: string; snapshot: WeeklySnapshot; summary: unknown }> {
  const env = options.env ?? process.env
  const flags = parseFlags(options.argv)
  const head = await readHead(options.repoRoot)
  const window = gitLogSinceArgs(head.commitDate)
  process.stderr.write('[measure] size and signals\n')
  const sloc = await collectSloc(options.repoRoot)
  const facts = await collectRepoFacts(options.repoRoot)
  const trailing90 = await history(options.repoRoot, [
    `--since=${window.since}`,
    `--until=${window.until}`,
  ])
  const allHistory = await history(options.repoRoot, [])
  const stamp = await buildStamp(options.repoRoot)
  const commits = await listCommits(options.repoRoot, window.since, window.until)
  const coverage = await measureCoverage(options.repoRoot, flags, env, options)
  const audit = flags.audit ? await auditAdvisories(options.repoRoot) : null
  const weighted = coverage.files == null ? null : weightedBranchPercent(coverage.files)
  const commitRatio =
    trailing90.srcCommits >= 10 ? trailing90.testAccompaniedRatio : allHistory.testAccompaniedRatio
  const dimensions = scoreDimensions(facts, weighted, commitRatio)
  return finishMeasure({
    options,
    env,
    head,
    sloc,
    facts,
    trailing90,
    allHistory,
    stamp,
    commits,
    coverage,
    audit,
    weighted,
    dimensions,
  })
}

async function finishMeasure(input: {
  options: { repoRoot: string; write?: boolean }
  env: NodeJS.ProcessEnv
  head: { sha: string; commitDate: string; dirty: boolean }
  sloc: SlocReport
  facts: RepoFacts
  trailing90: HistorySummary
  allHistory: HistorySummary
  stamp: { stamp: string; input: MethodStampInput }
  commits: { sha: string; committedAt: string }[]
  coverage: { files: FileRollup[] | null; integrationMeasured: boolean }
  audit: AuditCounts | null
  weighted: number | null
  dimensions: DimensionScore[]
}): Promise<{ report: string; snapshot: WeeklySnapshot; summary: unknown }> {
  const report = renderMeasuredReport({
    head: input.head,
    sloc: input.sloc,
    facts: input.facts,
    trailing90: input.trailing90,
    allHistory: input.allHistory,
    coverageFiles: input.coverage.files,
    integrationMeasured: input.coverage.integrationMeasured,
    weighted: input.weighted,
    dimensions: input.dimensions,
    audit: input.audit,
  })
  const snapshot = buildWeeklySnapshot({
    commitSha: input.head.sha,
    commitDate: input.head.commitDate,
    dirty: input.head.dirty,
    methodStamp: input.stamp.stamp,
    methodStampInputs: input.stamp.input,
    commits: input.commits,
    run: runMetadata(input.env, input.head.commitDate),
    sloc: input.sloc,
    coverageFiles: input.coverage.files,
    dimensions: input.dimensions,
    overrides: await loadOverrides(input.options.repoRoot),
    audit: input.audit,
  })
  const summary = measuredSummary({
    head: input.head,
    sloc: input.sloc,
    trailing90: input.trailing90,
    allHistory: input.allHistory,
    coverageFiles: input.coverage.files,
    integrationMeasured: input.coverage.integrationMeasured,
    weighted: input.weighted,
    dimensions: input.dimensions,
    facts: input.facts,
    audit: input.audit,
  })
  if (input.options.write !== false) {
    await writeMeasureOutput(input.options.repoRoot, report, summary, snapshot)
  }
  return { report, snapshot, summary }
}

async function measureCoverage(
  repoRoot: string,
  flags: MeasureFlags,
  env: NodeJS.ProcessEnv,
  options: {
    coverageTargets?: CoverageRunTarget[]
    absoluteTargets?: boolean
    processCwd?: string
  },
): Promise<{ files: FileRollup[] | null; integrationMeasured: boolean }> {
  if (!flags.coverage) return { files: null, integrationMeasured: false }
  if (flags.integration) {
    try {
      await readFile(path.join(repoRoot, 'apps/api/.env.test'), 'utf8')
    } catch {
      throw new Error(
        '--integration requires apps/api/.env.test (copy apps/api/.env.test.example) and a running test MySQL.',
      )
    }
  }
  return runCoverage(repoRoot, {
    integration: flags.integration,
    env,
    targets: options.coverageTargets,
    absoluteTargets: options.absoluteTargets,
    processCwd: options.processCwd,
  })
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

function renderMeasuredReport(input: {
  head: { sha: string; commitDate: string; dirty: boolean }
  sloc: SlocReport
  facts: RepoFacts
  trailing90: HistorySummary
  allHistory: HistorySummary
  coverageFiles: FileRollup[] | null
  integrationMeasured: boolean
  weighted: number | null
  dimensions: DimensionScore[]
  audit: AuditCounts | null
}): string {
  const subsystems = buildSubsystemRows({
    files: input.sloc.typescriptFiles,
    terraformLines: input.sloc.terraformLines,
    coverage: input.coverageFiles,
    untestedGuardedRoutes: input.facts.untestedGuardedRoutes,
    denialTestPaths: input.facts.testsAsserting403,
    integrationFiles: input.facts.mysqlIntegrationFiles,
    gatedCoveragePaths: input.facts.gatedCoveragePaths,
    alarmNames: input.facts.ops.alarms,
  })
  return renderReport({
    measuredOn: input.head.commitDate.slice(0, 10),
    sha: input.head.sha,
    headCommitDate: input.head.commitDate.slice(0, 10),
    dirty: input.head.dirty,
    sloc: input.sloc,
    facts: input.facts,
    history: { trailing90: input.trailing90, all: input.allHistory },
    coverageFiles: input.coverageFiles,
    integrationMeasured: input.integrationMeasured,
    weightedBranch: input.weighted,
    dimensions: input.dimensions,
    subsystems,
    audit: input.audit,
  })
}

function measuredSummary(input: {
  head: { sha: string; commitDate: string; dirty: boolean }
  sloc: SlocReport
  trailing90: HistorySummary
  allHistory: HistorySummary
  coverageFiles: FileRollup[] | null
  integrationMeasured: boolean
  weighted: number | null
  dimensions: DimensionScore[]
  facts: RepoFacts
  audit: AuditCounts | null
}): unknown {
  const { typescriptFiles: _files, ...slocPublic } = input.sloc
  return {
    measuredOn: input.head.commitDate.slice(0, 10),
    sha: input.head.sha,
    headCommitDate: input.head.commitDate.slice(0, 10),
    dirty: input.head.dirty,
    sloc: slocPublic,
    history: { trailing90: input.trailing90, all: input.allHistory },
    coverageMeasured: input.coverageFiles != null,
    integrationMeasured: input.integrationMeasured,
    weightedBranchPercent: input.weighted,
    dimensions: input.dimensions,
    audit: input.audit,
    untestedGuardedRoutes: input.facts.untestedGuardedRoutes,
    gatedCoveragePathCount: input.facts.gatedCoveragePaths.length,
    findings: input.facts.findings,
    tradeoffRows: input.facts.tradeoffRows,
    exceptionRows: input.facts.exceptionRows,
  }
}

async function writeMeasureOutput(
  repoRoot: string,
  report: string,
  summary: unknown,
  snapshot: WeeklySnapshot,
): Promise<void> {
  const outDir = path.join(repoRoot, 'coverage', 'measure')
  await mkdir(outDir, { recursive: true })
  await writeFile(path.join(outDir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`)
  await writeFile(path.join(outDir, 'report.md'), report)
  await writeFile(
    path.join(outDir, 'weekly-snapshot.json'),
    `${JSON.stringify(snapshot, null, 2)}\n`,
  )
  process.stdout.write(report)
}
