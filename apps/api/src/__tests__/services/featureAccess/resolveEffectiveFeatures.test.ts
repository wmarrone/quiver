import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { resolveEffectiveFeatures } from '../../../services/featureAccess/resolveEffectiveFeatures'
import { readableOpsScope } from '../../../services/operational/readableOpsScope'
import { testPrincipal } from '../../testPrincipal'

const mockIsEnabled = vi.fn()

vi.mock('../../../services/featureAccess/FeatureAccessResolver', () => ({
  FeatureAccessResolver: vi.fn().mockImplementation(() => ({
    isFeatureEnabled: (k: string) => mockIsEnabled(k),
  })),
}))

vi.mock('../../../services/operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn().mockResolvedValue({ operationalScopeOrgCount: 0, practices: [] }),
}))

describe('resolveEffectiveFeatures', () => {
  const ds = {} as DataSource

  it('enforcing: not-granted and phi-restricted set granted false', async () => {
    mockIsEnabled.mockImplementation(async (k: string) => k === 'bullseye.viewer')
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 2,
      isAdmin: true,
      roleKeys: ['practice_manager'],
      canAccessPhi: false,
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['vcp.calculator']?.granted).toBe(false)
    expect(access.decisions?.['vcp.calculator']?.reason).toBe('not-granted')
    expect(access.decisions?.['bullseye.viewer']?.granted).toBe(false)
    expect(access.decisions?.['bullseye.viewer']?.reason).toBe('phi-restricted')
    expect(access.features).not.toContain('bullseye.viewer')
  })

  it('enforcing: practice/portfolio dashboard keyed off home org type', async () => {
    mockIsEnabled.mockResolvedValue(true)
    const network = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      isAdmin: true,
      roleKeys: ['org_admin'],
      effectiveOrgType: 2,
      isCrossOrg: true,
    })
    const access = await resolveEffectiveFeatures(ds, network)
    expect(access.decisions?.['financial.dashboard.practice']?.reason).toBe(
      'org-type-not-applicable',
    )
    expect(access.decisions?.['financial.dashboard.portfolio']?.granted).toBe(true)
  })

  it('advisory: no-operational-scope hides nav but leaves granted true', async () => {
    mockIsEnabled.mockImplementation(async (k: string) => k === 'operational.facilities.manage')
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['operational.facilities.manage']?.granted).toBe(true)
    expect(access.decisions?.['operational.facilities.manage']?.visible).toBe(false)
    expect(access.decisions?.['operational.facilities.manage']?.reason).toBe('no-operational-scope')
    expect(access.features).toContain('operational.facilities.manage')
  })

  it('advisory: facilities follow the effective org readable scope under X-Org-Context', async () => {
    mockIsEnabled.mockImplementation(async (k: string) => k === 'operational.facilities.manage')
    vi.mocked(readableOpsScope).mockResolvedValueOnce({
      operationalScopeOrgCount: 1,
      practices: [],
    } as never)
    const p = testPrincipal({
      userId: 1,
      orgId: 10,
      effectiveOrgId: 40,
      orgType: 1,
      isAdmin: true,
      roleKeys: ['org_admin'],
      isCrossOrg: true,
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(readableOpsScope).toHaveBeenCalledWith(ds, p)
    expect(p.effectiveOrgId).not.toBe(p.orgId)
    expect(access.decisions?.['operational.facilities.manage']?.granted).toBe(true)
    expect(access.decisions?.['operational.facilities.manage']?.visible).toBe(true)
  })

  it('advisory: scope-none hides business nav except vcp.calculator', async () => {
    mockIsEnabled.mockResolvedValue(true)
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 2,
      isAdmin: true,
      roleKeys: ['practice_manager'],
      nonclinicalScope: { kind: 'none' },
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['org-admin.users.manage']?.granted).toBe(true)
    expect(access.decisions?.['org-admin.users.manage']?.visible).toBe(false)
    expect(access.decisions?.['org-admin.users.manage']?.reason).toBe('scope-none')
    expect(access.decisions?.['vcp.calculator']?.visible).toBe(true)
    expect(access.features).toContain('org-admin.users.manage')
  })
})
