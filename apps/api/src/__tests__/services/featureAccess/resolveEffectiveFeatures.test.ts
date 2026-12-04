import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { personAssignmentFor, type FeatureKey } from '@quiver/types'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import * as networkAssignedCatalog from '../../../services/featureAccess/networkAssignedCatalog'
import { resolveEffectiveFeatures } from '../../../services/featureAccess/resolveEffectiveFeatures'
import type { ActiveFeatureAssignmentEntry } from '../../../services/featureAccess/resolveAssignedPractices'
import { readableOpsScope } from '../../../services/operational/readableOpsScope'
import { testPrincipal } from '../../testPrincipal'

const mockRoleEligible = vi.fn<(k: FeatureKey) => Promise<boolean>>()
const mockAssignments = vi.fn<() => Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>>>()
const mockNetworkPractices = vi.fn<() => Promise<Set<number>>>()

import type * as ResolveAssignedPracticesModule from '../../../services/featureAccess/resolveAssignedPractices'

vi.mock('../../../services/featureAccess/resolveAssignedPractices', async (importOriginal) => {
  const actual = await importOriginal<typeof ResolveAssignedPracticesModule>()
  return {
    ...actual,
    loadActiveFeatureAssignments: (..._args: unknown[]) => mockAssignments(),
    loadActiveFeatureAssignmentsForPrincipal: () => mockAssignments(),
    resolveNetworkActivePracticeIds: (..._args: unknown[]) => mockNetworkPractices(),
  }
})

vi.mock('../../../services/operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn().mockResolvedValue({ operationalScopeOrgCount: 0, practices: [] }),
}))

