import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

type ShardSummary = {
  shard: string
  files: string[]
  testCount: number
  skipped: number
  todo: number
}

type UnionModule = {
  checkUnitShardUnion: (
    root: string,
    listedRaw: unknown,
    reportsDir: string,
    prefix: string,
  ) => string[]
  shardReportsForPrefix: (
    reports: readonly { shard: string; file: string }[],
    prefix: string,
  ) => { shard: string; file: string }[]
  unitUnionViolations: (listed: readonly string[], shards: readonly ShardSummary[]) => string[]
}

type IntegrationUnion = {
  findShardReports: (dir: string) => { shard: string; file: string }[]
  parseListedFiles: (raw: unknown, root: string) => string[]
  parseShardReport: (raw: unknown, shard: string, root: string) => ShardSummary
}

const root = '/work/repo'
const apiA = 'unit-report-api-1'
const apiB = 'unit-report-api-2'
const apiC = 'unit-report-api-3'
const webA = 'unit-report-web-1'
const webB = 'unit-report-web-2'
const apiFileA = 'apps/api/src/a.test.ts'
const apiFileB = 'apps/api/src/b.test.ts'
const apiFileC = 'apps/api/src/c.test.ts'
const webFileA = 'apps/web/src/a.test.ts'
const webFileB = 'apps/web/src/b.test.ts'

async function loadUnion(): Promise<UnionModule> {
  return import(
    pathToFileURL(path.resolve(__dirname, '../../../scripts/assertUnitShardUnion.ts')).href
  )
}

async function loadIntegration(): Promise<IntegrationUnion> {
  return import(
    pathToFileURL(path.resolve(__dirname, '../../../scripts/assertIntegrationShardUnion.ts')).href
  )
}

function report(files: { name: string; statuses: string[] }[]): Record<string, unknown> {
  const statuses = files.flatMap((file) => file.statuses)
  const skipped = statuses.filter((status) => status === 'skipped').length
  const todo = statuses.filter((status) => status === 'todo').length
  return {
    numTotalTestSuites: files.length,
    numPassedTestSuites: files.length,
    numFailedTestSuites: 0,
    numPendingTestSuites: 0,
    numTotalTests: statuses.length,
    numPassedTests: statuses.length - skipped - todo,
    numFailedTests: 0,
    numPendingTests: skipped,
    numTodoTests: todo,
    snapshot: {},
    startTime: 0,
    success: true,
    testResults: files.map((file) => ({
      assertionResults: file.statuses.map((status) => ({
        ancestorTitles: ['suite'],
        fullName: `suite ${status}`,
        status,
        title: status,
        failureMessages: [],
      })),
      startTime: 0,
      endTime: 1,
      status: 'passed',
      message: '',
      name: file.name,
    })),
  }
}

function abs(file: string): string {
  return path.posix.join(root, file)
}

async function summary(
  integration: IntegrationUnion,
  shard: string,
  files: { name: string; statuses: string[] }[],
): Promise<ShardSummary> {
  return integration.parseShardReport(report(files), shard, root)
}

