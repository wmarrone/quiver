import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { AuthDomain } from '../../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../../entities/AuthDomainOrgMembership'
import { Org } from '../../../entities/Org'
import { User } from '../../../entities/User'
import { UserOrgMembership } from '../../../entities/UserOrgMembership'
import { listUsersForAuthDomain } from '../AuthDomainMembershipService'

function org(id: number, slug: string, name: string): Org {
  return Object.assign(new Org(), { id, slug, name, type: 2, deactivatedAt: null })
}

function user(id: number, slug: string, email: string, orgId: number): User {
  return Object.assign(new User(), {
    id,
    slug,
    email,
    firstName: 'Pending',
    lastName: 'User',
    orgId,
    provisioningStatus: 2,
    deactivatedAt: null,
  })
}

function affiliation(authDomainId: number, orgId: number): AuthDomainOrgMembership {
  return Object.assign(new AuthDomainOrgMembership(), { authDomainId, orgId, isOwner: false })
}

type Fixture = {
  users: User[]
  orgs: Org[]
  affiliations: AuthDomainOrgMembership[]
  memberships: { userId: number; orgSlug: string; orgName: string }[]
}

function dataSource(f: Fixture): DataSource {
  return {
    getRepository(entity: EntityTarget<object>) {
      if (entity === User) {
        const qb = {
          where: () => qb,
          andWhere: () => qb,
          orderBy: () => qb,
          getMany: async () => f.users,
        }
        return { createQueryBuilder: () => qb }
      }
      if (entity === AuthDomainOrgMembership) {
        return { find: async () => f.affiliations }
      }
      if (entity === Org) {
        return { find: async () => f.orgs }
      }
      if (entity === UserOrgMembership) {
        const qb = {
          innerJoin: () => qb,
          select: () => qb,
          addSelect: () => qb,
          where: () => qb,
          andWhere: () => qb,
          orderBy: () => qb,
          getRawMany: async () => f.memberships,
        }
        return { createQueryBuilder: () => qb }
      }
      throw new Error(`unexpected entity ${String(entity)}`)
    },
  } as unknown as DataSource
}

const authDomain = Object.assign(new AuthDomain(), { id: 9, domain: 'acme.example' })

describe('listUsersForAuthDomain', () => {
  it('flags a user whose home org is not a co-tenant of the domain', async () => {
    const ds = dataSource({
      users: [
        user(1, 'u-platform', 'pat@acme.example', 100),
        user(2, 'u-acme', 'sam@acme.example', 20),
      ],
      orgs: [org(100, 'platform', 'Platform'), org(20, 'acme', 'Acme')],
      affiliations: [affiliation(9, 20)],
      memberships: [
        { userId: 1, orgSlug: 'platform', orgName: 'Platform' },
        { userId: 2, orgSlug: 'acme', orgName: 'Acme' },
      ],
    })

    const rows = await listUsersForAuthDomain(ds, authDomain, false)

    const platformHomed = rows.find((r) => r.slug === 'u-platform')!
    expect(platformHomed.homeOrgSlug).toBe('platform')
    expect(platformHomed.homeOrgAffiliated).toBe(false)
    expect(rows.find((r) => r.slug === 'u-acme')!.homeOrgAffiliated).toBe(true)
  })

  it('returns each user’s active memberships and provisioning status', async () => {
    const ds = dataSource({
      users: [user(2, 'u-acme', 'sam@acme.example', 20)],
      orgs: [org(20, 'acme', 'Acme')],
      affiliations: [affiliation(9, 20)],
      memberships: [
        { userId: 2, orgSlug: 'acme', orgName: 'Acme' },
        { userId: 2, orgSlug: 'sibling', orgName: 'Sibling' },
      ],
    })

    const rows = await listUsersForAuthDomain(ds, authDomain, false)

    expect(rows).toHaveLength(1)
    expect(rows[0]!.provisioningStatus).toBe('invited')
    expect(rows[0]!.memberships.map((m) => m.orgSlug)).toEqual(['acme', 'sibling'])
  })
})
