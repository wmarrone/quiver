import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'

const src = join(__dirname, '../../../')

function files(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    if (name === '__tests__' || name === 'node_modules') continue
    const path = join(dir, name)
    if (statSync(path).isDirectory()) out.push(...files(path))
    else if (name.endsWith('.ts') && !name.endsWith('.test.ts')) out.push(path)
  }
  return out
}

describe('planner snapshot writer', () => {
  it('is called only from the guarded cohort recompute', () => {
    const hits = files(src).filter((file) => {
      if (file.endsWith('vcpPlannerMetricSnapshot.ts')) return false
      return readFileSync(file, 'utf8').includes('writeOrgPlannerMetricSnapshot(')
    })
    expect(hits.map((file) => relative(src, file)).sort()).toEqual(
      [
        join('services', 'rpt', 'runGuardedCohortRecompute.ts'),
        join('services', 'vcp', 'concessionMappingRebuild.ts'),
      ].sort(),
    )
  })
})

describe('monthly KPI history writer', () => {
  it('is called from the guarded cohort recompute and the concession rebuild', () => {
    const hits = files(src).filter((file) => {
      if (file.endsWith('writeMonthlyKpiHistory.ts')) return false
      return readFileSync(file, 'utf8').includes('writeMonthlyKpiHistory(')
    })
    expect(hits.map((file) => relative(src, file)).sort()).toEqual(
      [
        join('services', 'rpt', 'runGuardedCohortRecompute.ts'),
        join('services', 'vcp', 'concessionMappingRebuild.ts'),
      ].sort(),
    )
  })
})
