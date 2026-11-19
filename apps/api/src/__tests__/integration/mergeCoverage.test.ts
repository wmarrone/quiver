import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'

type MergeModule = {
  mergeCoverage: (parts: readonly unknown[]) => Record<string, FileCoverage>
}

type FileCoverage = {
  b: Record<string, number[]>
  branchMap: Record<string, { loc: { start: { line: number } } }>
}

const branch = (line: number, hits: [number, number]) => ({
  loc: {
    start: { line, column: 0 },
    end: { line, column: 8 },
  },
  type: 'if',
  locations: [
    { start: { line, column: 0 }, end: { line, column: 3 } },
    { start: { line, column: 4 }, end: { line, column: 8 } },
  ],
  hits,
})

function file(entries: ReturnType<typeof branch>[]): FileCoverage {
  const branchMap: FileCoverage['branchMap'] = {}
  const b: FileCoverage['b'] = {}
  entries.forEach((entry, index) => {
    branchMap[String(index)] = { loc: entry.loc }
    b[String(index)] = entry.hits
  })
  return { b, branchMap }
}

function coverage(entries: ReturnType<typeof branch>[]) {
  const covered = file(entries)
  return {
    'apps/api/src/a.ts': {
      path: 'apps/api/src/a.ts',
      statementMap: {},
      fnMap: {},
      branchMap: Object.fromEntries(
        entries.map((entry, index) => [
          String(index),
          { loc: entry.loc, type: entry.type, locations: entry.locations },
        ]),
      ),
      s: {},
      f: {},
      b: covered.b,
    },
  }
}

async function loadMerge(): Promise<MergeModule> {
  return import(pathToFileURL(path.resolve(__dirname, '../../../scripts/mergeCoverage.ts')).href)
}

describe('mergeCoverage', () => {
  it('adds hits for the same source location even when branch ids differ', async () => {
    const { mergeCoverage } = await loadMerge()
    const left = coverage([branch(4, [1, 0])])
    const right = coverage([branch(4, [0, 1])])
    right['apps/api/src/a.ts'].b = { '7': [0, 1] }
    right['apps/api/src/a.ts'].branchMap = {
      '7': right['apps/api/src/a.ts'].branchMap['0'],
    }
    const merged = mergeCoverage([left, right])
    const arms = Object.values(merged['apps/api/src/a.ts'].b)
    expect(arms).toEqual([[1, 1]])
  })

  it('keeps branches that only one shard executed', async () => {
    const { mergeCoverage } = await loadMerge()
    const merged = mergeCoverage([coverage([branch(4, [1, 0])]), coverage([branch(9, [0, 1])])])
    const lines = Object.values(merged['apps/api/src/a.ts'].branchMap)
      .map((entry) => entry.loc.start.line)
      .sort((a, b) => a - b)
    expect(lines).toEqual([4, 9])
  })
})
