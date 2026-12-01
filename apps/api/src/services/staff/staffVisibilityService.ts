import { In, IsNull, type DataSource } from 'typeorm'
import type { StaffLocationRef, StaffOrgRef } from '@quiver/types'
import { Location } from '../../entities/Location'
import { Org } from '../../entities/Org'
import { User } from '../../entities/User'
import { UserLocation } from '../../entities/UserLocation'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import {
  investorOriginReadOnlyProblem,
  stakeholderSubtreeReadOnlyProblem,
} from '../authz/investorOriginWrite'
import {
  inScopeLocationIds,
  nonclinicalAccessProblem,
  type NonclinicalScope,
} from '../authz/resolveNonclinicalScope'
import {
  checkCrossOrgWriteAccess,
  checkEffectiveOrgWriteAccess,
  crossOrgWriteDeniedProblem,
} from '../operational/opsScopeWriteTarget'
import { readableOpsScope } from '../operational/readableOpsScope'

export interface ResolvedStaffScope {
  readonly scopeOrgIds: readonly number[]
  readonly orgsById: ReadonlyMap<number, StaffOrgRef>
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly (StaffLocationRef & {
    readonly id: number
    readonly orgId: number
  })[]
  readonly nonclinicalScope: NonclinicalScope
}

export interface VisibleProviderRecord {
  readonly userId: number
  readonly userSlug: string
  readonly firstName: string
  readonly lastName: string
  readonly visibleMembershipOrgIds: readonly number[]
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
}

export interface VisibleStaffRecord {
  readonly userId: number
  readonly userSlug: string
  readonly firstName: string
  readonly lastName: string
  readonly visibleMembershipOrgIds: readonly number[]
  readonly practices: readonly StaffOrgRef[]
  readonly locations: readonly StaffLocationRef[]
  readonly scope: ResolvedStaffScope
}

export interface StaffVisibilityFilters {
  readonly practiceSlug?: string
  readonly locationSlug?: string
  readonly q?: string
}

/**
 * Single owner for the preferred-org rule (Bob R2 #3):
 * returns `effectiveOrgId` when present in `candidateOrgIds`, otherwise the lowest
 * numeric org ID in `candidateOrgIds` (never `user.org_id` alone — `BH152R2-2`).
 */
export function pickPreferredOrgId(
  candidateOrgIds: readonly number[],
  effectiveOrgId: number,
): number {
  if (candidateOrgIds.length === 0) {
    throw new Error('pickPreferredOrgId requires at least one candidate org ID')
  }
  if (candidateOrgIds.includes(effectiveOrgId)) {
    return effectiveOrgId
  }
  return Math.min(...candidateOrgIds)
}

export async function resolveStaffScope(
  db: DataSource,
  principal: Principal,
): Promise<{ kind: 'ok'; scope: ResolvedStaffScope } | ProblemResult> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied

  const opsScope = await readableOpsScope(db, principal, {
    featureKeys: ['operational.staff.manage'],
  })
  if (opsScope == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Organization not found')
  }

  const scopeOrgIds = [...opsScope.scopeOrgIds]
  const orgsById = new Map<number, StaffOrgRef>()

  if (scopeOrgIds.length > 0) {
    const orgRows = await db.getRepository(Org).find({
      where: { id: In(scopeOrgIds), deactivatedAt: IsNull() },
      select: ['id', 'slug', 'name'],
      order: { name: 'ASC', id: 'ASC' },
    })
    for (const org of orgRows) {
      orgsById.set(org.id, { slug: org.slug, name: org.name })
    }
  }

  const practices: StaffOrgRef[] = [...orgsById.values()]
  const allowedLocIds = inScopeLocationIds(principal.nonclinicalScope)

  let locations: (StaffLocationRef & { readonly id: number; readonly orgId: number })[] = []
  if (scopeOrgIds.length > 0 && (allowedLocIds == null || allowedLocIds.length > 0)) {
    const locWhere =
      allowedLocIds != null
        ? { orgId: In(scopeOrgIds), id: In(allowedLocIds), deactivatedAt: IsNull() }
        : { orgId: In(scopeOrgIds), deactivatedAt: IsNull() }
    const locRows = await db.getRepository(Location).find({
      where: locWhere,
      select: ['id', 'slug', 'name', 'orgId'],
      order: { name: 'ASC', id: 'ASC' },
    })
    locations = locRows
      .map((l) => {
        const owner = orgsById.get(l.orgId)
        if (owner == null) return null
        return {
          id: l.id,
          orgId: l.orgId,
          slug: l.slug,
          name: l.name,
          ownerOrgSlug: owner.slug,
        }
      })
      .filter((x): x is NonNullable<typeof x> => x != null)
  }

  return {
    kind: 'ok',
    scope: {
      scopeOrgIds,
      orgsById,
      practices,
      locations,
      nonclinicalScope: principal.nonclinicalScope,
    },
  }
}

