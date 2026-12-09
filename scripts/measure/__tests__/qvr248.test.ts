import { execFile } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { promisify } from 'node:util'
import { describe, expect, it } from 'vitest'
import { packageIdFor } from '../coverage.js'
import { assertDisposableDatabase, coverageChildEnv } from '../coverageEnv.js'
import { summarizeHistory, type HistorySummary } from '../history.js'
import { gitLogSinceArgs } from '../historyWindow.js'
import { canonicalJson, methodStamp, sha256Bytes, type MethodStampInput } from '../methodStamp.js'
import { renderReport } from '../render.js'
import { collectRepoFacts, type RepoFacts } from '../repoFacts.js'
import { formatRounded, roundHalfEven } from '../roundHalfEven.js'
import { collectSloc, type SlocReport } from '../sloc.js'
import { parseWorkflow } from '../signals.js'
import { scoreCi, type DimensionScore } from '../score.js'
import { buildTrendCsv, renderTrendCsv, type TrendRow } from '../trendCsv.js'
import { renderTrendReport } from '../trendReport.js'
import { walkFiles } from '../walk.js'
import { buildWeeklySnapshot, snapshotForCompare, type WeeklySnapshot } from '../weeklySnapshot.js'
import { runMeasure } from '../runMeasure.js'

const exec = promisify(execFile)
const repoRoot = path.resolve(import.meta.dirname, '../../..')
const SHA = 'a'.repeat(40)
const SHA_B = 'b'.repeat(40)
const DATE = '2026-11-23T09:00:00Z'
const DATE_B = '2026-11-30T09:00:00Z'

const stampInput: MethodStampInput = {
  measureDirCommit: 'a'.repeat(40),
  driverCommit: 'b'.repeat(40),
  scopeRules: 'deadbeef',
  node: 'v24.11.1',
  packageManager: '11.1.1',
  lockfile: 'abc',
}
const STAMP = '521bcf7ed934f33e522f81527d6281699a89eba7e2bfca9d5f5979ee96d14b4f'

function sloc(): SlocReport {
  return {
    totalFiles: 3,
    totalLines: 10,
    testFiles: 0,
    testLines: 0,
    productionLines: 10,
    testRatio: 0,
    areas: [],
    cognitoAndBranding: { area: 'brand', files: 0, lines: 0 },
    entities: 0,
    migrations: 0,
    routeFiles: 0,
    routeModules: 0,
    serviceFiles: 1,
    componentFiles: 0,
    reactComponents: 0,
    terraformLines: 0,
    domainLines: [],
    typescriptFiles: [{ path: 'apps/api/src/a.ts', lines: 10, test: false }],
  }
}

function dimensions(): DimensionScore[] {
  const ids = [
    'test-depth',
    'negative-path',
    'integration',
    'ci',
    'static',
    'integrity',
    'security',
    'operations',
  ] as const
  return ids.map((id) => ({
    id,
    title: id,
    mode: id === 'integrity' || id === 'security' ? 'judgment' : 'auto',
    score: 2,
    evidence: 'evidence',
  }))
}

function snapshot(overrides?: Partial<WeeklySnapshot>): WeeklySnapshot {
  const base = buildWeeklySnapshot({
    commitSha: SHA,
    commitDate: DATE,
    dirty: false,
    methodStamp: methodStamp(stampInput),
    methodStampInputs: stampInput,
    commits: [{ sha: SHA, committedAt: DATE }],
    run: { id: '4242', startedAt: DATE, endedAt: DATE, runnerLabel: 'ubuntu-24.04' },
    sloc: sloc(),
    coverageFiles: null,
    dimensions: dimensions(),
    overrides: {
      integrity: 2,
      security: 1,
      rebuildEffortLow: 93,
      rebuildEffortHigh: 130,
      rebuildUsdLow: 3700000,
      rebuildUsdHigh: 5100000,
    },
    audit: { critical: 424242, note: 'AWS_SECRET_ACCESS_KEY /Users/someone/quiver' },
  })
  return { ...base, ...overrides }
}

