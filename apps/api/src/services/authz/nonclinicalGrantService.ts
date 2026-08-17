import type { Request, Response } from 'express'
import type { EntityManager, DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import {
  isNonclinicalScopeKey,
  NONCLINICAL_SCOPE_BY_CODE,
  NONCLINICAL_SCOPE_BY_KEY,
  type NonclinicalScopeKey,
} from '@quiver/types'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { UserOperatingUnitGrant } from '../../entities/UserOperatingUnitGrant'
import { UserOrgMembership } from '../../entities/UserOrgMembership'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import { isOperator } from './operatorAccess'
import type { Principal } from '../../types/principal'
import type { NonclinicalScope } from './resolveNonclinicalScope'
import type { AuditLogWriter } from '../audit/AuditLogWriter'

export type MembershipGrantDisplay = {
  nonclinicalScope: NonclinicalScopeKey
  operatingUnitSlugs: string[]
}

export type GrantWriteInput = {
  nonclinicalScope: NonclinicalScopeKey
  operatingUnitSlugs: readonly string[]
}

export function membershipScopeKey(code: number): NonclinicalScopeKey {
  const key = NONCLINICAL_SCOPE_BY_CODE.get(code)?.key
  return key != null && isNonclinicalScopeKey(key) ? key : 'none'
}

export async function loadGrantDisplay(
  dataSource: DataSource | EntityManager,
  userId: number,
  orgId: number,
): Promise<MembershipGrantDisplay> {
  const membership = await dataSource.getRepository(UserOrgMembership).findOne({
    where: { userId, orgId, deactivatedAt: IsNull() },
  })
  if (membership == null) {
    return { nonclinicalScope: 'none', operatingUnitSlugs: [] }
  }
  const key = membershipScopeKey(membership.nonclinicalScope)
  if (key !== 'units') {
    return { nonclinicalScope: key, operatingUnitSlugs: [] }
  }
  const grants = await dataSource.getRepository(UserOperatingUnitGrant).find({
    where: { userId, orgId },
  })
  if (grants.length === 0) {
    return { nonclinicalScope: 'units', operatingUnitSlugs: [] }
  }
  const units = await dataSource.getRepository(OperatingUnit).find({
    where: { id: In(grants.map((g) => g.operatingUnitId)), deactivatedAt: IsNull() },
  })
  return {
    nonclinicalScope: 'units',
    operatingUnitSlugs: units.map((u) => u.slug),
  }
}

export async function loadGrantDisplayMap(
  dataSource: DataSource,
  orgId: number,
  userIds: readonly number[],
): Promise<Map<number, MembershipGrantDisplay>> {
  const map = new Map<number, MembershipGrantDisplay>()
  const unique = [...new Set(userIds)]
  if (unique.length === 0) return map
  const memberships = await dataSource.getRepository(UserOrgMembership).find({
    where: { orgId, userId: In(unique), deactivatedAt: IsNull() },
  })
  const grants = await dataSource.getRepository(UserOperatingUnitGrant).find({
    where: { orgId, userId: In(unique) },
  })
  const unitIds = [...new Set(grants.map((g) => g.operatingUnitId))]
  const units =
    unitIds.length === 0
      ? []
      : await dataSource.getRepository(OperatingUnit).find({
          where: { id: In(unitIds), deactivatedAt: IsNull() },
        })
  const slugById = new Map(units.map((u) => [u.id, u.slug]))
  const slugsByUser = new Map<number, string[]>()
  for (const g of grants) {
    const slug = slugById.get(g.operatingUnitId)
    if (slug == null) continue
    const list = slugsByUser.get(g.userId) ?? []
    list.push(slug)
    slugsByUser.set(g.userId, list)
  }
  for (const id of unique) {
    map.set(id, { nonclinicalScope: 'none', operatingUnitSlugs: [] })
  }
  for (const m of memberships) {
    const key = membershipScopeKey(m.nonclinicalScope)
    map.set(m.userId, {
      nonclinicalScope: key,
      operatingUnitSlugs: key === 'units' ? (slugsByUser.get(m.userId) ?? []) : [],
    })
  }
  return map
}

export async function resolveOperatingUnitIdsForSlugs(
  dataSource: DataSource | EntityManager,
  orgId: number,
  slugs: readonly string[],
): Promise<number[] | null> {
  const unique = [...new Set(slugs)]
  if (unique.length === 0) return []
  const rows = await dataSource.getRepository(OperatingUnit).find({
    where: { orgId, deactivatedAt: IsNull(), slug: In([...unique]) },
  })
  if (rows.length !== unique.length) return null
  return rows.map((r) => r.id)
}

export type GrantAdminPower = 'any' | 'subset' | 'none'

export function grantAdminPower(principal: Principal): GrantAdminPower {
  if (isOperator(principal)) return 'any'
  if (!principal.isAdmin) return 'none'
  if (principal.nonclinicalScope.kind === 'unrestricted') return 'any'
  if (principal.nonclinicalScope.kind === 'units') return 'subset'
  return 'none'
}

export function subjectIsReadOnlyForCaller(
  caller: Principal,
  subject: MembershipGrantDisplay,
): boolean {
  if (grantAdminPower(caller) === 'any') return false
  if (grantAdminPower(caller) !== 'subset') return true
  return subject.nonclinicalScope === 'practice'
}

export function subjectIsVisibleToCaller(
  caller: Principal,
  subject: MembershipGrantDisplay,
): boolean {
  const power = grantAdminPower(caller)
  if (power === 'any') return true
  if (power !== 'subset' || caller.nonclinicalScope.kind !== 'units') return false
  if (subject.nonclinicalScope === 'none' || subject.nonclinicalScope === 'practice') return true
  const mine = new Set(caller.nonclinicalScope.operatingUnitSlugs)
  return subject.operatingUnitSlugs.some((s) => mine.has(s))
}

export async function prepareGrantWrite(
  dataSource: DataSource | EntityManager,
  caller: Principal,
  orgId: number,
  orgUsesGrants: boolean,
  desired: GrantWriteInput,
): Promise<
  | { ok: true; write: GrantWriteInput; unitIds: number[] }
  | { ok: false; status: 400 | 403; message: string }
> {
  const write: GrantWriteInput = orgUsesGrants
    ? desired
    : { nonclinicalScope: 'none', operatingUnitSlugs: [] }
  const allowed = grantWriteAllowed(caller, write, orgUsesGrants)
  if (!allowed.ok) {
    return { ok: false, status: 403, message: allowed.message }
  }
  if (write.nonclinicalScope !== 'units') {
    return { ok: true, write, unitIds: [] }
  }
  const unitIds = await resolveOperatingUnitIdsForSlugs(dataSource, orgId, write.operatingUnitSlugs)
  if (unitIds == null) {
    return {
      ok: false,
      status: 400,
      message: 'Each operatingUnitSlug must refer to an active operating unit in this organization.',
    }
  }
  return { ok: true, write, unitIds }
}

export function grantWriteAllowed(
  caller: Principal,
  desired: GrantWriteInput,
  orgUsesGrants: boolean,
): { ok: true } | { ok: false; message: string } {
  if (!orgUsesGrants) {
    if (desired.nonclinicalScope !== 'none' && desired.operatingUnitSlugs.length > 0) {
      return {
        ok: false,
        message: 'Operating-unit grants are only valid on practice or practice-group organizations',
      }
    }
    return { ok: true }
  }
  const power = grantAdminPower(caller)
  if (power === 'none') {
    return { ok: false, message: 'You cannot change non-clinical access grants' }
  }
  if (power === 'any') return { ok: true }
  if (desired.nonclinicalScope === 'practice') {
    return { ok: false, message: 'You cannot grant practice-wide non-clinical access' }
  }
  if (desired.nonclinicalScope === 'none') return { ok: true }
  if (caller.nonclinicalScope.kind !== 'units') {
    return { ok: false, message: 'You cannot change non-clinical access grants' }
  }
  const mine = new Set(caller.nonclinicalScope.operatingUnitSlugs)
  if (!desired.operatingUnitSlugs.every((s) => mine.has(s))) {
    return { ok: false, message: 'You can only grant operating units you hold' }
  }
  return { ok: true }
}

export async function replaceMembershipGrants(
  em: EntityManager,
  userId: number,
  orgId: number,
  write: GrantWriteInput,
  unitIds: number[],
): Promise<void> {
  const code = NONCLINICAL_SCOPE_BY_KEY.get(write.nonclinicalScope)?.code ?? 0
  await em.getRepository(UserOrgMembership).update({ userId, orgId }, { nonclinicalScope: code })
  await em.getRepository(UserOperatingUnitGrant).delete({ userId, orgId })
  if (write.nonclinicalScope === 'units') {
    for (const operatingUnitId of unitIds) {
      await em.insert(UserOperatingUnitGrant, { userId, orgId, operatingUnitId })
    }
  }
}

export async function deleteGrantsForOperatingUnit(
  em: EntityManager,
  operatingUnitId: number,
): Promise<void> {
  await em.getRepository(UserOperatingUnitGrant).delete({ operatingUnitId })
}

export function emptyGrantDisplay(): MembershipGrantDisplay {
  return { nonclinicalScope: 'none', operatingUnitSlugs: [] }
}

export function isUnrestrictedScope(scope: NonclinicalScope): boolean {
  return scope.kind === 'unrestricted'
}

export async function forbidGrantWrite(
  req: Request,
  res: Response,
  p: Principal,
  detail: string,
): Promise<void> {
  const audit = (req as Request & { audit?: AuditLogWriter }).audit
  if (audit) {
    await audit.log(
      {
        action: 'AUTHZ_FORBIDDEN',
        resourceType: 'authorization',
        resourceId: p.userId,
        details: { reason: 'operating_unit_scope' },
      },
      p,
    )
  }
  sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Access denied', detail)
}

export async function sendGrantPrepareFailure(
  req: Request,
  res: Response,
  p: Principal,
  prepared: { ok: false; status: 400 | 403; message: string },
): Promise<void> {
  if (prepared.status === 403) {
    await forbidGrantWrite(req, res, p, prepared.message)
    return
  }
  sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid operating units', prepared.message)
}
