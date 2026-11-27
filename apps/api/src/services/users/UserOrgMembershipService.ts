import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'

export type ResolvedHomeOrg = {
  orgId: number
  orgSlug: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
}

/** `miss` is only returned in strict mode. Non-strict mode falls back to the default org. */
export type HomeOrgResolution =
  | { kind: 'ok'; home: ResolvedHomeOrg }
  | { kind: 'miss' }
  | { kind: 'no_principal' }

type ChosenOrg = { orgId: number } | { slug: string }

export type UserOrgMembershipSummary = {
  orgId: number
  orgSlug: string
  orgName: string
  orgType: number
  isPracticeGroup: boolean
  isAdmin: boolean
  isProvider: boolean
  ehrSystem: number | null
  ehrPracticeId: string | null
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
      'o.isPracticeGroup AS isPracticeGroup',
      'o.ehrSystem AS ehrSystem',
      'o.ehrPracticeId AS ehrPracticeId',
    ])
    .where('m.userId = :userId', { userId })
    .andWhere('m.deactivatedAt IS NULL')
    .orderBy('o.name', 'ASC')
    .getRawMany<{
      orgId: number
      orgSlug: string
      orgName: string
      orgType: number
      isPracticeGroup: number | boolean
      isAdmin: number | boolean
      isProvider: number | boolean
      ehrSystem: number | null
      ehrPracticeId: string | null
    }>()

  return rows.map((r) => ({
    orgId: r.orgId,
    orgSlug: r.orgSlug,
    orgName: r.orgName,
    orgType: r.orgType,
    isPracticeGroup: Boolean(r.isPracticeGroup),
    isAdmin: Boolean(r.isAdmin),
    isProvider: Boolean(r.isProvider),
    ehrSystem: r.ehrSystem ?? null,
    ehrPracticeId: r.ehrPracticeId ?? null,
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

function homeFromRow(row: {
  orgId: number | string
  orgSlug: string
  orgType: number | string
  isPracticeGroup: boolean | number
  isAdmin: boolean | number
  isProvider: boolean | number
}): ResolvedHomeOrg {
  return {
    orgId: Number(row.orgId),
    orgSlug: row.orgSlug,
    orgType: Number(row.orgType),
    isPracticeGroup: Boolean(row.isPracticeGroup),
    isAdmin: Boolean(row.isAdmin),
    isProvider: Boolean(row.isProvider),
  }
}

/**
 * One membership lookup for a chosen org. Does not read the default membership.
 * A slug is an agent choice, and the platform org is not one of those.
 * An id is the web hat: the switcher can select a platform membership.
 */
async function resolveChosenMembership(
  dataSource: DataSource,
  userId: number,
  chosen: ChosenOrg,
): Promise<ResolvedHomeOrg | null> {
  const qb = dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(Org, 'o', 'o.id = m.orgId AND o.deactivatedAt IS NULL')
    .where('m.userId = :userId', { userId })
    .andWhere('m.deactivatedAt IS NULL')
  if ('slug' in chosen) {
    qb.andWhere('o.type != :platform', { platform: PLATFORM_ORG_TYPE_CODE }).andWhere(
      'o.slug = :slug',
      { slug: chosen.slug },
    )
  } else {
    qb.andWhere('o.id = :orgId', { orgId: chosen.orgId })
  }
  const row = await qb
    .select('o.id', 'orgId')
    .addSelect('o.slug', 'orgSlug')
    .addSelect('o.type', 'orgType')
    .addSelect('o.isPracticeGroup', 'isPracticeGroup')
    .addSelect('m.isAdmin', 'isAdmin')
    .addSelect('m.isProvider', 'isProvider')
    .getRawOne<{
      orgId: number | string
      orgSlug: string
      orgType: number | string
      isPracticeGroup: boolean | number
      isAdmin: boolean | number
      isProvider: boolean | number
    }>()
  return row == null ? null : homeFromRow(row)
}

/**
 * Home org for a session or agent principal. Flags come from the membership row.
 *
 * A missing or deactivated default org row is `no_principal` before any hat is
 * considered, including in strict mode. Strict mode with a chosen org (id or slug)
 * reads that membership only and does not fall back. Choosing the default org's
 * own id is still that chosen lookup. Non-strict mode never returns `miss`: an
 * unusable hat falls through to the default membership.
 */
export async function resolveHomeOrgForUser(
  dataSource: DataSource,
  user: User,
  activeOrgId?: number,
  options?: { strict?: boolean; orgSlug?: string },
): Promise<HomeOrgResolution> {
  const defaultOrg = user.org
  if (defaultOrg == null || defaultOrg.deactivatedAt != null) {
    return { kind: 'no_principal' }
  }

  const slug = options?.orgSlug
  const chosen: ChosenOrg | null =
    slug != null && slug.length > 0 ? { slug } : activeOrgId != null ? { orgId: activeOrgId } : null

  if (options?.strict === true && chosen != null) {
    const home = await resolveChosenMembership(dataSource, user.id, chosen)
    return home == null ? { kind: 'miss' } : { kind: 'ok', home }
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
          kind: 'ok',
          home: {
            orgId: org.id,
            orgSlug: org.slug,
            orgType: org.type,
            isPracticeGroup: Boolean(org.isPracticeGroup),
            isAdmin: row.isAdmin,
            isProvider: row.isProvider,
          },
        }
      }
    }
  }

  const defaultMembership = await membershipRepo.findOne({
    where: { userId: user.id, orgId: user.orgId, deactivatedAt: IsNull() },
  })
  if (defaultMembership == null) {
    return { kind: 'no_principal' }
  }
  return {
    kind: 'ok',
    home: {
      orgId: defaultOrg.id,
      orgSlug: defaultOrg.slug,
      orgType: defaultOrg.type,
      isPracticeGroup: Boolean(defaultOrg.isPracticeGroup),
      isAdmin: defaultMembership.isAdmin,
      isProvider: defaultMembership.isProvider,
    },
  }
}

export class NoActiveMembershipsError extends Error {
  override readonly name = 'NoActiveMembershipsError'

  constructor() {
    super('User has no active org memberships')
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
    throw new NoActiveMembershipsError()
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
