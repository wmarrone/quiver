import { describe, expect, it } from 'vitest'
import {
  coverageFromHits,
  isDomainPath,
  mergeCoverage,
  packageIdFor,
  percent,
  rollupCoverage,
  sumRollups,
  weightedBranchPercent,
} from '../coverage'

describe('coverage rollup', () => {
  it('sums lines and branches and ignores files with no branches in the branch total', () => {
    const coverage = {
      ...coverageFromHits('apps/api/src/services/cdr/a.ts', [1, 0], [[1, 0]]),
      ...coverageFromHits('apps/api/src/services/cdr/b.ts', [1], []),
    }
    const totals = sumRollups(rollupCoverage(coverage))
    expect(totals.linesTotal).toBe(3)
    expect(totals.linesCovered).toBe(2)
    expect(totals.branchesTotal).toBe(2)
    expect(totals.branchesCovered).toBe(1)
    expect(percent(totals.linesCovered, totals.linesTotal)).toBeCloseTo(66.666, 2)
    expect(percent(0, 0)).toBeNull()
  })

  it('merges unit and integration hits without double-counting a covered line', () => {
    const unit = coverageFromHits('apps/api/src/services/cdr/a.ts', [1, 0], [[1, 0]])
    const integration = coverageFromHits('apps/api/src/services/cdr/a.ts', [0, 1], [[0, 1]])
    const merged = mergeCoverage(unit, integration)
    const [file] = rollupCoverage(merged)
    expect(file?.linesCovered).toBe(2)
    expect(file?.linesTotal).toBe(2)
    expect(file?.branchesCovered).toBe(2)
    expect(unit['apps/api/src/services/cdr/a.ts']?.s['1']).toBe(0)
  })

  it('weights services and cdr branch coverage above the rest', () => {
    const files = rollupCoverage({
      ...coverageFromHits('apps/api/src/services/cdr/a.ts', [1], [[1, 1, 1, 1]]),
      ...coverageFromHits('apps/web/src/screen.tsx', [1], [[0, 0, 0, 0]]),
    })
    expect(isDomainPath('apps/api/src/services/cdr/a.ts')).toBe(true)
    expect(isDomainPath('apps/web/src/screen.tsx')).toBe(false)
    const weighted = weightedBranchPercent(files, 0.7)
    expect(weighted).toBeCloseTo(0.7 * 100 + 0.3 * 0, 5)
  })

  it('recognizes a package from an absolute path', () => {
    expect(packageIdFor('/Users/mark/code/quiver/apps/api/src/a.ts')).toBe('api')
    expect(packageIdFor('packages/api-client/src/a.ts')).toBe('api-client')
    expect(packageIdFor('apps/web/src/a.tsx')).toBe('web')
  })
})
