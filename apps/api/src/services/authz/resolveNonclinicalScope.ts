import { definitionById } from '@quiver/definitions'
import type { Request, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import {
  NONCLINICAL_SCOPE_BY_CODE,
  PLATFORM_ORG_TYPE_CODE,
  orgUsesNonclinicalGrants,
  type NonclinicalScopeKind,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import {
  PROBLEM_TYPES,
  problemResult,
  sendProblemResult,
  type ProblemResult,
} from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import type { AuditLogWriter } from '../audit/AuditLogWriter'
import {
  expandOperatingUnitsToLocationIds,
  memberLeafUnitIdsFor,
} from '../operational/expandOperatingUnit'

export type NonclinicalScope =
  | { kind: 'unrestricted' }
  | { kind: 'none' }
  | {
      kind: 'units'
      operatingUnitIds: number[]
      operatingUnitSlugs: string[]
      locationIds: number[]
    }

/** Registry rule this resolver applies. The resolver itself stays here. */
export const NONCLINICAL_SCOPE_RULE = definitionById('rule.nonclinical-unit-grants')

export const UNRESTRICTED_NONCLINICAL_SCOPE: NonclinicalScope = { kind: 'unrestricted' }

const NONE_SCOPE: NonclinicalScope = { kind: 'none' }

export function sessionFieldsFromNonclinicalScope(scope: NonclinicalScope): {
  nonclinicalScopeKind: NonclinicalScopeKind
  operatingUnitSlugs: string[]
} {
  if (scope.kind === 'units') {
    return { nonclinicalScopeKind: 'units', operatingUnitSlugs: scope.operatingUnitSlugs }
  }
  if (scope.kind === 'none') {
    return { nonclinicalScopeKind: 'none', operatingUnitSlugs: [] }
  }
  return { nonclinicalScopeKind: 'unrestricted', operatingUnitSlugs: [] }
}

/**
 * Location id set for row filters. `null` means unrestricted (do not add a location predicate).
 * Empty array means no rows.
 */
export function inScopeLocationIds(scope: NonclinicalScope): number[] | null {
  if (scope.kind === 'unrestricted') return null
  if (scope.kind === 'none') return []
  return scope.locationIds
}

export function isUnrestrictedNonclinical(scope: NonclinicalScope): boolean {
  return scope.kind === 'unrestricted'
}

export type ResolveNonclinicalScopeArgs = {
  userId: number
  orgId: number
  orgType: number
  isCrossOrg: boolean
  operatorNotImpersonating: boolean
}

export async function resolveNonclinicalScopeForIdentity(
  dataSource: DataSource,
  args: ResolveNonclinicalScopeArgs,
): Promise<NonclinicalScope> {
  if (args.operatorNotImpersonating) {
    return UNRESTRICTED_NONCLINICAL_SCOPE
  }
  // Cross-org intersection is applied by org-context / session after this resolve.

  const org = await dataSource.getRepository(Org).findOne({
    where: { id: args.orgId, deactivatedAt: IsNull() },
    select: ['id', 'type', 'isPracticeGroup'],
  })
  const usesGrants = orgUsesNonclinicalGrants(args.orgType, org?.isPracticeGroup === true)
  if (!usesGrants) {
    return UNRESTRICTED_NONCLINICAL_SCOPE
  }

  const membership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { userId: args.userId, orgId: args.orgId, deactivatedAt: IsNull() },
  })
  if (membership == null) {
    return NONE_SCOPE
  }

  const def = NONCLINICAL_SCOPE_BY_CODE.get(membership.nonclinicalScope)
  const key = def?.key ?? 'none'
  if (key === 'practice') {
    return UNRESTRICTED_NONCLINICAL_SCOPE
  }
  if (key !== 'units') {
    // Column default is `none`. A practice admin on an org that has never created an
    // operating unit cannot be given a unit grant, so the default would 403 every
    // non-clinical surface (including an operator impersonating that admin).
    if (membership.isAdmin && (await orgHasNoActiveOperatingUnits(dataSource, args.orgId))) {
      return UNRESTRICTED_NONCLINICAL_SCOPE
    }
    return NONE_SCOPE
  }

  const grantRows = await dataSource.getRepository(UserOperatingUnitGrant).find({
    where: { userId: args.userId, orgId: args.orgId },
  })
  if (grantRows.length === 0) {
    return NONE_SCOPE
  }

  const unitIds = [...new Set(grantRows.map((g) => g.operatingUnitId))]
  const units = await dataSource.getRepository(OperatingUnit).find({
    where: { id: In(unitIds), orgId: args.orgId, deactivatedAt: IsNull() },
  })
  if (units.length === 0) {
    return NONE_SCOPE
  }

  const grantedIds = units.map((u) => u.id)
  const descendantByGroup = await memberLeafUnitIdsFor(dataSource, grantedIds)
  const descendantIds = [...descendantByGroup.values()].flat()
  const operatingUnitIds = [...new Set([...grantedIds, ...descendantIds])]
  const locationIds = await expandOperatingUnitsToLocationIds(dataSource, grantedIds)

  return {
    kind: 'units',
    operatingUnitIds,
    operatingUnitSlugs: units.map((u) => u.slug),
    locationIds,
  }
}