describe('resolveEffectiveFeatures & FeatureAccessResolver', () => {
  const ds = {} as DataSource

  beforeEach(() => {
    vi.clearAllMocks()
    vi.restoreAllMocks()
    vi.spyOn(FeatureAccessResolver.prototype, 'isRoleEligible').mockImplementation((k) =>
      mockRoleEligible(k),
    )
    mockAssignments.mockResolvedValue(new Map())
    mockNetworkPractices.mockResolvedValue(new Set([20, 30]))
  })

  it('enforcing: not-granted and phi-restricted set granted false', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'bullseye.viewer')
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
    mockRoleEligible.mockResolvedValue(true)
    const network = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      isAdmin: true,
      roleKeys: ['org_admin'],
      effectiveOrgType: 2,
      isCrossOrg: true,
    })
    mockAssignments.mockResolvedValue(new Map([['financial.dashboard.portfolio', makeEntry(true)]]))
    const access = await resolveEffectiveFeatures(ds, network)
    expect(access.decisions?.['financial.dashboard.practice']?.reason).toBe(
      'org-type-not-applicable',
    )
    expect(access.decisions?.['financial.dashboard.portfolio']?.granted).toBe(true)
  })

  const makeEntry = (
    allPractices: boolean,
    practiceOrgIds: number[] = [],
  ): ActiveFeatureAssignmentEntry => ({
    assignment: { allPractices } as ActiveFeatureAssignmentEntry['assignment'],
    practiceOrgIds: new Set(practiceOrgIds),
  })

  it('advisory: no-operational-scope hides nav but leaves granted true', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(new Map([['operational.facilities.manage', makeEntry(true)]]))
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
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(new Map([['operational.facilities.manage', makeEntry(true)]]))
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
    mockRoleEligible.mockResolvedValue(true)
    mockAssignments.mockResolvedValue(new Map([['vcp.calculator', makeEntry(true)]]))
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

  it('enforcing: FeatureAccessResolver and resolveEffectiveFeatures deny regular Network without assignment', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(new Map())
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const resolver = new FeatureAccessResolver(ds, p)
    expect(await resolver.isFeatureEnabled('operational.facilities.manage')).toBe(false)

    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['operational.facilities.manage']).toEqual({
      granted: false,
      visible: false,
      reason: 'not-assigned',
    })
    expect(access.features).not.toContain('operational.facilities.manage')
  })

  it('enforcing: regular Network selected-practices assignment checks practiceOrgId and any cross-org X-Org-Context (including practice group / sub-network)', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(
      new Map([['operational.facilities.manage', makeEntry(false, [20])]]),
    )
    mockNetworkPractices.mockResolvedValue(new Set([20, 30]))

    const base = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const covered = await resolveEffectiveFeatures(ds, base, { practiceOrgId: 20 })
    expect(covered.decisions?.['operational.facilities.manage']?.granted).toBe(true)

    const uncovered = await resolveEffectiveFeatures(ds, base, { practiceOrgId: 30 })
    expect(uncovered.decisions?.['operational.facilities.manage']).toEqual({
      granted: false,
      visible: false,
      reason: 'practice-not-assigned',
    })

    const switchedUncoveredPractice = testPrincipal({
      userId: 1,
      orgId: 1,
      effectiveOrgId: 30,
      orgType: 1,
      effectiveOrgType: 2,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
      isCrossOrg: true,
    })
    const switchedPracticeAccess = await resolveEffectiveFeatures(ds, switchedUncoveredPractice)
    expect(switchedPracticeAccess.decisions?.['operational.facilities.manage']).toEqual({
      granted: false,
      visible: false,
      reason: 'practice-not-assigned',
    })

    // Must-Fix #2: switching into a practice group or sub-network (orgType 1) under a
    // selected-practices assignment must also resolve practice-not-assigned.
    const switchedToSubNetwork = testPrincipal({
      userId: 1,
      orgId: 1,
      effectiveOrgId: 40,
      orgType: 1,
      effectiveOrgType: 1,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
      isCrossOrg: true,
    })
    const switchedSubNetAccess = await resolveEffectiveFeatures(ds, switchedToSubNetwork)
    expect(switchedSubNetAccess.decisions?.['operational.facilities.manage']).toEqual({
      granted: false,
      visible: false,
      reason: 'practice-not-assigned',
    })
    const subNetResolver = new FeatureAccessResolver(ds, switchedToSubNetwork)
    expect(await subNetResolver.isFeatureEnabled('operational.facilities.manage')).toBe(false)
  })

  it('enforcing: specific-practice assignment with zero active practices resolves not-assigned', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(
      new Map([['operational.facilities.manage', makeEntry(false, [99])]]),
    )
    mockNetworkPractices.mockResolvedValue(new Set([20, 30]))
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['operational.facilities.manage']).toEqual({
      granted: false,
      visible: false,
      reason: 'not-assigned',
    })
  })

  it('enforcing: Practice Group (orgIsPracticeGroup=true) bypasses per-person network assignment', async () => {
    mockRoleEligible.mockImplementation(async (k) => k === 'operational.facilities.manage')
    mockAssignments.mockResolvedValue(new Map())
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      orgIsPracticeGroup: true,
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['operational.facilities.manage']?.granted).toBe(true)
    expect(mockAssignments).not.toHaveBeenCalled()
  })

  it('advisory: operational.staff.manage stays visible when operationalScopeOrgCount is 0 (QVR-152-UNIT-05)', async () => {
    mockRoleEligible.mockImplementation(
      async (k) => k === 'operational.staff.manage' || k === 'operational.facilities.manage',
    )
    vi.mocked(readableOpsScope).mockResolvedValueOnce({
      operationalScopeOrgCount: 0,
      practices: [],
    } as never)
    const p = testPrincipal({
      userId: 1,
      orgId: 50,
      orgType: 5, // Support Service with 0 member practices
      isAdmin: true,
      roleKeys: ['org_admin'],
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['operational.facilities.manage']).toEqual({
      granted: true,
      visible: false,
      reason: 'no-operational-scope',
    })
    expect(access.decisions?.['operational.staff.manage']).toEqual({
      granted: true,
      visible: true,
    })
    expect(access.features).toContain('operational.staff.manage')
  })

  it('enforcing: phi-restricted wins before networkAssigned check for a business PHI feature', async () => {
    vi.spyOn(networkAssignedCatalog, 'personAssignmentDecision').mockImplementation(
      (key, orgType, isPracticeGroup) => {
        if (key === 'marketing.support_lists') {
          return { applies: true, required: true, scope: 'practice-list' }
        }
        return personAssignmentFor(key, orgType, isPracticeGroup)
      },
    )
    mockRoleEligible.mockImplementation(async (k) => k === 'marketing.support_lists')
    mockAssignments.mockResolvedValue(new Map())
    const p = testPrincipal({
      userId: 1,
      orgId: 1,
      orgType: 1,
      orgIsPracticeGroup: false,
      isAdmin: true,
      roleKeys: ['org_admin'],
      canAccessPhi: false,
    })
    const access = await resolveEffectiveFeatures(ds, p)
    expect(access.decisions?.['marketing.support_lists']).toEqual({
      granted: false,
      visible: false,
      reason: 'phi-restricted',
    })
  })
})
