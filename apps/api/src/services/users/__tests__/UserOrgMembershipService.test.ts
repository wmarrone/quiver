import { describe, expect, it } from 'vitest'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { Org } from '../../../entities/Org'
import { User } from '../../../entities/User'
import { UserOrgMembership } from '../../../entities/UserOrgMembership'
import { computeNeedsOrgSelection, resolveHomeOrgForUser } from '../UserOrgMembershipService'

type OrgFix = {
  id: number
  slug: string
  name: string
  type: number
  isPracticeGroup?: boolean
  deactivatedAt: Date | null
}

type MemFix = {
  userId: number
  orgId: number
  isAdmin: boolean
  isProvider: boolean
  deactivatedAt: Date | null
}

function source(orgs: OrgFix[], memberships: MemFix[]) {
  let builders = 0
  let finds = 0
  const dataSource = {
    getRepository(entity: object) {
      if (entity === UserOrgMembership) {
        return {
          createQueryBuilder() {
            builders += 1
            const clauses: string[] = []
            const params: Record<string, unknown> = {}
            const qb = {
              innerJoin() {
                return qb
              },
              select() {
                return qb
              },
              addSelect() {
                return qb
              },
              where(sql: string, bound?: Record<string, unknown>) {
                clauses.push(sql)
                Object.assign(params, bound)
                return qb
              },
              andWhere(sql: string, bound?: Record<string, unknown>) {
                clauses.push(sql)
                Object.assign(params, bound)
                return qb
              },
              orderBy() {
                return qb
              },
              async getRawOne() {
                return matched()[0]
              },
              async getRawMany() {
                return matched()
              },
            }
            function matched() {
              return memberships.flatMap((membership) => {
                if (membership.userId !== params.userId || membership.deactivatedAt != null)
                  return []
                const org = orgs.find(
                  (row) => row.id === membership.orgId && row.deactivatedAt == null,
                )
                if (org == null) return []
                if (
                  clauses.some((clause) => clause.includes('o.type !=')) &&
                  org.type === params.platform
                ) {
                  return []
                }
                if (
                  clauses.some((clause) => clause.includes('o.slug =')) &&
                  org.slug !== params.slug
                ) {
                  return []
                }
                if (
                  clauses.some((clause) => clause.includes('o.id =')) &&
                  org.id !== params.orgId
                ) {
                  return []
                }
                return [
                  {
                    orgId: org.id,
                    orgSlug: org.slug,
                    orgName: org.name,
                    orgType: org.type,
                    isPracticeGroup: org.isPracticeGroup ?? false,
                    isAdmin: membership.isAdmin,
                    isProvider: membership.isProvider,
                    ehrSystem: null,
                    ehrPracticeId: null,
                  },
                ]
              })
            }
            return qb
          },
          findOne: async (opts: { where: { userId?: number; orgId?: number } }) => {
            finds += 1
            const where = opts.where
            return (
              memberships.find(
                (membership) =>
                  membership.userId === where.userId &&
                  membership.orgId === where.orgId &&
                  membership.deactivatedAt == null,
              ) ?? null
            )
          },
        }
      }
      if (entity === Org) {
        return {
          findOne: async (opts: { where: { id: number } }) => {
            finds += 1
            const org = orgs.find((row) => row.id === opts.where.id && row.deactivatedAt == null)
            if (org == null) return null
            const row = new Org()
            row.id = org.id
            row.slug = org.slug
            row.type = org.type
            row.isPracticeGroup = org.isPracticeGroup ?? false
            row.deactivatedAt = null
            return row
          },
        }
      }
      throw new Error(`unexpected repository ${String(entity)}`)
    },
  }
  return {
    dataSource: dataSource as unknown as DataSource,
    builders: () => builders,
    finds: () => finds,
  }
}

function asUser(id: number, org: OrgFix): User {
  const row = new Org()
  row.id = org.id
  row.slug = org.slug
  row.type = org.type
  row.isPracticeGroup = org.isPracticeGroup ?? false
  row.deactivatedAt = org.deactivatedAt
  const user = new User()
  user.id = id
  user.orgId = org.id
  user.org = row
  return user
}

const practice: OrgFix = {
  id: 7,
  slug: 'home',
  name: 'Home',
  type: 2,
  deactivatedAt: null,
}
const other: OrgFix = {
  id: 8,
  slug: 'north',
  name: 'North',
  type: 2,
  deactivatedAt: null,
}
const platform: OrgFix = {
  id: 1,
  slug: 'platform',
  name: 'Platform',
  type: PLATFORM_ORG_TYPE_CODE,
  deactivatedAt: null,
}