describe('QVR-248-R1-window', () => {
  it('anchors the git window to the committer timestamp', () => {
    expect(gitLogSinceArgs('2026-11-23T09:00:00Z')).toEqual({
      since: '2026-08-25T09:00:00Z',
      until: '2026-11-23T09:00:01Z',
    })
  })
})

describe('QVR-248-AC1b', () => {
  it('hashes the known method-stamp vector and marks a new baseline', () => {
    expect(canonicalJson(stampInput)).toBe(
      `{"driverCommit":"${'b'.repeat(40)}","lockfile":"abc","measureDirCommit":"${'a'.repeat(40)}","node":"v24.11.1","packageManager":"11.1.1","scopeRules":"deadbeef"}`,
    )
    expect(methodStamp(stampInput)).toBe(STAMP)
    expect(canonicalJson([{ b: 1, a: 2 }])).toBe('[{"a":2,"b":1}]')
    const changed = { ...stampInput, node: 'v24.22.3' }
    expect(methodStamp(changed)).not.toBe(STAMP)
    const first = snapshot()
    const second = snapshot({
      commitSha: SHA_B,
      commitDate: DATE_B,
      methodStamp: methodStamp(changed),
      methodStampInputs: changed,
    })
    expect(renderTrendReport({ snapshots: [first], commits: [] })).not.toContain('New baseline')
    expect(renderTrendReport({ snapshots: [first, second], commits: [] })).toContain('New baseline')
    const same = snapshot({ commitSha: SHA_B, commitDate: DATE_B })
    expect(renderTrendReport({ snapshots: [first, same], commits: [] })).not.toContain(
      'New baseline',
    )
  })
})

describe('QVR-248-AC1-audit', () => {
  it('drops advisory counts from the weekly snapshot', () => {
    const left = snapshot()
    const right = buildWeeklySnapshot({
      commitSha: SHA,
      commitDate: DATE,
      dirty: false,
      methodStamp: STAMP,
      methodStampInputs: stampInput,
      run: { id: '4242', startedAt: DATE, endedAt: DATE, runnerLabel: 'ubuntu-24.04' },
      sloc: sloc(),
      coverageFiles: null,
      dimensions: dimensions(),
      overrides: {
        integrity: 2,
        security: 1,
        rebuildEffortLow: 93,
        rebuildEffortHigh: 130,
        rebuildUsdLow: 3700000,
        rebuildUsdHigh: 5100000,
      },
      audit: { critical: 1 },
    })
    expect(JSON.stringify(left)).toBe(JSON.stringify({ ...right, commits: left.commits }))
    const csv = buildTrendCsv([left])
    expect(csv).toContain('hardening_advisories,total,all,,points,not_measured_weekly')
    expect(csv).not.toContain('424242')
  })
})

