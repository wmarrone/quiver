import { isProductionSrc, isTestPath } from './sloc.js'

export type HistoryFile = { path: string; added: number; deleted: number }

export type HistoryCommit = { files: HistoryFile[] }

export type HistorySummary = {
  srcCommits: number
  srcWithTests: number
  testOnlyCommits: number
  /** srcWithTests / srcCommits. Null when no production-src commits. */
  testAccompaniedRatio: number | null
  productionLinesNet: number
  testLinesNet: number
}

export function classifyCommit(
  files: string[],
): 'src-and-test' | 'src-only' | 'test-only' | 'other' {
  const production = files.some((file) => isProductionSrc(file))
  const tests = files.some((file) => isTestPath(file))
  if (production && tests) return 'src-and-test'
  if (production) return 'src-only'
  if (tests) return 'test-only'
  return 'other'
}

export function summarizeHistory(commits: HistoryCommit[]): HistorySummary {
  let srcCommits = 0
  let srcWithTests = 0
  let testOnlyCommits = 0
  let productionLinesNet = 0
  let testLinesNet = 0

  for (const commit of commits) {
    const kind = classifyCommit(commit.files.map((file) => file.path))
    if (kind === 'src-and-test') {
      srcCommits += 1
      srcWithTests += 1
    } else if (kind === 'src-only') {
      srcCommits += 1
    } else if (kind === 'test-only') {
      testOnlyCommits += 1
    }
    for (const file of commit.files) {
      const net = file.added - file.deleted
      if (isProductionSrc(file.path)) productionLinesNet += net
      else if (isTestPath(file.path)) testLinesNet += net
    }
  }

  return {
    srcCommits,
    srcWithTests,
    testOnlyCommits,
    testAccompaniedRatio: srcCommits === 0 ? null : srcWithTests / srcCommits,
    productionLinesNet,
    testLinesNet,
  }
}

/** Parse `git log --numstat --format='commit %H'` output. */
export function parseGitNumstat(text: string): HistoryCommit[] {
  const commits: HistoryCommit[] = []
  let current: HistoryCommit | null = null

  for (const line of text.split('\n')) {
    if (line.startsWith('commit ')) {
      if (current != null) commits.push(current)
      current = { files: [] }
      continue
    }
    if (current == null || line.length === 0) continue
    const match = /^(\d+|-)\t(\d+|-)\t(.+)$/.exec(line)
    if (match == null) continue
    const added = match[1] === '-' ? 0 : Number(match[1])
    const deleted = match[2] === '-' ? 0 : Number(match[2])
    current.files.push({ path: match[3] ?? '', added, deleted })
  }
  if (current != null) commits.push(current)
  return commits
}
