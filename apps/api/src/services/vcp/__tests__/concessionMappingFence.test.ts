import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { ASSISTANT_BEARER_READ_ROUTES } from '../../../mcp/assistantBearerRoutes'
import { isNonPersistingMutation } from '../../../middleware/investorOriginWrite'

describe('QVR-117 call-site pins', () => {
  it('AC-5: the rebuild passes the lease holder into the snapshot writer', () => {
    const source = readFileSync(join(__dirname, '../concessionMappingRebuild.ts'), 'utf8')
    expect(source).toContain('writeOrgPlannerMetricSnapshot(')
    expect(source).toContain('{ holder: lease.holder }')
    expect(source).not.toContain('runGuardedCohortRecompute(')
    expect(source).not.toContain('precomputeAllOrgs(')
  })

  it('AC-2 and AC-8: the mapping routes stay off the bearer allowlist and stay persisting writes', () => {
    const routes = readFileSync(join(__dirname, '../../../routes/cdr.ts'), 'utf8')
    expect(routes).toContain("'/adjustment-type-mappings'")
    expect(routes).toContain("'/adjustment-type-mappings/:slug'")
    for (const route of ASSISTANT_BEARER_READ_ROUTES) {
      expect(route).not.toContain('adjustment-type-mappings')
    }
    expect(isNonPersistingMutation('/api/cdr/adjustment-type-mappings')).toBe(false)
    expect(isNonPersistingMutation('/api/cdr/adjustment-type-mappings/abc123slug')).toBe(false)
    const controller = readFileSync(
      join(__dirname, '../../../controllers/cdrAdjustmentTypeMappingController.ts'),
      'utf8',
    )
    expect(controller).toContain('assertOperationalWriteAllowed')
    expect(controller).toContain('requestedByUserId: p.homeUserId')
    expect(controller).toContain('actingAsUserId: p.actingAsUserId')
    expect(controller).not.toContain('requestedByUserId: p.userId')
  })
})