describe('QVR-248-AC4', () => {
  it('byte-matches the trend fixture and rejects a bad row', () => {
    const csv = buildTrendCsv([snapshot(), snapshot({ commitSha: SHA_B, commitDate: DATE_B })])
    expect(csv).toContain('test_share,domain,')
    const fixture = path.join(import.meta.dirname, 'fixtures/valuation-trend.csv')
    expect(csv).toBe(readFileSync(fixture, 'utf8'))
    expect(formatRounded(1.005)).toBe('1.00')
    expect(formatRounded(1.015)).toBe('1.02')
    expect(formatRounded(10)).toBe('10')
    expect(roundHalfEven(1.015)).toBe(1.02)
    expect(formatRounded(-1.005)).toBe('-1.00')
    expect(sha256Bytes('abc')).toHaveLength(64)
    expect(sha256Bytes(Buffer.from('abc'))).toBe(sha256Bytes('abc'))
    expect(() => gitLogSinceArgs('2026-13-40T00:00:00Z')).toThrow(/commit date/)
    expect(
      coverageChildEnv(
        { PATH: '/bin' },
        { sourceConfig: '/c', reportsDirectory: '/r', packageRoot: '/p', include: 'src/**' },
        {
          DB_HOST: '127.0.0.1',
          DB_PORT: '',
          DB_USER: 'root',
          DB_PASSWORD: 'root',
          DB_NAME: 'quiver_integration',
          QUIVER_INTEGRATION_DB: '1',
        },
      ).DB_HOST,
    ).toBe('127.0.0.1')
    const row = (patch: Partial<TrendRow>): TrendRow => ({
      commitSha: SHA,
      commitDate: DATE,
      runId: '4242',
      methodStamp: STAMP,
      metric: 'sloc_prod',
      scopeKind: 'total',
      scope: 'all',
      value: '10',
      unit: 'lines',
      valueSource: 'measured',
      ...patch,
    })
    expect(() => renderTrendCsv([row({ unit: 'files' })])).toThrow(/unit/)
    expect(() => renderTrendCsv([row({ commitDate: '2026-11-23' })])).toThrow(/commit_date/)
    expect(() => renderTrendCsv([row({ commitSha: 'abc' })])).toThrow(/commit_sha/)
    expect(() => renderTrendCsv([row({}), row({})])).toThrow(/duplicate/)
    const advisory = row({
      metric: 'hardening_advisories',
      value: '4',
      unit: 'points',
      valueSource: 'not_measured_weekly',
    })
    expect(() => renderTrendCsv([advisory])).toThrow(/empty value/)
  })

  it('sorts a later commit ahead of an earlier one that was supplied first', () => {
    const later = snapshot({ commitSha: SHA_B, commitDate: DATE_B })
    const csv = buildTrendCsv([later, snapshot()])
    const dates = csv
      .trim()
      .split('\n')
      .slice(1)
      .map((line) => line.split(',')[1])
    const firstLater = dates.indexOf(DATE_B)
    expect(dates.indexOf(DATE)).toBeGreaterThanOrEqual(0)
    expect(dates.indexOf(DATE)).toBeLessThan(firstLater)
  })
})

describe('QVR-248 coverage rows', () => {
  it('emits coverage percents and a null weekly total when a dimension is missing', () => {
    const covered = snapshot()
    covered.coverage = {
      linesPercent: 50,
      branchesPercent: 25,
      packages: [
        { id: 'api', linesPercent: 40.5, branchesPercent: null },
        { id: 'web', linesPercent: null, branchesPercent: 10 },
        { id: 'apex', linesPercent: null, branchesPercent: null },
      ],
    }
    covered.sloc.domains = [{ name: 'a,b', prod: 1, test: 0 }]
    const csv = buildTrendCsv([covered])
    expect(csv).toContain('coverage_lines,total,all,50,percent,measured')
    expect(csv).toContain('coverage_branches,package,web,10,percent,measured')
    expect(csv).toContain('"a,b"')
    const partial = buildWeeklySnapshot({
      commitSha: SHA,
      commitDate: DATE,
      dirty: false,
      methodStamp: STAMP,
      methodStampInputs: stampInput,
      run: { id: '4242', startedAt: DATE, endedAt: DATE, runnerLabel: 'ubuntu-24.04' },
      sloc: sloc(),
      coverageFiles: [
        {
          path: 'apps/api/src/a.ts',
          linesTotal: 0,
          linesCovered: 0,
          branchesTotal: 0,
          branchesCovered: 0,
        },
      ],
      dimensions: dimensions().slice(0, 7),
      overrides: {
        integrity: 2,
        security: 1,
        rebuildEffortLow: 93,
        rebuildEffortHigh: 130,
        rebuildUsdLow: 3700000,
        rebuildUsdHigh: 5100000,
      },
    })
    expect(partial.coverage?.linesPercent).toBeNull()
    expect(partial.hardeningTotalWeekly).toBeNull()
    const tied = snapshot({ commitSha: SHA_B })
    renderTrendReport({ snapshots: [tied, snapshot()], commits: [] })
    expect(partial.hardeningTotalWeekly).toBeNull()
  })
})

describe('QVR-248-AC4-unit', () => {
  it('uses count for file_count and entity_count', () => {
    const csv = buildTrendCsv([snapshot()])
    expect(csv).toContain(`${SHA},${DATE},4242,${STAMP},file_count,total,all,3,count,measured`)
    expect(csv).toContain(`${SHA},${DATE},4242,${STAMP},entity_count,total,all,0,count,measured`)
    expect(csv).not.toContain(',files,')
  })
})

