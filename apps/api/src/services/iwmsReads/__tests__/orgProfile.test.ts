import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import { Org } from '../../../entities/Org'
import { OrgOperationalProfile } from '../../../entities/OrgOperationalProfile'
import { readableOpsScope } from '../../operational/readableOpsScope'
import { getOrgProfile } from '../orgProfile'

vi.mock('../../operational/readableOpsScope', () => ({
  readableOpsScope: vi.fn(),
}))

const created = new Date('2026-01-01T00:00:00Z')
const PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const NETWORK_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

function profile() {
  return {
    id: 7,
    slug: 'prof7',
    orgId: 4,
    legalNames: null,
    dbaNames: null,
    taxId: null,
    entityStructure: null,
    yearFounded: null,
    hqAddressLine1: null,
    hqAddressLine2: null,
    hqCity: null,
    hqState: null,
    hqPostalCode: null,
    hqCountry: null,
    acquisitionDate: null,
    notes: null,
    ownerContactId: 9,
    primaryContactId: null,
    deactivatedAt: null,
    createdAt: created,
    updatedAt: created,
  }
}

function dataSource(org: unknown, row: unknown): DataSource {
  return {
    getRepository: (entity: unknown) => ({
      findOne: async () => (entity === Org ? org : entity === OrgOperationalProfile ? row : null),
      find: async () => [{ id: 9, slug: 'con9' }],
    }),
  } as unknown as DataSource
}

function scope(selfType: number) {
  return {
    self: {
      id: 4,
      slug: 'prac4',
      name: 'Main',
      type: selfType,
      ehrSystem: null,
      ehrPracticeId: null,
    },
    practices: [
      {
        id: 5,
        slug: 'prac5',
        name: 'Child',
        type: PRACTICE_TYPE,
        ehrSystem: null,
        ehrPracticeId: null,
      },
    ],
    coverageNetworks: [],
    scopeOrgIds: [4, 5],
    canOwnNetworkScope: true,
    operationalScopeOrgCount: 1,
  }
}

const principal = testPrincipal({ userId: 1, orgId: 4 })
const noScope = testPrincipal({ userId: 1, orgId: 4, nonclinicalScope: { kind: 'none' } })
const practiceOrg = { id: 4, type: PRACTICE_TYPE, isPracticeGroup: false }

describe('org profile read', () => {
  it('denies a caller without a non-clinical grant and marks the scope denial', async () => {
    const result = await getOrgProfile(dataSource(practiceOrg, null), noScope, {
      ownerPracticeSlug: null,
    })
    expect(result).toMatchObject({
      kind: 'problem',
      status: 403,
      type: '/problems/operating-unit-scope-required',
      scopeDenial: true,
    })
  })

  it('returns 404 when the ops scope or the named practice is missing', async () => {
    vi.mocked(readableOpsScope).mockResolvedValueOnce(null)
    const noOrg = await getOrgProfile(dataSource(null, null), principal, {
      ownerPracticeSlug: 'prac5',
    })
    vi.mocked(readableOpsScope).mockResolvedValueOnce(scope(NETWORK_TYPE))
    const noPractice = await getOrgProfile(dataSource(null, null), principal, {
      ownerPracticeSlug: 'nope',
    })
    expect(noOrg).toEqual({
      kind: 'problem',
      status: 404,
      type: '/problems/not-found',
      title: 'Organization not found',
    })
    expect(noPractice).toMatchObject({ status: 404, title: 'Practice not found: nope' })
  })

  it('returns 404 for a missing effective org and 400 for a non-group Network', async () => {
    const noOrg = await getOrgProfile(dataSource(null, null), principal, {
      ownerPracticeSlug: null,
    })
    const network = await getOrgProfile(
      dataSource({ id: 4, type: NETWORK_TYPE, isPracticeGroup: false }, null),
      principal,
      { ownerPracticeSlug: null },
    )
    expect(noOrg).toMatchObject({ status: 404, title: 'Organization not found' })
    expect(network).toMatchObject({
      status: 400,
      type: '/problems/bad-request',
      detail:
        'ownerPracticeSlug is required when operating as a Network that is not a practice group',
    })
  })

  it('returns the empty shape when no profile exists for a scoped practice', async () => {
    vi.mocked(readableOpsScope).mockResolvedValueOnce(scope(NETWORK_TYPE))
    const result = await getOrgProfile(dataSource(null, null), principal, {
      ownerPracticeSlug: 'prac5',
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: { id: null, orgId: 5, hqCountry: 'US', createdAt: null },
    })
  })

  it('returns the profile with contact slugs', async () => {
    const result = await getOrgProfile(dataSource(practiceOrg, profile()), principal, {
      ownerPracticeSlug: null,
    })
    expect(result).toMatchObject({
      kind: 'ok',
      body: { slug: 'prof7', ownerContactSlug: 'con9', primaryContactSlug: null, legalNames: [] },
    })
  })
})
