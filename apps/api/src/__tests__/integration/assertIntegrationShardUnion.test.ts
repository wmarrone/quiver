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
  findShardReports: (dir: string) => { shard: string; file: string }[]
  parseListedFiles: (raw: unknown, root: string) => string[]
  parseShardReport: (raw: unknown, shard: string, root: string) => ShardSummary
  unionViolations: (listed: readonly string[], shards: readonly ShardSummary[]) => string[]
}

const root = '/work/repo'
const shardA = 'integration-shard-1'
const shardB = 'integration-shard-2'
const fileA = 'tests/integration/a.test.ts'
const fileB = 'apps/api/src/b.test.ts'

async function loadUnion(): Promise<UnionModule> {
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
  mod: UnionModule,
  shard: string,
  files: { name: string; statuses: string[] }[],
): Promise<ShardSummary> {
  return mod.parseShardReport(report(files), shard, root)
}

describe('integration shard union', () => {
  it('accepts an exact match of the listed files', async () => {
    const mod = await loadUnion()
    const listed = mod.parseListedFiles([{ file: abs(fileA) }, { file: abs(fileB) }], root)
    const shards = [
      await summary(mod, shardA, [{ name: abs(fileA), statuses: ['passed'] }]),
      await summary(mod, shardB, [{ name: abs(fileB), statuses: ['passed', 'passed'] }]),
    ]
    expect(mod.unionViolations(listed, shards)).toEqual([])
  })

  it('names a listed file missing from the reports and the count mismatch', async () => {
    const mod = await loadUnion()
    const listed = [fileA, fileB, 'tests/integration/c.test.ts']
    const shards = [
      await summary(mod, shardA, [{ name: abs(fileA), statuses: ['passed'] }]),
      await summary(mod, shardB, [{ name: abs(fileB), statuses: ['passed'] }]),
    ]
    expect(mod.unionViolations(listed, shards)).toEqual([
      'listed file missing from shard reports: tests/integration/c.test.ts',
      'merged file count 2 != listed count 3',
    ])
  })

  it('names a file that appears in both shards', async () => {
    const mod = await loadUnion()
    const shards = [
      await summary(mod, shardA, [{ name: abs(fileA), statuses: ['passed'] }]),
      await summary(mod, shardB, [
        { name: abs(fileA), statuses: ['passed'] },
        { name: abs(fileB), statuses: ['passed'] },
      ]),
    ]
    expect(mod.unionViolations([fileA, fileB], shards)).toEqual([
      `file appears twice: ${fileA} (${shardA}, ${shardB})`,
      'merged file count 3 != listed count 2',
    ])
  })

  it('names a file reported twice by one shard', async () => {
    const mod = await loadUnion()
    const shards = [
      await summary(mod, shardA, [
        { name: abs(fileA), statuses: ['passed'] },
        { name: abs(fileA), statuses: ['passed'] },
      ]),
    ]
    expect(mod.unionViolations([fileA], shards)).toEqual([
      `file appears twice: ${fileA} (${shardA}, ${shardA})`,
      'merged file count 2 != listed count 1',
    ])
  })

  it('names a reported file that was not listed', async () => {
    const mod = await loadUnion()
    const shards = [
      await summary(mod, shardA, [{ name: abs(fileA), statuses: ['passed'] }]),
      await summary(mod, shardB, [{ name: abs(fileB), statuses: ['passed'] }]),
    ]
    expect(mod.unionViolations([fileA], shards)).toEqual([
      'merged file count 2 != listed count 1',
      `reported file is not listed: ${fileB} (${shardB})`,
    ])
  })

  it('names a shard that ran 0 tests', async () => {
    const mod = await loadUnion()
    const empty = mod.parseShardReport(report([]), shardA, root)
    expect(mod.unionViolations([], [empty])).toEqual([`shard ${shardA} ran 0 tests`])
  })

  it('names a shard whose skipped plus todo count is above 0', async () => {
    const mod = await loadUnion()
    const skipped = await summary(mod, shardA, [{ name: abs(fileA), statuses: ['skipped'] }])
    const todo = await summary(mod, shardB, [{ name: abs(fileB), statuses: ['todo'] }])
    expect(mod.unionViolations([fileA], [skipped])).toEqual([
      `shard ${shardA} skipped plus todo is 1`,
    ])
    expect(mod.unionViolations([fileB], [todo])).toEqual([`shard ${shardB} skipped plus todo is 1`])
  })

  it('rejects a listed JSON shape that is not { file } objects', async () => {
    const mod = await loadUnion()
    expect(() => mod.parseListedFiles([abs(fileA)], root)).toThrow(/missing file/)
  })

  it('reads the file path from testResults name', async () => {
    const mod = await loadUnion()
    const raw = report([{ name: abs(fileA), statuses: ['passed'] }])
    const results = raw.testResults as Record<string, unknown>[]
    results[0] = { ...results[0], file: abs(fileB) }
    expect(mod.parseShardReport(raw, shardA, root).files).toEqual([fileA])
    delete results[0].name
    expect(() => mod.parseShardReport(raw, shardA, root)).toThrow(/missing name/)
  })

  it('rejects a report whose summary counts disagree with assertion statuses', async () => {
    const mod = await loadUnion()
    const raw = report([{ name: abs(fileA), statuses: ['skipped'] }])
    raw.numPendingTests = 0
    expect(() => mod.parseShardReport(raw, shardA, root)).toThrow(/skipped plus todo/)
  })

  it('reads both shard report files from the download layout', async () => {
    const mod = await loadUnion()
    const dir = mkdtempSync(path.join(tmpdir(), 'shards-'))
    for (const [shard, file] of [
      [shardA, fileA],
      [shardB, fileB],
    ] as const) {
      const reportDir = path.join(dir, shard, '.vitest-reports')
      mkdirSync(reportDir, { recursive: true })
      writeFileSync(
        path.join(reportDir, 'shard-results.json'),
        JSON.stringify(report([{ name: abs(file), statuses: ['passed'] }])),
      )
    }
    const reports = mod.findShardReports(dir)
    expect(reports.map((item) => item.shard)).toEqual([shardA, shardB])
    const shards = reports.map((item) =>
      mod.parseShardReport(JSON.parse(readFileSync(item.file, 'utf8')), item.shard, root),
    )
    const listed = mod.parseListedFiles([{ file: abs(fileA) }, { file: abs(fileB) }], root)
    expect(mod.unionViolations(listed, shards)).toEqual([])
  })
})