describe('QVR-248-AC4-replace', () => {
  it('replaces one SHA and leaves the other byte-identical', () => {
    const kept = snapshot()
    const replaced = snapshot({
      sloc: { ...kept.sloc, prod: 12 },
    })
    const before = buildTrendCsv([kept, snapshot({ commitSha: SHA_B, commitDate: DATE_B })])
    const after = buildTrendCsv([replaced, snapshot({ commitSha: SHA_B, commitDate: DATE_B })])
    const rows = (csv: string, sha: string) =>
      csv
        .trim()
        .split('\n')
        .filter((line) => line.startsWith(sha))
    expect(rows(after, SHA_B).join('\n')).toBe(rows(before, SHA_B).join('\n'))
    expect(rows(after, SHA).filter((line) => line.includes(',sloc_prod,total,'))).toHaveLength(1)
  })
})

describe('QVR-248-AC4-report and QVR-248-RD248P-1', () => {
  it('deltas measured rows and refuses a delta on a hand-set row', () => {
    const first = snapshot()
    const moved = snapshot({
      commitSha: SHA_B,
      commitDate: DATE_B,
      sloc: { ...first.sloc, prod: 12 },
      rebuild: { ...first.rebuild, usdLow: 3800000 },
      hardening: first.hardening.map((dimension) =>
        dimension.id === 'integrity' ? { ...dimension, score: 3 } : dimension,
      ),
    })
    const report = renderTrendReport({
      snapshots: [first, moved],
      commits: [{ sha: SHA_B, committedAt: DATE_B, subject: 'SECRET_SUBJECT' }],
    })
    expect(report).toContain('sloc_prod total all 12 +2')
    expect(report).toContain('hand-set')
    expect(report).toContain('Hand-set value changed')
    expect(report).not.toContain('+100000')
    expect(report).not.toContain('SECRET_SUBJECT')
    expect(report).toContain(SHA_B)
    expect(report).toContain(DATE_B)
    const handLine = report.split('\n').find((line) => line.startsWith('rebuild_usd_low'))
    expect(handLine).toContain('hand-set')
    expect(handLine).not.toContain('measured')
    expect(handLine).not.toMatch(/\+[0-9]/)
  })
})

describe('QVR-248-AC5', () => {
  it('keeps paths, secrets, urls, and advisory counts out of the published text', () => {
    const snap = snapshot()
    const json = JSON.stringify(snap)
    const csv = buildTrendCsv([snap])
    const report = renderTrendReport({
      snapshots: [snap],
      commits: [{ sha: SHA, committedAt: DATE }],
    })
    for (const text of [json, csv, report]) {
      expect(text).not.toContain('/Users/someone/quiver')
      expect(text).not.toContain('AWS_SECRET_ACCESS_KEY')
      expect(text).not.toContain('424242')
      expect(text).not.toContain('https://')
      expect(text).not.toContain('github.com')
    }
    expect(json).not.toContain('"url"')
    expect(snap.run.id).toBe('4242')
    expect(snap.run.runnerLabel).toBe('ubuntu-24.04')
    const workflow = readFileSync(path.join(repoRoot, '.github/workflows/valuation.yml'), 'utf8')
    expect(workflow).not.toContain('runner.name')
    const coverage = readFileSync(path.join(repoRoot, 'scripts/measure/runCoverage.ts'), 'utf8')
    expect(coverage).not.toContain('database name "')
    expect(() => assertDisposableDatabase('prod')).toThrow(/DB_NAME must contain/)
    try {
      assertDisposableDatabase('prod-secret-db')
    } catch (error) {
      expect(error instanceof Error ? error.message : '').not.toContain('prod-secret-db')
    }
    const measureStep = workflow.slice(
      workflow.indexOf('name: Measure'),
      workflow.indexOf('name: Record the run end'),
    )
    expect(measureStep).toContain('pnpm measure --coverage --integration')
    expect(measureStep).not.toContain('server_url')
    expect(workflow).toContain(
      '${{ github.server_url }}/${{ github.repository }}/actions/runs/${{ github.run_id }}',
    )
  })
})