describe('unit shard union', () => {
  it('accepts an api pair and a web pair when each listed file is in one shard', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const apiListed = integration.parseListedFiles(
      [{ file: abs(apiFileA) }, { file: abs(apiFileB) }],
      root,
    )
    const apiShards = [
      await summary(integration, apiA, [{ name: abs(apiFileA), statuses: ['passed'] }]),
      await summary(integration, apiB, [{ name: abs(apiFileB), statuses: ['passed', 'passed'] }]),
    ]
    expect(mod.unitUnionViolations(apiListed, apiShards)).toEqual([])

    const webListed = integration.parseListedFiles(
      [{ file: abs(webFileA) }, { file: abs(webFileB) }],
      root,
    )
    const webShards = [
      await summary(integration, webA, [{ name: abs(webFileA), statuses: ['passed'] }]),
      await summary(integration, webB, [{ name: abs(webFileB), statuses: ['passed'] }]),
    ]
    expect(mod.unitUnionViolations(webListed, webShards)).toEqual([])
  })

  it('accepts three api shards that together cover the listed files once', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const listed = [apiFileA, apiFileB, apiFileC]
    const shards = [
      await summary(integration, apiA, [{ name: abs(apiFileA), statuses: ['passed'] }]),
      await summary(integration, apiB, [{ name: abs(apiFileB), statuses: ['passed'] }]),
      await summary(integration, apiC, [{ name: abs(apiFileC), statuses: ['passed'] }]),
    ]
    expect(mod.unitUnionViolations(listed, shards)).toEqual([])
  })

  it('names a listed file missing from the reports', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const shards = [
      await summary(integration, apiA, [{ name: abs(apiFileA), statuses: ['passed'] }]),
      await summary(integration, apiB, [{ name: abs(apiFileB), statuses: ['passed'] }]),
    ]
    expect(mod.unitUnionViolations([apiFileA, apiFileB, apiFileC], shards)).toEqual([
      `listed file missing from shard reports: ${apiFileC}`,
      'merged file count 2 != listed count 3',
    ])
  })

  it('names a file that appears in two shards of one suite', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const shards = [
      await summary(integration, webA, [{ name: abs(webFileA), statuses: ['passed'] }]),
      await summary(integration, webB, [
        { name: abs(webFileA), statuses: ['passed'] },
        { name: abs(webFileB), statuses: ['passed'] },
      ]),
    ]
    expect(mod.unitUnionViolations([webFileA, webFileB], shards)).toEqual([
      `file appears twice: ${webFileA} (${webA}, ${webB})`,
      'merged file count 3 != listed count 2',
    ])
  })

  it('names a reported file that was not listed', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const shards = [
      await summary(integration, apiA, [{ name: abs(apiFileA), statuses: ['passed'] }]),
      await summary(integration, apiB, [{ name: abs(apiFileB), statuses: ['passed'] }]),
    ]
    expect(mod.unitUnionViolations([apiFileA], shards)).toEqual([
      'merged file count 2 != listed count 1',
      `reported file is not listed: ${apiFileB} (${apiB})`,
    ])
  })

  it('names a shard that ran 0 tests', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const empty = integration.parseShardReport(report([]), apiC, root)
    expect(mod.unitUnionViolations([], [empty])).toEqual([`shard ${apiC} ran 0 tests`])
  })

  it('allows skipped unit tests', async () => {
    const mod = await loadUnion()
    const integration = await loadIntegration()
    const skipped = await summary(integration, apiA, [
      { name: abs(apiFileA), statuses: ['skipped', 'passed'] },
    ])
    expect(mod.unitUnionViolations([apiFileA], [skipped])).toEqual([])
  })

  it('checks one suite prefix and ignores the other suite in the same download', async () => {
    const mod = await loadUnion()
    const dir = mkdtempSync(path.join(tmpdir(), 'unit-shards-'))
    const layout: [string, string][] = [
      [apiA, apiFileA],
      [apiB, apiFileB],
      [webA, webFileA],
      [webB, webFileB],
    ]
    for (const [shard, file] of layout) {
      const reportDir = path.join(dir, shard, 'unit-report')
      mkdirSync(reportDir, { recursive: true })
      writeFileSync(
        path.join(reportDir, 'shard-results.json'),
        JSON.stringify(report([{ name: abs(file), statuses: ['passed'] }])),
      )
    }
    const integration = await loadIntegration()
    const apiReports = mod.shardReportsForPrefix(
      integration.findShardReports(dir),
      'unit-report-api-',
    )
    expect(apiReports.map((item) => item.shard)).toEqual([apiA, apiB])
    const listed = [{ file: abs(apiFileA) }, { file: abs(apiFileB) }]
    expect(mod.checkUnitShardUnion(root, listed, dir, 'unit-report-api-')).toEqual([])
    expect(
      mod.checkUnitShardUnion(
        root,
        [{ file: abs(webFileA) }, { file: abs(webFileB) }],
        dir,
        'unit-report-web-',
      ),
    ).toEqual([])
    expect(() =>
      mod.shardReportsForPrefix(integration.findShardReports(dir), 'unit-report-rest-'),
    ).toThrow(/no shard reports found/)
  })

  it('reads the coverage command and the turbo dependency', () => {
    const apiPackage = JSON.parse(
      readFileSync(path.resolve(__dirname, '../../../package.json'), 'utf8'),
    ) as { scripts: { test: string; 'test:coverage': string } }
    const turbo = JSON.parse(
      readFileSync(path.resolve(__dirname, '../../../../../turbo.json'), 'utf8'),
    ) as {
      tasks: {
        test: { dependsOn: string[] }
        'test:coverage': { dependsOn: string[] }
      }
    }
    expect(apiPackage.scripts.test).toBe('vitest run')
    expect(apiPackage.scripts['test:coverage']).toBe(
      'vitest run --coverage src/http/contentDisposition.test.ts src/cdr/adapters/suno/__tests__/stimulusSignalOutput.test.ts src/cdr/adapters/suno/__tests__/audgWeberMasking.test.ts src/services/cdr/__tests__/audgBackfillAccounting.test.ts src/jobs/clinical-measures-backfill/__tests__/args.test.ts src/services/cdr/__tests__/clinicalMeasuresBackfillGate.test.ts src/services/arrowSpeechIndex/__tests__/asiMeasureExtract.test.ts src/services/arrowSpeechIndex/__tests__/asiEngine.test.ts src/services/arrowSpeechIndex/__tests__/siiEngine.test.ts src/cdr/adapters/suno/__tests__/audgComfortLevels.test.ts src/cdr/adapters/suno/__tests__/audiogramDisplayKeyBoundary.test.ts src/services/workflows/__tests__/assignableDefinitionGuard.test.ts',
    )
    expect(apiPackage.scripts['test:coverage']).not.toContain('--shard')
    expect(turbo.tasks.test.dependsOn).toEqual(['^build', 'test:coverage'])
    expect(turbo.tasks['test:coverage'].dependsOn).toEqual(['^build'])
  })
})
