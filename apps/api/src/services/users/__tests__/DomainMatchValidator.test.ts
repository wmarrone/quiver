import { describe, expect, it } from 'vitest'
import type { DataSource, EntityTarget } from 'typeorm'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { AuthDomain } from '../../../entities/AuthDomain'
import { AuthDomainOrgMembership } from '../../../entities/AuthDomainOrgMembership'
import { Org } from '../../../entities/Org'
import { assertEmailMatchesOrgAuthDomain, DomainNotAllowedError } from '../DomainMatchValidator'

function org(id: number, type: number): Org {
  return Object.assign(new Org(), { id, type, slug: `org${id}`, deactivatedAt: null })
}

function authDomain(id: number, domain: string): AuthDomain {
  return Object.assign(new AuthDomain(), {
    id,
    domain,
    syncStatus: 'active',
    deactivatedAt: null,
  })
}

function dataSource(opts: {
  org: Org | null
  authDomain: AuthDomain | null
  membershipHit: boolean
}): DataSource {
  return {
    getRepository(entity: EntityTarget<object>) {
      if (entity === Org) {
        return {
          findOne: async () => opts.org,
        }
      }
      if (entity === AuthDomain) {
        return {
          findOne: async () => opts.authDomain,
        }
      }
      if (entity === AuthDomainOrgMembership) {
        return {
          createQueryBuilder: () => {
            const qb = {
              innerJoin: () => qb,
              where: () => qb,
              andWhere: () => qb,
              getOne: async () => (opts.membershipHit ? { orgId: opts.org?.id } : null),
            }
            return qb
          },
        }
      }
      throw new Error(`unexpected entity ${String(entity)}`)
    },
  } as unknown as DataSource
}

describe('assertEmailMatchesOrgAuthDomain', () => {
  it('rejects Platform when an active auth domain exists and Platform is not a co-tenant', async () => {
    const ds = dataSource({
      org: org(1, PLATFORM_ORG_TYPE_CODE),
      authDomain: authDomain(9, 'acme.example'),
      membershipHit: false,
    })
    await expect(assertEmailMatchesOrgAuthDomain(ds, 1, 'pat@acme.example')).rejects.toBeInstanceOf(
      DomainNotAllowedError,
    )
  })

  it('allows an affiliated co-tenant when an active auth domain exists', async () => {
    const ds = dataSource({
      org: org(2, 2),
      authDomain: authDomain(9, 'acme.example'),
      membershipHit: true,
    })
    await expect(
      assertEmailMatchesOrgAuthDomain(ds, 2, 'pat@acme.example'),
    ).resolves.toBeUndefined()
  })

  it('allows Platform when no active auth domain is bound to the email', async () => {
    const ds = dataSource({
      org: org(1, PLATFORM_ORG_TYPE_CODE),
      authDomain: null,
      membershipHit: false,
    })
    await expect(
      assertEmailMatchesOrgAuthDomain(ds, 1, 'staff@unbound.example'),
    ).resolves.toBeUndefined()
  })

  it('rejects a non-platform org when no active auth domain exists', async () => {
    const ds = dataSource({
      org: org(2, 2),
      authDomain: null,
      membershipHit: false,
    })
    await expect(
      assertEmailMatchesOrgAuthDomain(ds, 2, 'alice@evil-not-allowed.example'),
    ).rejects.toBeInstanceOf(DomainNotAllowedError)
  })
})
