import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import type { CdrEhrUserResponse } from '@quiver/types'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'

export function cdrEhrUserToResponse(user: CdrEhrUser): CdrEhrUserResponse {
  return {
    id: user.id,
    slug: user.slug,
    givenName: user.givenName,
    familyName: user.familyName,
    fullName: user.fullName,
    email: user.email,
    title: user.title,
    roleCode: user.roleCode,
    isProvider: user.isProvider,
    isProviderOverridden: user.isProviderOverridden,
    deactivatedAt: user.deactivatedAt != null ? user.deactivatedAt.toISOString() : null,
    ehrUpdatedAt: user.ehrUpdatedAt != null ? user.ehrUpdatedAt.toISOString() : null,
  }
}

/**
 * When a Quiver user and EHR staff row share the same email in an org, persist the
 * optional membership link if not already set.
 */
export async function linkMembershipToEhrUserByEmail(
  em: EntityManager,
  orgId: number,
  cdrEhrUser: CdrEhrUser,
): Promise<void> {
  const email = cdrEhrUser.email?.trim().toLowerCase()
  if (email == null || email.length === 0) {
    return
  }

  const user = await em
    .getRepository(User)
    .createQueryBuilder('u')
    .innerJoin(
      UserOrgMembership,
      'm',
      'm.userId = u.id AND m.orgId = :orgId AND m.deactivatedAt IS NULL',
      { orgId },
    )
    .where('LOWER(u.email) = :email', { email })
    .getOne()

  if (user == null) {
    return
  }

  const membership = await em.getRepository(UserOrgMembership).findOne({
    where: { userId: user.id, orgId, deactivatedAt: IsNull() },
  })
  if (membership == null || membership.cdrEhrUserId != null) {
    return
  }

  membership.cdrEhrUserId = cdrEhrUser.id
  await em.save(membership)
}

export class CdrEhrUserService {
  constructor(private readonly dataSource: DataSource) {}

  async listForOrg(
    orgId: number,
    filters: { includeDeactivated?: boolean; isProvider?: boolean },
  ): Promise<CdrEhrUserResponse[]> {
    const qb = this.dataSource
      .getRepository(CdrEhrUser)
      .createQueryBuilder('u')
      .where('u.orgId = :orgId', { orgId })

    if (!filters.includeDeactivated) {
      qb.andWhere('u.deactivatedAt IS NULL')
    }
    if (filters.isProvider === true) {
      qb.andWhere('u.isProvider = :isProvider', { isProvider: true })
    } else if (filters.isProvider === false) {
      qb.andWhere('u.isProvider = :isProvider', { isProvider: false })
    }

    qb.orderBy('u.fullName', 'ASC')
      .addOrderBy('u.familyName', 'ASC')
      .addOrderBy('u.givenName', 'ASC')
      .addOrderBy('u.id', 'ASC')

    const rows = await qb.getMany()
    return rows.map(cdrEhrUserToResponse)
  }

  async updateProvider(
    orgId: number,
    slug: string,
    isProvider: boolean,
  ): Promise<{ updated: CdrEhrUserResponse; previousIsProvider: boolean } | null> {
    return this.dataSource.transaction(async (em) => {
      const repo = em.getRepository(CdrEhrUser)
      const existing = await repo.findOne({ where: { orgId, slug } })
      if (existing == null) {
        return null
      }
      const previousIsProvider = existing.isProvider
      existing.isProvider = isProvider
      existing.isProviderOverridden = true
      const saved = await repo.save(existing)
      await linkMembershipToEhrUserByEmail(em, orgId, saved)
      return { updated: cdrEhrUserToResponse(saved), previousIsProvider }
    })
  }
}

export function createCdrEhrUserService(dataSource: DataSource): CdrEhrUserService {
  return new CdrEhrUserService(dataSource)
}
