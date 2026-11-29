import {
  EHR_SYSTEM_BY_CODE,
  NONCLINICAL_SCOPE_BY_CODE,
  USER_PROVISIONING_STATUS_BY_CODE,
  formatMembershipRoleLabel,
  type OperatorOrgSummary,
  type OperatorOrgsListResponse,
  type OperatorUserSummary,
  type OperatorUsersSearchResponse,
} from '@quiver/types'
import { In, IsNull, type DataSource } from 'typeorm'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserOrgMembership } from '../../entities/UserOrgMembership'

export type ListOperatorOrgsInput = {
  type?: number
  active?: boolean
  isPracticeGroup?: boolean
  q?: string
  cursor?: string
  limit?: number
}

/**
 * Paged operator org directory (R8, plan ruling 4).
 * Slugs only — no numeric IDs, no metadata.
 */
export async function listOperatorOrgs(
  dataSource: DataSource,
  input: ListOperatorOrgsInput,
): Promise<OperatorOrgsListResponse> {
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 50)))
  const qb = dataSource
    .getRepository(Org)
    .createQueryBuilder('o')
    .orderBy('o.id', 'ASC')
    .take(limit + 1)

  if (input.type != null) {
    qb.andWhere('o.type = :type', { type: input.type })
  }
  if (input.active === true) {
    qb.andWhere('o.deactivatedAt IS NULL')
  } else if (input.active === false) {
    qb.andWhere('o.deactivatedAt IS NOT NULL')
  }
  if (input.isPracticeGroup !== undefined) {
    qb.andWhere('o.isPracticeGroup = :pg', { pg: input.isPracticeGroup })
  }
  if (input.q != null && input.q.trim().length > 0) {
    const like = `%${input.q.trim().toLowerCase()}%`
    qb.andWhere('(LOWER(o.name) LIKE :like OR LOWER(o.slug) LIKE :like)', { like })
  }
  if (input.cursor != null && /^\d+$/.test(input.cursor)) {
    qb.andWhere('o.id > :cursorId', { cursorId: Number.parseInt(input.cursor, 10) })
  }

  const fetched = await qb.getMany()
  const hasMore = fetched.length > limit
  const rows = hasMore ? fetched.slice(0, limit) : fetched
  const nextCursor = hasMore ? String(rows[rows.length - 1]!.id) : null

  const items: OperatorOrgSummary[] = rows.map((o) => ({
    slug: o.slug,
    name: o.name,
    type: o.type,
    isPracticeGroup: o.isPracticeGroup,
    isHipaaCe: o.isHipaaCe,
    active: o.deactivatedAt == null,
    deactivatedAt: o.deactivatedAt?.toISOString() ?? null,
    ehrSystem: o.ehrSystem != null ? (EHR_SYSTEM_BY_CODE.get(o.ehrSystem)?.key ?? null) : null,
    ehrPracticeId: o.ehrPracticeId,
    createdAt: o.createdAt.toISOString(),
  }))

  return { items, nextCursor }
}

export type SearchOperatorUsersInput = {
  q: string
  cursor?: string
  limit?: number
}

/**
 * Cross-org operator user search (R8). Requires `q` of at least 3 chars (validated by schema).
 * Cursor-paginated, hard cap 100.
 */
export async function searchOperatorUsers(
  dataSource: DataSource,
  input: SearchOperatorUsersInput,
): Promise<OperatorUsersSearchResponse> {
  const limit = Math.max(1, Math.min(100, Math.floor(input.limit ?? 50)))
  const like = `%${input.q.trim().toLowerCase()}%`

  const qb = dataSource
    .getRepository(User)
    .createQueryBuilder('u')
    .leftJoinAndSelect('u.org', 'homeOrg')
    .where(
      "(LOWER(COALESCE(u.email, '')) LIKE :like OR LOWER(u.firstName) LIKE :like OR LOWER(u.lastName) LIKE :like OR LOWER(CONCAT(u.firstName, ' ', u.lastName)) LIKE :like OR LOWER(u.slug) LIKE :like)",
      { like },
    )
    .orderBy('u.id', 'ASC')
    .take(limit + 1)

  if (input.cursor != null && /^\d+$/.test(input.cursor)) {
    qb.andWhere('u.id > :cursorId', { cursorId: Number.parseInt(input.cursor, 10) })
  }

  const fetched = await qb.getMany()
  const hasMore = fetched.length > limit
  const users = hasMore ? fetched.slice(0, limit) : fetched
  const nextCursor = hasMore ? String(users[users.length - 1]!.id) : null

  if (users.length === 0) {
    return { items: [], nextCursor: null }
  }

  const userIds = users.map((u) => u.id)
  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { userId: In(userIds), deactivatedAt: IsNull() },
    relations: ['org'],
    order: { orgId: 'ASC' },
  })

  const membershipsByUserId = new Map<number, UserOrgMembership[]>()
  for (const m of memberships) {
    if (m.org == null || m.org.deactivatedAt != null) continue
    const list = membershipsByUserId.get(m.userId) ?? []
    list.push(m)
    membershipsByUserId.set(m.userId, list)
  }

  const items: OperatorUserSummary[] = users.map((u) => {
    const status =
      u.deactivatedAt != null
        ? 'deactivated'
        : (USER_PROVISIONING_STATUS_BY_CODE.get(u.provisioningStatus)?.key ?? 'active')
    const userMemberships = membershipsByUserId.get(u.id) ?? []
    return {
      slug: u.slug,
      firstName: u.firstName || null,
      lastName: u.lastName || null,
      email: u.email ?? '',
      homeOrgSlug: u.org?.slug ?? '',
      homeOrgName: u.org?.name ?? '',
      status,
      memberships: userMemberships.map((m) => {
        const org = m.org!
        const scopeKey = NONCLINICAL_SCOPE_BY_CODE.get(m.nonclinicalScope)?.key
        return {
          orgSlug: org.slug,
          orgName: org.name,
          orgType: org.type,
          isPracticeGroup: org.isPracticeGroup,
          isAdmin: m.isAdmin,
          isProvider: m.isProvider,
          roleLabel: formatMembershipRoleLabel(
            org.type,
            org.isPracticeGroup,
            m.isAdmin,
            m.isProvider,
          ),
          nonclinicalScope: scopeKey === 'units' ? 'units' : 'practice',
        }
      }),
    }
  })

  return { items, nextCursor }
}