async function loadProviderLocationsByUser(
  db: DataSource,
  scope: ResolvedStaffScope,
  userIds: readonly number[],
): Promise<Map<number, StaffLocationRef[]>> {
  const inScopeLocById = new Map(scope.locations.map((l) => [l.id, l]))
  const inScopeLocIds = [...inScopeLocById.keys()]
  const locsByUserId = new Map<number, StaffLocationRef[]>()
  if (inScopeLocIds.length === 0 || userIds.length === 0) return locsByUserId

  const userLocs = await db.getRepository(UserLocation).find({
    where: { userId: In([...userIds]), locationId: In(inScopeLocIds) },
  })
  for (const ul of userLocs) {
    const loc = inScopeLocById.get(ul.locationId)
    if (loc == null) continue
    const list = locsByUserId.get(ul.userId) ?? []
    list.push({ slug: loc.slug, name: loc.name, ownerOrgSlug: loc.ownerOrgSlug })
    locsByUserId.set(ul.userId, list)
  }
  return locsByUserId
}

function matchesProviderFilters(
  user: User,
  practices: readonly StaffOrgRef[],
  locs: readonly StaffLocationRef[],
  filters: StaffVisibilityFilters,
  qNorm: string,
): boolean {
  if (filters.practiceSlug != null && !practices.some((p) => p.slug === filters.practiceSlug)) {
    return false
  }
  if (filters.locationSlug != null && !locs.some((l) => l.slug === filters.locationSlug)) {
    return false
  }
  if (qNorm.length > 0) {
    const full = `${user.firstName} ${user.lastName}`.toLowerCase()
    const rev = `${user.lastName} ${user.firstName}`.toLowerCase()
    if (!full.includes(qNorm) && !rev.includes(qNorm)) return false
  }
  return true
}

export async function loadVisibleProviders(
  db: DataSource,
  scope: ResolvedStaffScope,
  filters: StaffVisibilityFilters = {},
): Promise<VisibleProviderRecord[]> {
  if (scope.scopeOrgIds.length === 0 || scope.nonclinicalScope.kind === 'none') return []
  if (scope.nonclinicalScope.kind === 'units' && scope.nonclinicalScope.locationIds.length === 0) {
    return []
  }

  const memberships = await db
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoinAndSelect('m.user', 'u')
    .where('m.orgId IN (:...scopeOrgIds)', { scopeOrgIds: [...scope.scopeOrgIds] })
    .andWhere('m.deactivatedAt IS NULL')
    .andWhere('m.isProvider = :isProvider', { isProvider: true })
    .andWhere('u.deactivatedAt IS NULL')
    .getMany()

  const byUserId = new Map<number, { user: User; orgIds: Set<number> }>()
  for (const m of memberships) {
    if (!scope.orgsById.has(m.orgId)) continue
    let entry = byUserId.get(m.userId)
    if (entry == null) {
      entry = { user: m.user, orgIds: new Set<number>() }
      byUserId.set(m.userId, entry)
    }
    entry.orgIds.add(m.orgId)
  }
  if (byUserId.size === 0) return []

  const locsByUserId = await loadProviderLocationsByUser(db, scope, [...byUserId.keys()])
  const qNorm = filters.q?.trim().toLowerCase() ?? ''
  const out: VisibleProviderRecord[] = []

  for (const [userId, entry] of byUserId) {
    const locs = (locsByUserId.get(userId) ?? []).sort((a, b) => a.name.localeCompare(b.name))
    // BH152R2-1: unit-scoped callers only see providers with >= 1 user_location in scope.
    if (scope.nonclinicalScope.kind === 'units' && locs.length === 0) continue

    const orgIds = [...entry.orgIds].sort((a, b) => a - b)
    const practices = orgIds
      .map((id) => scope.orgsById.get(id))
      .filter((o): o is StaffOrgRef => o != null)
      .sort((a, b) => a.name.localeCompare(b.name))

    if (!matchesProviderFilters(entry.user, practices, locs, filters, qNorm)) continue

    out.push({
      userId,
      userSlug: entry.user.slug,
      firstName: entry.user.firstName,
      lastName: entry.user.lastName,
      visibleMembershipOrgIds: orgIds,
      practices,
      locations: locs,
    })
  }

  return out.sort(
    (a, b) =>
      a.lastName.localeCompare(b.lastName) ||
      a.firstName.localeCompare(b.firstName) ||
      a.userSlug.localeCompare(b.userSlug),
  )
}

