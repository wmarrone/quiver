import { describe, expect, it } from 'vitest'
import { classifyCommit, parseGitNumstat, summarizeHistory } from '../history.js'

const LOG = `commit aaa
10	2	apps/api/src/foo.ts
4	0	apps/api/src/foo.test.ts

commit bbb
3	0	apps/api/src/bar.ts

commit ccc
8	1	apps/api/src/__tests__/bar.test.ts

commit ddd
1	0	docs/readme.md
`

describe('git history', () => {
  it('classifies commits and computes the test-accompanied ratio', () => {
    expect(classifyCommit(['apps/api/src/foo.ts', 'apps/api/src/foo.test.ts'])).toBe('src-and-test')
    expect(classifyCommit(['apps/api/src/bar.ts'])).toBe('src-only')
    expect(classifyCommit(['apps/api/src/__tests__/bar.test.ts'])).toBe('test-only')
    expect(classifyCommit(['docs/readme.md'])).toBe('other')

    const summary = summarizeHistory(parseGitNumstat(LOG))
    expect(summary.srcCommits).toBe(2)
    expect(summary.srcWithTests).toBe(1)
    expect(summary.testOnlyCommits).toBe(1)
    expect(summary.testAccompaniedRatio).toBe(0.5)
    expect(summary.productionLinesNet).toBe(10 - 2 + 3)
    expect(summary.testLinesNet).toBe(4 + 8 - 1)
  })

  it('treats a binary numstat row as zero lines', () => {
    const summary = summarizeHistory(parseGitNumstat('commit eee\n-\t-\tapps/api/src/image.ts\n'))
    expect(summary.productionLinesNet).toBe(0)
    expect(summary.srcCommits).toBe(1)
  })
})
