import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('background work placement', () => {
  it('does not render the planner card on practice reporting pages', () => {
    const hours = readFileSync(
      join(process.cwd(), 'src/components/reporting/ReportingHoursAdmin.tsx'),
      'utf8',
    )
    const cohort = readFileSync(
      join(process.cwd(), 'src/routes/admin/orgs/[slug]/cohort-cache.tsx'),
      'utf8',
    )
    expect(hours).not.toContain('PlannerBackgroundWorkCard')
    expect(cohort).not.toContain('PlannerBackgroundWorkCard')
  })
})