describe('QVR-248-AC2', () => {
  it('reads the real pull-request workflow as unit and integration, scoring 2', () => {
    const yaml = readFileSync(path.join(repoRoot, '.github/workflows/ci-pr.yml'), 'utf8')
    const facts = parseWorkflow(yaml)
    expect(facts.commands).toContain('pnpm test')
    expect(facts.commands).toContain('pnpm test:integration')
    const score = scoreCi({
      prLint: facts.commands.includes('pnpm lint'),
      prTypecheck: facts.commands.includes('pnpm typecheck'),
      prUnit: facts.commands.includes('pnpm test'),
      prIntegration: facts.commands.includes('pnpm test:integration'),
      prMigrationLint: facts.commands.includes('pnpm migration:lint'),
      prTerraform: facts.commands.includes('terraform validate'),
      deployIntegration: false,
      dependencyScan: false,
      coverageGate: 'file-scoped',
    })
    expect(score.score).toBe(2)
    const notUnit = parseWorkflow(
      'jobs:\n  validate:\n    steps:\n      - run: pnpm test:coverage\n      - run: pnpm test:scripts\n',
    )
    expect(notUnit.commands).not.toContain('pnpm test')
  })
})

describe('QVR-248-AC4-duck', () => {
  it('does not install or run DuckDB', () => {
    const packageJson = readFileSync(path.join(repoRoot, 'package.json'), 'utf8')
    expect(packageJson).not.toContain('duckdb')
    const workflowDir = path.join(repoRoot, '.github/workflows')
    for (const name of ['ci-pr.yml', 'valuation.yml', 'deploy-test.yml', 'release-prod.yml']) {
      expect(readFileSync(path.join(workflowDir, name), 'utf8')).not.toContain('duckdb')
    }
  })
})

describe('QVR-248-AC6-typecheck', () => {
  it('typechecks the measure scripts from the root script', () => {
    const packageJson = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8')) as {
      scripts: { typecheck: string }
    }
    expect(packageJson.scripts.typecheck).toContain('tsc -p scripts/measure/tsconfig.json --noEmit')
  })
})

describe('QVR-248-AC6-delete', () => {
  it('does not delete platform settings in the bullseye fixture', () => {
    const text = readFileSync(
      path.join(repoRoot, 'tests/integration/bullseye/default-chart.test.ts'),
      'utf8',
    )
    expect(text).not.toContain('DELETE FROM platform_setting')
  })
})

describe('QVR-248-AC6-json', () => {
  it('does not count a JSON fixture as test lines', () => {
    const jsonOnly = summarizeHistory([
      { files: [{ path: 'apps/api/src/__tests__/fixture.json', added: 4, deleted: 0 }] },
    ])
    const withTest = summarizeHistory([
      {
        files: [
          { path: 'apps/api/src/__tests__/fixture.json', added: 4, deleted: 0 },
          { path: 'apps/api/src/__tests__/a.test.ts', added: 2, deleted: 0 },
        ],
      },
    ])
    expect(jsonOnly.testLinesNet).toBe(0)
    expect(withTest.testLinesNet).toBe(2)
  })
})

describe('QVR-248-AC6-service', () => {
  it('counts service files with the test-path rule', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'qvr248-sloc-'))
    mkdirSync(path.join(root, 'apps/api/src/services/__tests__'), { recursive: true })
    writeFileSync(path.join(root, 'apps/api/src/services/real.ts'), 'export const n = 1\n')
    writeFileSync(path.join(root, 'apps/api/src/services/real.test.ts'), 'export const t = 1\n')
    writeFileSync(path.join(root, 'apps/api/src/services/__tests__/a.ts'), 'export const a = 1\n')
    const report = await collectSloc(root)
    expect(report.serviceFiles).toBe(1)
    rmSync(root, { recursive: true, force: true })
  })
})

