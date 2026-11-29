import {
  deriveChildCreationActions,
  orgHasOwnershipChildren,
  orgHasOwnershipParent,
} from '@/components/admin/orgs/childCreation'
import { ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY, type OrgResponse } from '@quiver/types'
import { describe, expect, it } from 'vitest'

const networkType = ORG_TYPE_BY_KEY.get('network')!.code
const audType = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const portfolio = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code

function org(partial: Partial<OrgResponse> & Pick<OrgResponse, 'id' | 'type'>): OrgResponse {
  return {
    slug: 'x',
    name: 'X',
    isHipaaCe: false,
    ehrSystem: null,
    ehrPracticeId: null,
    isPracticeGroup: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    ...partial,
  }
}

describe('deriveChildCreationActions', () => {
  it('returns practice and practice group for an ownership network', () => {
    const actions = deriveChildCreationActions(org({ id: 1, type: networkType }))
    expect(actions.map((a) => a.scenarioId)).toEqual(['owned_clinic', 'practice_group'])
  })

  it('returns member practice only for a practice group', () => {
    const actions = deriveChildCreationActions(
      org({ id: 1, type: networkType, isPracticeGroup: true }),
    )
    expect(actions).toEqual([{ scenarioId: 'owned_clinic', title: 'Create member practice' }])
  })

  it('returns none for a practice or deactivated network', () => {
    expect(deriveChildCreationActions(org({ id: 1, type: audType }))).toEqual([])
    expect(
      deriveChildCreationActions(
        org({ id: 1, type: networkType, deactivatedAt: '2026-01-01T00:00:00.000Z' }),
      ),
    ).toEqual([])
  })
})

describe('ownership parent/children helpers', () => {
  const parent = org({ id: 1, type: networkType })
  const child = org({ id: 2, type: audType })
  const rel = {
    id: 1,
    slug: 'r',
    sourceOrgId: 1,
    sourceOrgSlug: 'parent',
    targetOrgId: 2,
    targetOrgSlug: 'child',
    context: portfolio,
    isHipaaBa: false,
    metadata: null,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
  }

  it('detects parent and children', () => {
    expect(orgHasOwnershipParent(child, [rel])).toBe(true)
    expect(orgHasOwnershipChildren(parent, [rel])).toBe(true)
    expect(orgHasOwnershipParent(parent, [rel])).toBe(false)
    expect(orgHasOwnershipChildren(child, [rel])).toBe(false)
  })
})
