import type { DataSource } from 'typeorm'
import { IsNull } from 'typeorm'
import type { EntityStructureKey, OrgOperationalProfileResponse } from '@quiver/types'
import { ENTITY_STRUCTURE_BY_CODE, isPracticeOrgTypeCode } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgOperationalProfile } from '../../entities/OrgOperationalProfile'
import { PROBLEM_TYPES, problemResult, type ProblemResult } from '../../middleware/problemJson'
import type { Principal } from '../../types/principal'
import { nonclinicalAccessProblem } from '../authz/resolveNonclinicalScope'
import { readableOpsScope } from '../operational/readableOpsScope'
import { loadContactLabels, type ContactLabel } from './masterDataLabels'
import { readOk, type IwmsReadResult } from './readResult'

export type GetOrgProfileQuery = { ownerPracticeSlug: string | null }

function emptyProfileResponse(orgId: number): OrgOperationalProfileResponse {
  return {
    id: null,
    slug: null,
    orgId,
    legalNames: [],
    dbaNames: [],
    taxId: null,
    entityStructure: null,
    yearFounded: null,
    hqAddressLine1: null,
    hqAddressLine2: null,
    hqCity: null,
    hqState: null,
    hqPostalCode: null,
    hqCountry: 'US',
    acquisitionDate: null,
    notes: null,
    ownerContactSlug: null,
    ownerContactName: null,
    ownerContactTitle: null,
    primaryContactSlug: null,
    primaryContactName: null,
    primaryContactTitle: null,
    deactivatedAt: null,
    createdAt: null,
    updatedAt: null,
  }
}

export function profileToResponse(
  row: OrgOperationalProfile,
  contacts: Map<number, ContactLabel>,
): OrgOperationalProfileResponse {
  const owner = row.ownerContactId != null ? contacts.get(row.ownerContactId) : undefined
  const primary = row.primaryContactId != null ? contacts.get(row.primaryContactId) : undefined
  return {
    id: row.id,
    slug: row.slug,
    orgId: row.orgId,
    legalNames: row.legalNames ?? [],
    dbaNames: row.dbaNames ?? [],
    taxId: row.taxId,
    entityStructure:
      row.entityStructure != null
        ? ((ENTITY_STRUCTURE_BY_CODE.get(row.entityStructure)?.key as
            | EntityStructureKey
            | undefined) ?? null)
        : null,
    yearFounded: row.yearFounded,
    hqAddressLine1: row.hqAddressLine1,
    hqAddressLine2: row.hqAddressLine2,
    hqCity: row.hqCity,
    hqState: row.hqState,
    hqPostalCode: row.hqPostalCode,
    hqCountry: row.hqCountry ?? 'US',
    acquisitionDate: row.acquisitionDate,
    notes: row.notes,
    ownerContactSlug: owner?.slug ?? null,
    ownerContactName: owner?.displayName ?? null,
    ownerContactTitle: owner?.title ?? null,
    primaryContactSlug: primary?.slug ?? null,
    primaryContactName: primary?.displayName ?? null,
    primaryContactTitle: primary?.title ?? null,
    deactivatedAt: row.deactivatedAt != null ? row.deactivatedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  }
}

/**
 * Resolves which org's operational profile to read.
 * - `ownerPracticeSlug` → that practice must be in the readable IWMS set (same admission as the picker).
 * - otherwise → effective org, only when it is a practice or practice-group Network.
 *
 * Reads do not require cross-org `full` write access; writes resolve their own target.
 */
export async function profileTargetOrgIdForRead(
  dataSource: DataSource,
  principal: Principal,
  ownerPracticeSlug: string | null | undefined,
): Promise<{ kind: 'org'; orgId: number } | ProblemResult> {
  if (ownerPracticeSlug != null && ownerPracticeSlug !== '') {
    const scope = await readableOpsScope(dataSource, principal, {
      featureKeys: ['operational.facilities.manage'],
    })
    if (scope == null) {
      return problemResult(404, PROBLEM_TYPES.notFound, 'Organization not found')
    }
    if (scope.self.slug === ownerPracticeSlug && isPracticeOrgTypeCode(scope.self.type)) {
      return { kind: 'org', orgId: scope.self.id }
    }
    const practice = scope.practices.find((p) => p.slug === ownerPracticeSlug)
    if (practice == null) {
      return problemResult(404, PROBLEM_TYPES.notFound, `Practice not found: ${ownerPracticeSlug}`)
    }
    return { kind: 'org', orgId: practice.id }
  }

  const org = await dataSource.getRepository(Org).findOne({
    where: { id: principal.effectiveOrgId, deactivatedAt: IsNull() },
    select: ['id', 'type', 'isPracticeGroup'],
  })
  if (org == null) {
    return problemResult(404, PROBLEM_TYPES.notFound, 'Organization not found')
  }
  if (isPracticeOrgTypeCode(org.type) || org.isPracticeGroup === true) {
    return { kind: 'org', orgId: org.id }
  }
  return problemResult(
    400,
    PROBLEM_TYPES.badRequest,
    'Invalid request',
    'ownerPracticeSlug is required when operating as a Network that is not a practice group',
  )
}

export async function getOrgProfile(
  dataSource: DataSource,
  principal: Principal,
  query: GetOrgProfileQuery,
): Promise<IwmsReadResult<OrgOperationalProfileResponse>> {
  const denied = nonclinicalAccessProblem(principal.nonclinicalScope)
  if (denied != null) return denied
  const target = await profileTargetOrgIdForRead(dataSource, principal, query.ownerPracticeSlug)
  if (target.kind === 'problem') return target
  const row = await dataSource.getRepository(OrgOperationalProfile).findOne({
    where: { orgId: target.orgId },
  })
  if (row == null || row.deactivatedAt != null) {
    return readOk(emptyProfileResponse(target.orgId))
  }
  const contacts = await loadContactLabels(dataSource, [row.ownerContactId, row.primaryContactId])
  return readOk(profileToResponse(row, contacts))
}