describe('resolveHomeOrgForUser', () => {
  it('accepts a platform hat by id and rejects that org by slug', async () => {
    const db = source(
      [practice, platform],
      [
        { userId: 3, orgId: 7, isAdmin: false, isProvider: true, deactivatedAt: null },
        { userId: 3, orgId: 1, isAdmin: true, isProvider: false, deactivatedAt: null },
      ],
    )
    const user = asUser(3, practice)
    const byId = await resolveHomeOrgForUser(db.dataSource, user, platform.id, { strict: true })
    expect(byId).toEqual({
      kind: 'ok',
      home: {
        orgId: 1,
        orgSlug: 'platform',
        orgType: PLATFORM_ORG_TYPE_CODE,
        isPracticeGroup: false,
        isAdmin: true,
        isProvider: false,
      },
    })
    const bySlug = await resolveHomeOrgForUser(db.dataSource, user, undefined, {
      strict: true,
      orgSlug: 'platform',
    })
    expect(bySlug).toEqual({ kind: 'miss' })
  })

  it('serves a live hat when the default membership is dead, in strict and non-strict mode', async () => {
    const db = source(
      [practice, other],
      [
        { userId: 3, orgId: 7, isAdmin: false, isProvider: false, deactivatedAt: new Date() },
        { userId: 3, orgId: 8, isAdmin: true, isProvider: false, deactivatedAt: null },
      ],
    )
    const user = asUser(3, practice)
    const strict = await resolveHomeOrgForUser(db.dataSource, user, other.id, { strict: true })
    expect(strict).toMatchObject({ kind: 'ok', home: { orgId: 8, isAdmin: true } })
    expect(db.finds()).toBe(0)
    const loose = await resolveHomeOrgForUser(db.dataSource, user, other.id)
    expect(loose).toMatchObject({ kind: 'ok', home: { orgId: 8, orgSlug: 'north' } })
  })

  it('falls back to the default org for a stale hat outside strict mode', async () => {
    const db = source(
      [practice, other],
      [
        { userId: 3, orgId: 7, isAdmin: false, isProvider: true, deactivatedAt: null },
        { userId: 3, orgId: 8, isAdmin: true, isProvider: false, deactivatedAt: null },
      ],
    )
    const user = asUser(3, practice)
    const stale = await resolveHomeOrgForUser(db.dataSource, user, 999)
    expect(stale).toEqual({
      kind: 'ok',
      home: {
        orgId: 7,
        orgSlug: 'home',
        orgType: 2,
        isPracticeGroup: false,
        isAdmin: false,
        isProvider: true,
      },
    })
    const strictMiss = await resolveHomeOrgForUser(db.dataSource, user, 999, { strict: true })
    expect(strictMiss).toEqual({ kind: 'miss' })
    expect(await computeNeedsOrgSelection(db.dataSource, 3, 999)).toBe(true)
    expect(await computeNeedsOrgSelection(db.dataSource, 3, other.id)).toBe(false)
  })

  it('returns no_principal for a dead default org before any hat, and for a dead default membership with nothing chosen', async () => {
    const deadOrg = { ...practice, deactivatedAt: new Date() }
    const deadOrgDb = source(
      [deadOrg, other],
      [{ userId: 3, orgId: 8, isAdmin: true, isProvider: false, deactivatedAt: null }],
    )
    const beforeHat = await resolveHomeOrgForUser(
      deadOrgDb.dataSource,
      asUser(3, deadOrg),
      other.id,
      {
        strict: true,
      },
    )
    expect(beforeHat).toEqual({ kind: 'no_principal' })
    expect(deadOrgDb.builders()).toBe(0)

    const deadMembership = source(
      [practice],
      [{ userId: 3, orgId: 7, isAdmin: true, isProvider: false, deactivatedAt: new Date() }],
    )
    const nothingChosen = await resolveHomeOrgForUser(
      deadMembership.dataSource,
      asUser(3, practice),
    )
    expect(nothingChosen).toEqual({ kind: 'no_principal' })
  })

  it('does not ask for org selection when one membership remains', async () => {
    const db = source(
      [practice],
      [{ userId: 3, orgId: 7, isAdmin: true, isProvider: false, deactivatedAt: null }],
    )
    expect(await computeNeedsOrgSelection(db.dataSource, 3, 999)).toBe(false)
  })
})
