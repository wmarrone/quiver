import { describe, expect, it } from 'vitest'
import { ORG_TYPE_BY_KEY, personAssignmentFor, type FeatureKey } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { FeatureAccessResolver } from '../../../services/featureAccess/FeatureAccessResolver'
import {
  resolveAssignedPracticesForAny,
  type RoleEligibility,
} from '../../../services/featureAccess/resolveAssignedPractices'
import { testPrincipal } from '../../testPrincipal'
import { makeGrantDataSource, type AssignmentRow, type GrantRow } from './grantDataSource'

const NETWORK = ORG_TYPE_BY_KEY.get('network')!.code
const AUDIOLOGY = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT = ORG_TYPE_BY_KEY.get('ent_practice')!.code
const SUPPORT = ORG_TYPE_BY_KEY.get('support_service')!.code
const INVESTOR = ORG_TYPE_BY_KEY.get('investor')!.code
const PLATFORM = ORG_TYPE_BY_KEY.get('platform')!.code

const HATS = [
  { name: 'network', type: NETWORK, group: false, adminRole: 'org_admin', userRole: 'org_user' },
  {
    name: 'practice-group',
    type: NETWORK,
    group: true,
    adminRole: 'practice_manager',
    userRole: 'practice_pcc',
  },
  {
    name: 'audiology',
    type: AUDIOLOGY,
    group: false,
    adminRole: 'practice_manager',
    userRole: 'practice_provider',
  },
  {
    name: 'ent',
    type: ENT,
    group: false,
    adminRole: 'practice_manager',
    userRole: 'practice_pcc',
  },
  { name: 'support', type: SUPPORT, group: false, adminRole: 'org_admin', userRole: 'org_user' },
  { name: 'investor', type: INVESTOR, group: false, adminRole: 'org_admin', userRole: 'org_user' },
  {
    name: 'platform',
    type: PLATFORM,
    group: false,
    adminRole: 'platform_admin',
    userRole: 'platform_user',
  },
] as const

const KEYS: FeatureKey[] = [
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'vcp.calculator',
  'vcp.planner',
  'operational.facilities.manage',
]

function principalFor(hat: (typeof HATS)[number], role: string) {
  return testPrincipal({
    userId: 7,
    orgId: 40,
    orgType: hat.type,
    orgIsPracticeGroup: hat.group,
    isAdmin: role.includes('admin') || role === 'practice_manager',
    isProvider: role === 'practice_provider',
    roleKeys: [role as 'org_admin'],
    homeOrgType: hat.type,
    homeOrgIsPracticeGroup: hat.group,
  })
}

describe('person assignment resolver', () => {
  it.each(HATS)('decides $name keys for a row, no row, and a ceiling that is off', async (hat) => {
    for (const key of KEYS) {
      const decision = personAssignmentFor(key, hat.type, hat.group)
      if (!decision.required) continue
      const grants: GrantRow[] = [
        { orgId: 40, roleKey: hat.adminRole, featureKey: key, enabled: true },
      ]
      const withRow: AssignmentRow[] = [
        { userId: 7, orgId: 40, featureKey: key, allPractices: true },
      ]
      const granted = await new FeatureAccessResolver(
        makeGrantDataSource(grants, withRow),
        principalFor(hat, hat.adminRole),
      ).evaluateFeatureGrant(key)
      expect(granted, `${hat.name} ${key} row`).toEqual({ granted: true })

      const missing = await new FeatureAccessResolver(
        makeGrantDataSource(grants, []),
        principalFor(hat, hat.adminRole),
      ).evaluateFeatureGrant(key)
      expect(missing, `${hat.name} ${key} no row`).toEqual({
        granted: false,
        reason: 'not-assigned',
      })

      const ceilingOff = await new FeatureAccessResolver(
        makeGrantDataSource(
          [{ orgId: 40, roleKey: hat.adminRole, featureKey: key, enabled: false }],
          withRow,
        ),
        principalFor(hat, hat.adminRole),
      ).evaluateFeatureGrant(key)
      expect(ceilingOff, `${hat.name} ${key} ceiling off`).toEqual({
        granted: false,
        reason: 'not-granted',
      })
    }
  })
})

describe('practice scope contract', () => {
  it('does no I/O when no requested key can narrow the hat', async () => {
    const principal = testPrincipal({ userId: 1, orgId: 10, orgType: AUDIOLOGY })
    const db = {
      getRepository() {
        throw new Error('practice scope queried')
      },
    } as unknown as DataSource
    const eligibility: RoleEligibility = async () => {
      throw new Error('eligibility queried')
    }
    const scope = await resolveAssignedPracticesForAny(db, principal, ['vcp.planner'], eligibility)
    expect(scope).toEqual({ kind: 'unrestricted' })
  })

  it('returns none when a practice-list key is requested and the ceiling is off', async () => {
    const principal = testPrincipal({
      userId: 1,
      orgId: 10,
      orgType: NETWORK,
      orgIsPracticeGroup: false,
    })
    let queried = false
    const db = {
      getRepository() {
        queried = true
        return { find: async () => [] }
      },
    } as unknown as DataSource
    const scope = await resolveAssignedPracticesForAny(
      db,
      principal,
      ['vcp.planner'],
      async () => false,
    )
    expect(scope).toEqual({ kind: 'none' })
    expect(queried).toBe(false)
  })
})