describe('QVR-248-AC6-path', () => {
  it('recognizes a package from a temp absolute path', () => {
    expect(packageIdFor('/tmp/quiver/apps/api/src/a.ts')).toBe('api')
  })
})

describe('QVR-248-AC6-modules', () => {
  it('keeps the walk, the denial list, the report literal, and the child env allowlist', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'qvr248-walk-'))
    mkdirSync(path.join(root, 'node_modules/pkg'), { recursive: true })
    mkdirSync(path.join(root, '_sandbox'), { recursive: true })
    mkdirSync(path.join(root, 'apps/api/src/routes'), { recursive: true })
    mkdirSync(path.join(root, 'apps/api/src/__tests__'), { recursive: true })
    writeFileSync(path.join(root, 'node_modules/pkg/skip.ts'), 'export const n = 1\n')
    writeFileSync(path.join(root, '_sandbox/skip.ts'), 'export const n = 1\n')
    writeFileSync(path.join(root, 'keep.ts'), 'export const n = 1\n')
    writeFileSync(
      path.join(root, 'apps/api/src/routes/guarded.ts'),
      'export function register() { requireFeature("x") }\n',
    )
    writeFileSync(path.join(root, 'apps/api/src/__tests__/guarded.test.ts'), 'it("ok", () => {})\n')
    const walked = await walkFiles(root, () => true)
    expect(walked).toContain('keep.ts')
    expect(walked.some((file) => file.includes('node_modules') || file.includes('_sandbox'))).toBe(
      false,
    )
    const facts = await collectRepoFacts(root)
    expect(facts.untestedGuardedRoutes).toContain('apps/api/src/routes/guarded.ts')
    rmSync(root, { recursive: true, force: true })

    const env = coverageChildEnv(
      { PATH: '/usr/bin', HOME: '/tmp', MEASURE_SENTINEL: '1', TZ: 'Pacific/Honolulu' },
      {
        sourceConfig: '/cfg',
        reportsDirectory: '/reports',
        packageRoot: '/pkg',
        include: 'src/**',
      },
    )
    expect(env.MEASURE_SENTINEL).toBeUndefined()
    expect(env.TZ).toBe('UTC')
    expect(env.PATH).toBe('/usr/bin')
    expect(renderReport(reportInput()).includes('Production lines')).toBe(true)
  })
})

describe('QVR-248-AC6-doc', () => {
  it('describes deploy coverage and the weekly trend', () => {
    const text = readFileSync(path.join(repoRoot, 'CODEBASE_VALUATION.md'), 'utf8')
    expect(text).toContain('test:coverage')
    expect(text).toContain('chore/valuation-history')
    expect(text).toContain('valuation-trend.csv')
    expect(text).toContain('3 AM CT in winter and 4 AM CT during daylight time')
    expect(text).toContain('does not trend by design')
  })
})