/** Narrow a unit grant to units and locations owned by `targetOrgId` (downward X-Org-Context). */
export async function intersectNonclinicalScopeWithOrg(
  dataSource: DataSource,
  scope: NonclinicalScope,
  targetOrgId: number,
): Promise<NonclinicalScope> {
  if (scope.kind !== 'units') return scope
  const locs =
    scope.locationIds.length === 0
      ? []
      : await dataSource.getRepository(Location).find({
          where: { id: In(scope.locationIds), orgId: targetOrgId, deactivatedAt: IsNull() },
          select: ['id'],
        })
  const units =
    scope.operatingUnitIds.length === 0
      ? []
      : await dataSource.getRepository(OperatingUnit).find({
          where: { id: In(scope.operatingUnitIds), orgId: targetOrgId, deactivatedAt: IsNull() },
          select: ['id', 'slug'],
        })
  return {
    kind: 'units',
    operatingUnitIds: units.map((u) => u.id),
    operatingUnitSlugs: units.map((u) => u.slug),
    locationIds: locs.map((l) => l.id),
  }
}

async function orgHasNoActiveOperatingUnits(
  dataSource: DataSource,
  orgId: number,
): Promise<boolean> {
  const count = await dataSource.getRepository(OperatingUnit).count({
    where: { orgId, deactivatedAt: IsNull() },
  })
  return count === 0
}

export async function resolveNonclinicalScope(
  dataSource: DataSource,
  principal: Principal,
): Promise<NonclinicalScope> {
  const operatorNotImpersonating =
    principal.homeIsAdmin &&
    principal.homeOrgType === PLATFORM_ORG_TYPE_CODE &&
    principal.actingAsUserId == null
  return resolveNonclinicalScopeForIdentity(dataSource, {
    userId: principal.userId,
    orgId: principal.orgId,
    orgType: principal.orgType,
    isCrossOrg: principal.isCrossOrg,
    operatorNotImpersonating,
  })
}

export async function attachNonclinicalScope(
  dataSource: DataSource,
  principal: Principal,
): Promise<void> {
  principal.nonclinicalScope = await resolveNonclinicalScope(dataSource, principal)
}

export async function logNonclinicalScopeDenial(
  req: Request | undefined,
  principal: Principal | undefined,
): Promise<void> {
  if (req == null || principal == null) return
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: principal.userId,
        details: { reason: 'operating_unit_scope' },
      },
      principal,
    )
  }
}

