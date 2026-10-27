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

const GUARD_TABLE_SHA256 = 'fe9b5fc1909c1e939decdea912704aa23a2a2348adb80baf5d94aa9b7244cd2c'

describe('definition route guards (QVR-83 AC8)', () => {
  it('keeps the merged guard set for vcp, archimedes, financial, rpt, marketing, and cdr', () => {
    const table = guardTable()
    expect(createHash('sha256').update(table).digest('hex')).toBe(GUARD_TABLE_SHA256)
    expect(table).toContain("financialDashboard.ts|r.get('/practice/forecast'")
    expect(table).not.toContain('phi, c.getForecast')
    expect(table).toContain("rpt.ts|r.post('/patient-cohorts/recompute', cohortRecompute.start)")
    expect(table).toContain(
      "cdr.ts|r.patch('/appointment-types/:slug', orgAdmin, appointmentTypes.patchMapping)",
    )
    expect(table).toContain("requireFeature(dataSource, 'org-admin.locations.manage')")
  })
})
