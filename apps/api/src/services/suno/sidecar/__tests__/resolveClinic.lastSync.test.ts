import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { Location } from '../../../../entities/Location'
import { LocationEhrLink } from '../../../../entities/LocationEhrLink'
import { Org } from '../../../../entities/Org'
import { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import { resolveSunoSidecarClinic } from '../resolveClinic'

vi.mock('../../../authz/CrossOrgAccessResolver', () => ({
  CrossOrgAccessResolver: class {
    canAccessOrg = vi.fn(async (_homeOrgId: number, targetOrgId: number) => targetOrgId !== 99)
  },
}))

function buildDataSource(fixtures: {
  links: Array<{ orgId: number; locationId: number }>
  orgs: Array<{ id: number; slug: string; name: string }>
  locations: Array<{ id: number; slug: string; name: string }>
  connections: Array<{ orgId: number; lastSyncAt: Date | null; lastSyncStatus: string | null }>
}) {
  const connFind = vi.fn(async () => fixtures.connections)
  const ds = {
    getRepository(entity: unknown) {
      if (entity === LocationEhrLink) return { find: vi.fn(async () => fixtures.links) }
      if (entity === Org) return { find: vi.fn(async () => fixtures.orgs) }
      if (entity === Location) return { find: vi.fn(async () => fixtures.locations) }
      if (entity === OrgEhrConnection) return { find: connFind }
      throw new Error(`Unexpected repository: ${String(entity)}`)
    },
  } as unknown as DataSource
  return { ds, connFind }
}

describe('resolveSunoSidecarClinic lastSyncAt / lastSyncStatus (QVR-245 AC 7)', () => {
  const actor = { homeOrgId: 10, isAdmin: false, isPlatformAdmin: false }

  it('attaches independent lastSyncAt and lastSyncStatus per accessible org match', async () => {
    const syncA = new Date('2026-12-09T17:30:00.000Z')
    const syncB = new Date('2026-12-09T17:40:00.000Z')
    const { ds, connFind } = buildDataSource({
      links: [
        { orgId: 10, locationId: 101 },
        { orgId: 20, locationId: 201 },
        { orgId: 30, locationId: 301 },
        { orgId: 99, locationId: 991 },
      ],
      orgs: [
        { id: 10, slug: 'orgalpha0000000000000001', name: 'Alpha Clinic' },
        { id: 20, slug: 'orgbravo0000000000000002', name: 'Bravo Clinic' },
        { id: 30, slug: 'orgcharl0000000000000003', name: 'Charlie Clinic' },
        { id: 99, slug: 'orghidde0000000000000099', name: 'Hidden Clinic' },
      ],
      locations: [
        { id: 101, slug: 'localpha0000000000000001', name: 'Alpha Main' },
        { id: 201, slug: 'locbravo0000000000000002', name: 'Bravo Main' },
        { id: 301, slug: 'loccharl0000000000000003', name: 'Charlie Main' },
        { id: 991, slug: 'lochidde0000000000000099', name: 'Hidden Main' },
      ],
      connections: [
        { orgId: 10, lastSyncAt: syncA, lastSyncStatus: 'succeeded' },
        { orgId: 20, lastSyncAt: syncB, lastSyncStatus: 'partial' },
      ],
    })

    const res = await resolveSunoSidecarClinic(ds, actor, '9000001')

    expect(connFind).toHaveBeenCalledTimes(1)
    expect(res).toEqual({
      kind: 'linked',
      matches: [
        {
          orgSlug: 'orgalpha0000000000000001',
          orgName: 'Alpha Clinic',
          locationSlug: 'localpha0000000000000001',
          locationName: 'Alpha Main',
          lastSyncAt: '2026-12-09T17:30:00.000Z',
          lastSyncStatus: 'succeeded',
        },
        {
          orgSlug: 'orgbravo0000000000000002',
          orgName: 'Bravo Clinic',
          locationSlug: 'locbravo0000000000000002',
          locationName: 'Bravo Main',
          lastSyncAt: null,
          lastSyncStatus: 'partial',
        },
        {
          orgSlug: 'orgcharl0000000000000003',
          orgName: 'Charlie Clinic',
          locationSlug: 'loccharl0000000000000003',
          locationName: 'Charlie Main',
          lastSyncAt: null,
          lastSyncStatus: null,
        },
      ],
    })
  })

  it('skips OrgEhrConnection query when caller has no access to any linked org', async () => {
    const { ds, connFind } = buildDataSource({
      links: [{ orgId: 99, locationId: 991 }],
      orgs: [{ id: 99, slug: 'orghidde0000000000000099', name: 'Hidden Clinic' }],
      locations: [{ id: 991, slug: 'lochidde0000000000000099', name: 'Hidden Main' }],
      connections: [],
    })

    const res = await resolveSunoSidecarClinic(ds, actor, '9000001')
    expect(res).toEqual({ kind: 'no_access' })
    expect(connFind).not.toHaveBeenCalled()
  })
})
