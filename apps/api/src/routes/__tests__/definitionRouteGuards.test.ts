import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

const routeDir = join(__dirname, '..')
const files = [
  'vcp.ts',
  'archimedes.ts',
  'financialDashboard.ts',
  'rpt.ts',
  'marketing.ts',
  'cdr.ts',
]

/** Method, path, and guard tokens for the definition-registry routers. AC8. */
function guardTable(): string {
  let blob = ''
  for (const file of files) {
    const lines = readFileSync(join(routeDir, file), 'utf8').split('\n')
    for (const line of lines) {
      if (
        /r\.(get|post|patch|put|delete|use)\(/.test(line) ||
        /require(Feature|AnyFeature|PhiAccess|Operator)\(/.test(line)
      ) {
        blob += `${file}|${line.trim()}\n`
      }
    }
  }
  return blob
}

const GUARD_TABLE_SHA256 = 'a50fdb20f83bab5d1479193e9ee98b70afcf602add5a83eff8bf668a4dcf29af'

describe('definition route guards (QVR-83 AC8)', () => {
  it('keeps the merged guard set for vcp, archimedes, financial, rpt, marketing, and cdr', () => {
    const table = guardTable()
    expect(createHash('sha256').update(table).digest('hex')).toBe(GUARD_TABLE_SHA256)
    expect(table).toContain(
      "vcp.ts|r.get('/planner/bind-targets', plannerGuard, planner.getBindTargets)",
    )
    expect(table).toContain(
      "vcp.ts|r.post('/plans/:slug/status', plansGuard, operationalWrite, plans.setStatus)",
    )
    expect(table).toContain("financialDashboard.ts|r.get('/practice/forecast'")
    expect(table).not.toContain('phi, c.getForecast')
    expect(table).toContain(
      "financialDashboard.ts|r.get('/practice/worklist', bindView('practice'), practice, phi, c.getWorklist)",
    )
    expect(table).toContain(
      "financialDashboard.ts|r.get('/portfolio/worklist', bindView('portfolio'), portfolio, c.getWorklist)",
    )
    expect(table).not.toContain('portfolio, phi,')
    expect(table).toContain("rpt.ts|r.post('/patient-cohorts/recompute', cohortRecompute.start)")
    expect(table).toContain(
      "cdr.ts|r.patch('/appointment-types/:slug', orgAdmin, appointmentTypes.patchMapping)",
    )
    expect(table).toContain("requireFeature(dataSource, 'org-admin.locations.manage')")
    expect(table).toContain("cdr.ts|r.post('/presenter-sessions', read, phi, presenter.start)")
    expect(table).toContain(
      "cdr.ts|r.get('/patients/:slug/presenter-sessions', read, phi, presenter.listForPatient)",
    )
  })
})