describe('QVR-248-AC1', () => {
  it('keeps every non-run field stable when the clock, timezone, and dotenv change', async () => {
    const parent = path.join(repoRoot, 'coverage')
    mkdirSync(parent, { recursive: true })
    const root = mkdtempSync(path.join(parent, 'qvr248-ac1-'))
    const pkg = path.join(root, 'pkg')
    const commit = async (date: string, message: string) => {
      await exec('git', ['add', '-A'], { cwd: root })
      await exec(
        'git',
        ['-c', 'user.email=t@example.com', '-c', 'user.name=t', 'commit', '-m', message],
        {
          cwd: root,
          env: { ...process.env, GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date },
        },
      )
    }
    await exec('git', ['init'], { cwd: root })
    writeFileSync(path.join(root, 'old.txt'), 'old\n')
    await commit('2020-01-01T00:00:00Z', 'old')
    mkdirSync(path.join(pkg, 'src'), { recursive: true })
    mkdirSync(path.join(root, 'scripts'), { recursive: true })
    writeFileSync(path.join(root, '.gitignore'), 'node_modules\ncoverage\n.env\n')
    writeFileSync(
      path.join(root, 'scripts/valuation-overrides.json'),
      JSON.stringify({
        integrity: 2,
        security: 1,
        rebuildEffortLow: 93,
        rebuildEffortHigh: 130,
        rebuildUsdLow: 3700000,
        rebuildUsdHigh: 5100000,
      }),
    )
    writeFileSync(
      path.join(pkg, 'src/marker.ts'),
      [
        'export function value(env: NodeJS.ProcessEnv): number {',
        "  if (env.MEASURE_SENTINEL === 'one') return 1",
        "  if (env.MEASURE_SENTINEL === 'two') return 2",
        "  if (env.MEASURE_DOTENV === 'one') return 3",
        "  if (env.MEASURE_DOTENV === 'two') return 4",
        '  return 0',
        '}',
        '',
      ].join('\n'),
    )
    writeFileSync(
      path.join(pkg, 'src/marker.test.ts'),
      "import { expect, it } from 'vitest'\nimport { value } from './marker.js'\nit('stable', () => { expect(value(process.env)).toBeGreaterThanOrEqual(0) })\n",
    )
    writeFileSync(
      path.join(pkg, 'vitest.config.ts'),
      "import { defineConfig } from 'vitest/config'\nexport default defineConfig({ test: { environment: 'node', include: ['src/**/*.test.ts'] } })\n",
    )
    writeFileSync(path.join(pkg, '.env'), 'MEASURE_DOTENV=one\n')
    await commit('2026-11-23T09:00:00Z', 'head')
    const target = {
      id: 'fixture',
      cwd: pkg,
      sourceConfig: path.join(pkg, 'vitest.config.ts'),
      include: ['src/**'],
      integration: false,
    }
    const realNow = Date.now
    try {
      Date.now = () => Date.parse('2026-11-23T09:00:00Z')
      const first = await runMeasure({
        repoRoot: root,
        argv: ['--coverage'],
        env: { PATH: process.env.PATH, HOME: process.env.HOME, MEASURE_SENTINEL: 'one', TZ: 'UTC' },
        coverageTargets: [target],
        absoluteTargets: true,
        processCwd: repoRoot,
        write: false,
      })
      writeFileSync(path.join(pkg, '.env'), 'MEASURE_DOTENV=two\n')
      Date.now = () => Date.parse('2027-08-01T00:00:00Z')
      const second = await runMeasure({
        repoRoot: root,
        argv: ['--coverage'],
        env: {
          PATH: process.env.PATH,
          HOME: process.env.HOME,
          MEASURE_SENTINEL: 'two',
          TZ: 'Pacific/Honolulu',
        },
        coverageTargets: [target],
        absoluteTargets: true,
        processCwd: repoRoot,
        write: false,
      })
      expect(snapshotForCompare(first.snapshot)).toEqual(snapshotForCompare(second.snapshot))
    } finally {
      Date.now = realNow
      rmSync(root, { recursive: true, force: true })
    }
  }, 180000)
})

describe('QVR-248-AC1-argv', () => {
  it('locks the weekly command', () => {
    const workflow = readFileSync(path.join(repoRoot, '.github/workflows/valuation.yml'), 'utf8')
    expect(workflow).toContain('pnpm measure --coverage --integration')
    expect(workflow).not.toContain('--audit')
  })
})

function reportInput() {
  const facts: RepoFacts = {
    guardedRoutes: [],
    untestedGuardedRoutes: [],
    testsAsserting403: [],
    mysqlIntegrationFiles: [],
    browserE2e: false,
    smoke: false,
    pr: { jobs: [], commands: [] },
    deploy: { jobs: [], commands: [] },
    release: { jobs: [], commands: [] },
    coverageGate: 'none',
    gatedCoveragePaths: [],
    strict: true,
    zodSchemaFiles: 0,
    tiers: { automated: 0, reviewable: 0, aspirational: 0 },
    findings: [],
    tradeoffRows: null,
    exceptionRows: null,
    ops: {
      alarms: [],
      prodBackupRetentionDays: null,
      prodAuroraDeletionProtection: false,
      versionedBuckets: 0,
      wafResources: 0,
      guardDutyInEnvs: false,
    },
    auditLogCalls: 0,
    rateLimitFiles: [],
    contentSecurityPolicyDisabled: false,
    leaseFiles: [],
    quarantineFiles: [],
    adrCount: 0,
  }
  const history: HistorySummary = {
    srcCommits: 0,
    srcWithTests: 0,
    testOnlyCommits: 0,
    testAccompaniedRatio: null,
    productionLinesNet: 0,
    testLinesNet: 0,
  }
  return {
    measuredOn: '2026-11-23',
    sha: SHA,
    headCommitDate: '2026-11-23',
    dirty: false,
    sloc: sloc(),
    facts,
    history: { trailing90: history, all: history },
    coverageFiles: null,
    integrationMeasured: false,
    weightedBranch: null,
    dimensions: dimensions(),
    subsystems: [],
    audit: null,
  }
}