/** Pure twin of `assertNonclinicalAccess`. Null when the caller has a grant. */
export function nonclinicalAccessProblem(scope: NonclinicalScope): ProblemResult | null {
  if (scope.kind !== 'none') return null
  return {
    ...problemResult(
      403,
      PROBLEM_TYPES.operatingUnitScopeRequired,
      'Operating unit access required',
      'Non-clinical access requires an operating-unit or practice-wide grant.',
    ),
    scopeDenial: true,
  }
}

/** Pure twin of `assertUnrestrictedNonclinical`. Null when the caller is unrestricted. */
export function unrestrictedNonclinicalProblem(scope: NonclinicalScope): ProblemResult | null {
  if (scope.kind === 'unrestricted') return null
  if (scope.kind === 'none') return nonclinicalAccessProblem(scope)
  return {
    ...problemResult(
      403,
      PROBLEM_TYPES.forbidden,
      'Access denied',
      'This action requires practice-wide non-clinical access.',
    ),
    scopeDenial: true,
  }
}

async function sendScopeProblem(
  problem: ProblemResult | null,
  res: Response,
  opts?: { req?: Request; principal?: Principal },
): Promise<boolean> {
  if (problem == null) return true
  await logNonclinicalScopeDenial(opts?.req, opts?.principal)
  sendProblemResult(res, problem)
  return false
}

/** 403 when the caller has no non-clinical grant. */
export async function assertNonclinicalAccess(
  scope: NonclinicalScope,
  res: Response,
  opts?: { req?: Request; principal?: Principal },
): Promise<boolean> {
  return sendScopeProblem(nonclinicalAccessProblem(scope), res, opts)
}

/** 403 unless the caller is unrestricted (practice-wide / parent / operator). */
export async function assertUnrestrictedNonclinical(
  scope: NonclinicalScope,
  res: Response,
  opts?: { req?: Request; principal?: Principal },
): Promise<boolean> {
  return sendScopeProblem(unrestrictedNonclinicalProblem(scope), res, opts)
}

/** Whether a location id is in the caller's unit grant. Unallocated (`null`) is out of unit scope. */
export function locationInNonclinicalScope(
  scope: NonclinicalScope,
  locationId: number | null | undefined,
): boolean {
  const ids = inScopeLocationIds(scope)
  if (ids == null) return true
  if (locationId == null) return false
  return ids.includes(locationId)
}

/**
 * Coverage / applies-to visibility: empty set means all sites of the practice (visible).
 * Otherwise visible when any listed location is in scope.
 */
export function coverageIntersectsNonclinicalScope(
  scope: NonclinicalScope,
  appliesToLocationIds: readonly number[],
): boolean {
  const ids = inScopeLocationIds(scope)
  if (ids == null) return true
  if (appliesToLocationIds.length === 0) return true
  const set = new Set(ids)
  return appliesToLocationIds.some((id) => set.has(id))
}

/** Pure twin of `sendOutOfUnitScopeNotFound`. */
export function outOfUnitScopeNotFoundProblem(title = 'Not found'): ProblemResult {
  return problemResult(404, PROBLEM_TYPES.notFound, title)
}

export function sendOutOfUnitScopeNotFound(res: Response, title = 'Not found'): void {
  sendProblemResult(res, outOfUnitScopeNotFoundProblem(title))
}

export function operatingUnitInNonclinicalScope(
  scope: NonclinicalScope,
  operatingUnitId: number,
): boolean {
  if (scope.kind === 'unrestricted') return true
  if (scope.kind === 'none') return false
  return scope.operatingUnitIds.includes(operatingUnitId)
}

/** Contract/license visibility: empty applies-to means all sites (visible). */
export function rowVisibleByLocationAndCoverage(
  scope: NonclinicalScope,
  locationId: number | null | undefined,
  appliesToLocationIds: readonly number[],
): boolean {
  if (scope.kind === 'unrestricted') return true
  if (scope.kind === 'none') return false
  if (coverageIntersectsNonclinicalScope(scope, appliesToLocationIds)) return true
  return locationInNonclinicalScope(scope, locationId)
}
