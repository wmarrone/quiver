import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'

export type ResolvedHomeOrg = {
  orgId: number
  orgSlug: string
  orgType: number
  isAdmin: boolean
  isProvider: boolean
}

export type UserOrgMembershipSummary = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isAdmin: boolean
  isProvider: boolean
}

export function sessionActiveOrgId(req: Express.Request): number | undefined {
  const s = req.session as { activeOrgId?: number } | null | undefined
  const v = s?.activeOrgId
  return typeof v === 'number' && Number.isFinite(v) ? v : undefined
}

export function setSessionActiveOrgId(req: Express.Request, orgId: number | null): void {
  const s = req.session as { activeOrgId?: number }
  if (orgId == null) {
    delete s.activeOrgId
  } else {
    s.activeOrgId = orgId
  }
}

export async function listActiveMembershipsForUser(
  dataSource: DataSource,
  userId: number,
): Promise<UserOrgMembershipSummary[]> {
  const rows = await dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(Org, 'o', 'o.id = m.orgId AND o.deactivatedAt IS NULL')
    .select([
      'm.orgId AS orgId',
      'm.isAdmin AS isAdmin',
      'm.isProvider AS isProvider',
      'o.slug AS orgSlug',
      'o.name AS orgName',
      'o.type AS orgType',
    ])
    .where('m.userId = :userId', { userId })
    .andWhere('m.deactivatedAt IS NULL')
    .orderBy('o.name', 'ASC')
    .getRawMany<{
      orgId: number
      orgSlug: string
      orgName: string
      orgType: number
      isAdmin: number | boolean
      isProvider: number | boolean
    }>()

  return rows.map((r) => ({
    orgId: r.orgId,
    orgSlug: r.orgSlug,
    orgName: r.orgName,
    orgType: r.orgType,
    isAdmin: Boolean(r.isAdmin),
    isProvider: Boolean(r.isProvider),
  }))
}

export async function userHasActiveMembership(
  dataSource: DataSource,
  userId: number,
  orgId: number,
): Promise<boolean> {
  const count = await dataSource.getRepository(UserOrgMembership).count({
    where: { userId, orgId, deactivatedAt: IsNull() },
  })
  return count > 0
}

/**
 * Resolves the user's home org for principal/session: session `activeOrgId` when valid,
 * otherwise `user.org_id` (default org) with user-row role flags.
 */
export async function resolveHomeOrgForUser(
  dataSource: DataSource,
  user: User,
  activeOrgId: number | undefined,
): Promise<ResolvedHomeOrg | null> {
  const defaultOrg = user.org
  if (defaultOrg == null || defaultOrg.deactivatedAt != null) {
    return null
  }

  const membershipRepo = dataSource.getRepository(UserOrgMembership)

  if (activeOrgId != null && activeOrgId !== user.orgId) {
    const row = await membershipRepo.findOne({
      where: { userId: user.id, orgId: activeOrgId, deactivatedAt: IsNull() },
    })
    if (row != null) {
      const org = await dataSource.getRepository(Org).findOne({
        where: { id: activeOrgId, deactivatedAt: IsNull() },
      })
      if (org != null) {
        return {
          orgId: org.id,
          orgSlug: org.slug,
          orgType: org.type,
          isAdmin: row.isAdmin,
          isProvider: row.isProvider,
        }
      }
    }
  }

  const defaultMembership = await membershipRepo.findOne({
    where: { userId: user.id, orgId: user.orgId, deactivatedAt: IsNull() },
  })
  return {
    orgId: defaultOrg.id,
    orgSlug: defaultOrg.slug,
    orgType: defaultOrg.type,
    isAdmin: defaultMembership?.isAdmin ?? user.isAdmin,
    isProvider: defaultMembership?.isProvider ?? user.isProvider,
  }
}

export async function computeNeedsOrgSelection(
  dataSource: DataSource,
  userId: number,
  activeOrgId: number | undefined,
): Promise<boolean> {
  const memberships = await listActiveMembershipsForUser(dataSource, userId)
  if (memberships.length <= 1) {
    return false
  }
  if (activeOrgId == null) {
    return true
  }
  return !memberships.some((m) => m.orgId === activeOrgId)
}

export async function seedMembershipForUser(
  em: EntityManager,
  user: Pick<User, 'id' | 'orgId' | 'isAdmin' | 'isProvider'>,
): Promise<void> {
  const repo = em.getRepository(UserOrgMembership)
  const existing = await repo.findOne({ where: { userId: user.id, orgId: user.orgId } })
  if (existing != null) {
    if (existing.deactivatedAt != null) {
      existing.deactivatedAt = null
      existing.isAdmin = user.isAdmin
      existing.isProvider = user.isProvider
      await repo.save(existing)
    }
    return
  }
  await repo.save(
    repo.create({
      userId: user.id,
      orgId: user.orgId,
      isAdmin: user.isAdmin,
      isProvider: user.isProvider,
      deactivatedAt: null,
    }),
  )
}

/** Keeps default-org membership row aligned with denormalized user columns. */
export async function syncDefaultMembershipFromUser(
  em: EntityManager,
  user: Pick<User, 'id' | 'orgId' | 'isAdmin' | 'isProvider'>,
): Promise<void> {
  const repo = em.getRepository(UserOrgMembership)
  let row = await repo.findOne({ where: { userId: user.id, orgId: user.orgId } })
  if (row == null) {
    row = repo.create({
      userId: user.id,
      orgId: user.orgId,
      isAdmin: user.isAdmin,
      isProvider: user.isProvider,
      deactivatedAt: null,
    })
  } else {
    row.isAdmin = user.isAdmin
    row.isProvider = user.isProvider
    if (row.deactivatedAt != null) {
      row.deactivatedAt = null
    }
  }
  await repo.save(row)
}

export async function syncMembershipFlagsForOrg(
  em: EntityManager,
  userId: number,
  orgId: number,
  isAdmin: boolean,
  isProvider: boolean,
  userDefaultOrgId: number,
): Promise<void> {
  const repo = em.getRepository(UserOrgMembership)
  const row = await repo.findOne({ where: { userId, orgId, deactivatedAt: IsNull() } })
  if (row == null) {
    return
  }
  row.isAdmin = isAdmin
  row.isProvider = isProvider
  await repo.save(row)
  if (orgId === userDefaultOrgId) {
    await em.getRepository(User).update({ id: userId }, { isAdmin, isProvider })
  }
}

/**
 * After login: set `session.activeOrgId` when there is exactly one membership;
 * otherwise return a SPA select-org URL (caller should not set activeOrgId).
 */
export async function resolvePostLoginNextUrl(
  dataSource: DataSource,
  userId: number,
  session: { activeOrgId?: number },
  nextUrl: string,
  spaBaseUrl: string,
): Promise<string> {
  const memberships = await listActiveMembershipsForUser(dataSource, userId)
  if (memberships.length === 0) {
    return nextUrl
  }
  if (memberships.length === 1) {
    session.activeOrgId = memberships[0]!.orgId
    return nextUrl
  }
  delete session.activeOrgId
  const base = spaBaseUrl.replace(/\/+$/, '')
  const nextParam = encodeURIComponent(nextUrl)
  return `${base}/auth/select-org?next=${nextParam}`
}