describe('QVR-248 publish script', () => {
  const script = path.join(repoRoot, 'scripts/measure/publishValuationHistory.sh')

  async function run(
    args: string[],
    env: Record<string, string>,
    gitStatus = '',
  ): Promise<{ code: number; log: string }> {
    const dir = mkdtempSync(path.join(tmpdir(), 'qvr248-git-'))
    const log = path.join(dir, 'git.log')
    writeFileSync(
      path.join(dir, 'git'),
      `#!/bin/bash\nprintf '%s\\n' "$*" >> "${log}"\nif [ "$1" = "status" ]; then printf '%s\\n' "$GIT_STATUS"; fi\nexit 0\n`,
    )
    mkdirSync(path.join(dir, 'bin'))
    const { chmodSync } = await import('node:fs')
    chmodSync(path.join(dir, 'git'), 0o755)
    const result = await exec('bash', [script, ...args], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${dir}:${process.env.PATH ?? ''}`,
        GIT_LOG: log,
        GIT_STATUS: gitStatus,
        ...env,
      },
    }).then(
      () => ({ code: 0 }),
      (error: { code?: number }) => ({ code: error.code ?? 1 }),
    )
    let text = ''
    try {
      text = readFileSync(log, 'utf8')
    } catch {
      text = ''
    }
    rmSync(dir, { recursive: true, force: true })
    return { code: result.code, log: text }
  }

  it('QVR-248-AC3-push refuses the wrong ref, force, and an extra path', async () => {
    const wrong = await run([], { GITHUB_REF: 'refs/heads/topic', DEFAULT_BRANCH: 'master' })
    expect(wrong.code).not.toBe(0)
    expect(wrong.log).not.toContain('push ')
    const forced = await run(['--force'], {
      GITHUB_REF: 'refs/heads/master',
      DEFAULT_BRANCH: 'master',
    })
    expect(forced.code).not.toBe(0)
    expect(forced.log).not.toContain('push ')
    const extra = await run(
      [],
      { GITHUB_REF: 'refs/heads/master', DEFAULT_BRANCH: 'master' },
      ' M snapshots/a.json\n?? .github/workflows/x.yml',
    )
    expect(extra.code).not.toBe(0)
    expect(extra.log).not.toContain('push ')
    const scheduled = await run(
      [],
      { GITHUB_REF: 'refs/heads/master', DEFAULT_BRANCH: '' },
      ' M snapshots/a.json\n M valuation-trend.csv',
    )
    expect(scheduled.code).toBe(0)
    expect(scheduled.log).toContain('push origin HEAD:refs/heads/chore/valuation-history')
    const scheduledOther = await run([], { GITHUB_REF: 'refs/heads/topic', DEFAULT_BRANCH: '' })
    expect(scheduledOther.code).not.toBe(0)
    expect(scheduledOther.log).not.toContain('push ')
    const clean = await run(
      [],
      { GITHUB_REF: 'refs/heads/master', DEFAULT_BRANCH: 'master' },
      ' M snapshots/a.json\n M reports/a.md\n M valuation-trend.csv',
    )
    expect(clean.code).toBe(0)
    const pushes = clean.log.split('\n').filter((line) => line.startsWith('push '))
    expect(pushes).toEqual(['push origin HEAD:refs/heads/chore/valuation-history'])
    expect(clean.log).not.toContain('--force')
  })
})