async function resolveVisibleStaffForUser(
  db: DataSource,
  principal: Principal,
  user: User | null,
  opts?: { requireProvider?: boolean },
): Promise<{ kind: 'ok'; staff: VisibleStaffRecord } | { kind: 'not_found' } | ProblemResult> {
  const scopeRes = await resolveStaffScope(db, principal)
  if (scopeRes.kind === 'problem') return scopeRes
  const { scope } = scopeRes

  if (user == null || user.deactivatedAt != null) return { kind: 'not_found' }
  if (scope.scopeOrgIds.length === 0) return { kind: 'not_found' }

  const requireProvider = opts?.requireProvider ?? true
  const memberships = await db.getRepository(UserOrgMembership).find({
    where: {
      userId: user.id,
      orgId: In([...scope.scopeOrgIds]),
      deactivatedAt: IsNull(),
      ...(requireProvider ? { isProvider: true } : {}),
    },
  })

  const visibleOrgIds = [
    ...new Set(memberships.map((m) => m.orgId).filter((id) => scope.orgsById.has(id))),
  ].sort((a, b) => a - b)

  if (visibleOrgIds.length === 0) return { kind: 'not_found' }

  const inScopeLocById = new Map(scope.locations.map((l) => [l.id, l]))
  const inScopeLocIds = [...inScopeLocById.keys()]
  let locations: StaffLocationRef[] = []

  if (inScopeLocIds.length > 0) {
    const userLocs = await db.getRepository(UserLocation).find({
      where: { userId: user.id, locationId: In(inScopeLocIds) },
    })
    locations = userLocs
      .map((ul) => {
        const loc = inScopeLocById.get(ul.locationId)
        if (loc == null) return null
        return { slug: loc.slug, name: loc.name, ownerOrgSlug: loc.ownerOrgSlug }
      })
      .filter((x): x is StaffLocationRef => x != null)
      .sort((a, b) => a.name.localeCompare(b.name))
  }

  // BH152R2-1: unit-scoped callers require >= 1 user_location in scope.
  if (scope.nonclinicalScope.kind === 'units' && locations.length === 0) {
    return { kind: 'not_found' }
  }

  const practices = visibleOrgIds
    .map((id) => scope.orgsById.get(id))
    .filter((o): o is StaffOrgRef => o != null)
    .sort((a, b) => a.name.localeCompare(b.name))

  return {
    kind: 'ok',
    staff: {
      userId: user.id,
      userSlug: user.slug,
      firstName: user.firstName,
      lastName: user.lastName,
      visibleMembershipOrgIds: visibleOrgIds,
      practices,
      locations,
      scope,
    },
  }
}

export async function assertStaffVisible(
  db: DataSource,
  principal: Principal,
  userSlug: string,
  opts?: { requireProvider?: boolean },
): Promise<{ kind: 'ok'; staff: VisibleStaffRecord } | ProblemResult> {
  const user = await db.getRepository(User).findOne({
    where: { slug: userSlug, deactivatedAt: IsNull() },
  })
  const res = await resolveVisibleStaffForUser(db, principal, user, opts)
  if (res.kind === 'not_found') {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Staff member not found')
  }
  return res
}

export async function assertStaffVisibleById(
  db: DataSource,
  principal: Principal,
  userId: number,
  opts?: { requireProvider?: boolean },
): Promise<{ kind: 'ok'; staff: VisibleStaffRecord } | ProblemResult> {
  const user = await db.getRepository(User).findOne({
    where: { id: userId, deactivatedAt: IsNull() },
  })
  const res = await resolveVisibleStaffForUser(db, principal, user, opts)
  if (res.kind === 'not_found') {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Staff member not found')
  }
  return res
}

export interface StaffWriteAdmission {
  readonly writableOrgIds: readonly number[]
  readonly preferredDocumentOrgId: number
}

/**
 * Shared write admission for all staff licensure, NPI, and staff-document mutations.
 * Delegates exclusively to `investorOriginReadOnlyProblem`, `stakeholderSubtreeReadOnlyProblem`,
 * `checkEffectiveOrgWriteAccess`, and `checkCrossOrgWriteAccess` (single admission core).
 */
export async function assertStaffWritable(
  db: DataSource,
  principal: Principal,
  visibleStaff: VisibleStaffRecord,
): Promise<{ kind: 'ok'; write: StaffWriteAdmission } | ProblemResult> {
  const investorDenied = investorOriginReadOnlyProblem(principal)
  if (investorDenied != null) return investorDenied

  const stakeholderDenied = stakeholderSubtreeReadOnlyProblem(principal)
  if (stakeholderDenied != null) return stakeholderDenied

  const effectiveDenied = await checkEffectiveOrgWriteAccess(db, principal)
  if (effectiveDenied != null) return effectiveDenied

  const writableOrgIds: number[] = []
  let firstDenial: ProblemResult | null = null

  for (const orgId of visibleStaff.visibleMembershipOrgIds) {
    if (orgId === principal.effectiveOrgId) {
      writableOrgIds.push(orgId)
      continue
    }
    const denied = await checkCrossOrgWriteAccess(db, principal, orgId)
    if (denied == null) {
      writableOrgIds.push(orgId)
    } else if (firstDenial == null) {
      firstDenial = denied
    }
  }

  if (writableOrgIds.length === 0) {
    return firstDenial ?? crossOrgWriteDeniedProblem()
  }

  return {
    kind: 'ok',
    write: {
      writableOrgIds,
      preferredDocumentOrgId: pickPreferredOrgId(writableOrgIds, principal.effectiveOrgId),
    },
  }
}
