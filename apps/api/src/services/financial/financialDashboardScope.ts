import type { Request, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import { Location } from '../../entities/Location'
import { LocationTag } from '../../entities/LocationTag'
import { LocationTagAssignment } from '../../entities/LocationTagAssignment'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../../middleware/problemJson'
import {
  inScopeLocationIds,
  locationInNonclinicalScope,
  operatingUnitInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
  type NonclinicalScope,
} from '../authz/resolveNonclinicalScope'
import { expandOperatingUnitToLocationIds } from '../operational/expandOperatingUnit'
import { resolveAssignedPractices } from '../featureAccess/resolveAssignedPractices'
import type { Principal } from '../../types/principal'
import type { VcpOrgRollupService } from '../vcp/vcpOrgRollupService'

export type FinancialResolvedScope =
  | { ok: true; locationIds?: number[]; focusOrgId?: number }
  | { ok: false }

export async function findOperatingUnitInRollup(
  dataSource: DataSource,
  input: {
    slug: string
    practiceOrgIds: readonly number[]
    effectiveOrgId: number
    /** Dashboard keeps this. KPI history passes false so a group-owned unit is not a scope. */
    groupOwnedFallback?: boolean
  },
): Promise<OperatingUnit | null> {
  const onPractices = await dataSource.getRepository(OperatingUnit).findOne({
    where: {
      slug: input.slug,
      orgId: In([...input.practiceOrgIds]),
      deactivatedAt: IsNull(),
    },
  })
  if (onPractices != null) return onPractices
  if (input.groupOwnedFallback === false) return null
  const effectiveOrg = await dataSource.getRepository(Org).findOne({
    where: { id: input.effectiveOrgId, deactivatedAt: IsNull() },
    select: ['id', 'isPracticeGroup'],
  })
  if (effectiveOrg?.isPracticeGroup !== true) return null
  return dataSource.getRepository(OperatingUnit).findOne({
    where: { slug: input.slug, orgId: effectiveOrg.id, deactivatedAt: IsNull() },
  })
}

/**
 * Same mutually exclusive location / operating-unit / tag / practice params as
 * VCP planner actuals, including the business-surface prune of nonclinical unit grants.
 */
export async function resolveFinancialDashboardScope(args: {
  req: Request
  res: Response
  dataSource: DataSource
  rollupService: VcpOrgRollupService
  effectiveOrgId: number
  nonclinicalScope: NonclinicalScope
  homeOrgId?: number
  principal?: Principal
}): Promise<FinancialResolvedScope> {
  const { req, res, dataSource, rollupService, effectiveOrgId, nonclinicalScope, principal } = args
  const homeOrgId = args.homeOrgId ?? effectiveOrgId

  async function resolveFilteredRollupOrgIds(): Promise<number[]> {
    const rollup = await rollupService.resolvePracticeOrgs(effectiveOrgId, homeOrgId)
    if (principal == null) return rollup.orgIds
    const assigned = await resolveAssignedPractices(
      dataSource,
      principal,
      'financial.dashboard.portfolio',
    )
    if (assigned.kind === 'none') return []
    if (assigned.kind === 'practices') {
      const allowed = new Set(assigned.practiceOrgIds)
      return rollup.orgIds.filter((id) => allowed.has(id))
    }
    return rollup.orgIds
  }

  let locationId: number | undefined
  if (typeof req.query.locationId === 'string' && req.query.locationId.length > 0) {
    const parsed = Number.parseInt(req.query.locationId, 10)
    if (!Number.isFinite(parsed) || parsed < 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid locationId',
        'locationId must be a non-negative integer',
      )
      return { ok: false }
    }
    locationId = parsed
  }

  const operatingUnitSlug =
    typeof req.query.operatingUnitSlug === 'string' && req.query.operatingUnitSlug.length > 0
      ? req.query.operatingUnitSlug
      : undefined
  const tagSlug =
    typeof req.query.tagSlug === 'string' && req.query.tagSlug.length > 0
      ? req.query.tagSlug
      : undefined
  const practiceSlug =
    typeof req.query.practiceSlug === 'string' && req.query.practiceSlug.length > 0
      ? req.query.practiceSlug
      : undefined

  const scopeCount =
    (locationId != null ? 1 : 0) +
    (operatingUnitSlug != null ? 1 : 0) +
    (tagSlug != null ? 1 : 0) +
    (practiceSlug != null ? 1 : 0)
  if (scopeCount > 1) {
    sendProblem(
      res,
      400,
      PROBLEM_TYPES.badRequest,
      'Invalid scope',
      'Specify at most one of locationId, operatingUnitSlug, tagSlug, or practiceSlug',
    )
    return { ok: false }
  }

  let locationIds: number[] | undefined
  let focusOrgId: number | undefined
  let scopeKind: 'location' | 'operating_unit' | 'tag' | 'practice' | undefined
  let scopeSlug: string | undefined

  if (practiceSlug != null) {
    const rollupOrgIds = await resolveFilteredRollupOrgIds()
    if (rollupOrgIds.length === 0) {
      sendProblem(
        res,
        404,
        PROBLEM_TYPES.notFound,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
      )
      return { ok: false }
    }
    const practice = await dataSource.getRepository(Org).findOne({
      where: { slug: practiceSlug, id: In(rollupOrgIds), deactivatedAt: IsNull() },
      select: ['id', 'slug'],
    })
    if (practice == null) {
      sendProblem(
        res,
        404,
        PROBLEM_TYPES.notFound,
        'Practice not found',
        'practiceSlug is not part of this practice rollup',
      )
      return { ok: false }
    }
    focusOrgId = practice.id
    scopeKind = 'practice'
    scopeSlug = practiceSlug
  } else if (locationId != null) {
    const rollupOrgIds = await resolveFilteredRollupOrgIds()
    const inRollup =
      locationId === 0
        ? rollupOrgIds.length > 0
        : rollupOrgIds.length > 0 &&
          (await dataSource.getRepository(Location).findOne({
            where: { id: locationId, orgId: In(rollupOrgIds), deactivatedAt: IsNull() },
            select: ['id'],
          })) != null
    if (!inRollup) {
      sendProblem(
        res,
        404,
        PROBLEM_TYPES.notFound,
        'Location not found',
        'locationId is not part of this practice rollup',
      )
      return { ok: false }
    }
    locationIds = [locationId]
    scopeKind = 'location'
  } else if (operatingUnitSlug != null || tagSlug != null) {
    const rollupOrgIds = await resolveFilteredRollupOrgIds()
    if (rollupOrgIds.length === 0) {
      sendProblem(
        res,
        404,
        PROBLEM_TYPES.notFound,
        'Not found',
        operatingUnitSlug != null
          ? 'operatingUnitSlug is not part of this practice rollup'
          : 'tagSlug is not part of this practice rollup',
      )
      return { ok: false }
    }

    if (operatingUnitSlug != null) {
      const unit = await findOperatingUnitInRollup(dataSource, {
        slug: operatingUnitSlug,
        practiceOrgIds: rollupOrgIds,
        effectiveOrgId,
      })
      if (unit == null) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Operating unit not found',
          'operatingUnitSlug is not part of this practice rollup',
        )
        return { ok: false }
      }
      const expanded = await expandOperatingUnitToLocationIds(dataSource, unit.id)
      if (expanded.length === 0) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Operating unit has no locations',
          'operatingUnitSlug resolves to zero locations',
        )
        return { ok: false }
      }
      const locSet = new Set(rollupOrgIds)
      const locs = await dataSource.getRepository(Location).find({
        where: { id: In(expanded), deactivatedAt: IsNull() },
        select: ['id', 'orgId'],
      })
      locationIds = locs.filter((l) => locSet.has(l.orgId)).map((l) => l.id)
      if (locationIds.length === 0) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Operating unit has no locations',
          'operatingUnitSlug resolves to zero locations in this practice rollup',
        )
        return { ok: false }
      }
      scopeKind = 'operating_unit'
      scopeSlug = operatingUnitSlug
    } else if (tagSlug != null) {
      const tag = await dataSource.getRepository(LocationTag).findOne({
        where: {
          slug: tagSlug,
          orgId: In(rollupOrgIds),
          deactivatedAt: IsNull(),
        },
      })
      if (tag == null) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Location tag not found',
          'tagSlug is not part of this practice rollup',
        )
        return { ok: false }
      }
      const assignments = await dataSource
        .getRepository(LocationTagAssignment)
        .createQueryBuilder('a')
        .innerJoin(Location, 'l', 'l.id = a.locationId')
        .where('a.locationTagId = :tagId', { tagId: tag.id })
        .andWhere('l.orgId IN (:...orgIds)', { orgIds: rollupOrgIds })
        .andWhere('l.deactivatedAt IS NULL')
        .select('l.id', 'id')
        .getRawMany<{ id: number }>()
      if (assignments.length === 0) {
        sendProblem(
          res,
          404,
          PROBLEM_TYPES.notFound,
          'Location tag has no locations',
          'tagSlug resolves to zero locations in this practice rollup',
        )
        return { ok: false }
      }
      locationIds = assignments.map((row) => row.id)
      scopeKind = 'tag'
      scopeSlug = tagSlug
    }
  } else if (principal != null) {
    const assigned = await resolveAssignedPractices(
      dataSource,
      principal,
      'financial.dashboard.portfolio',
    )
    if (assigned.kind === 'none') {
      locationIds = []
    } else if (assigned.kind === 'practices') {
      const rollupOrgIds = await resolveFilteredRollupOrgIds()
      if (rollupOrgIds.length === 0) {
        locationIds = []
      } else {
        const locs = await dataSource.getRepository(Location).find({
          where: { orgId: In(rollupOrgIds), deactivatedAt: IsNull() },
          select: ['id'],
        })
        locationIds = locs.map((l) => l.id)
      }
    }
  }

  const granted = inScopeLocationIds(nonclinicalScope)
  if (granted != null) {
    if (scopeKind === 'practice' && focusOrgId != null) {
      const practiceLocs = await dataSource.getRepository(Location).find({
        where: { orgId: focusOrgId, deactivatedAt: IsNull() },
        select: ['id'],
      })
      locationIds = practiceLocs.map((l) => l.id).filter((id) => granted.includes(id))
      if (locationIds.length === 0) {
        sendOutOfUnitScopeNotFound(res, 'Practice not found')
        return { ok: false }
      }
    } else if (locationIds == null) {
      locationIds = granted
    } else if (scopeKind === 'location') {
      const requested = locationIds[0]
      if (requested == null || !locationInNonclinicalScope(nonclinicalScope, requested)) {
        sendOutOfUnitScopeNotFound(res, 'Location not found')
        return { ok: false }
      }
    } else if (scopeKind === 'operating_unit') {
      const unit = await dataSource.getRepository(OperatingUnit).findOne({
        where: { slug: scopeSlug, deactivatedAt: IsNull() },
      })
      if (unit == null || !operatingUnitInNonclinicalScope(nonclinicalScope, unit.id)) {
        sendOutOfUnitScopeNotFound(res, 'Operating unit not found')
        return { ok: false }
      }
      locationIds = locationIds.filter((id) => granted.includes(id))
      if (locationIds.length === 0) {
        sendOutOfUnitScopeNotFound(res, 'Operating unit not found')
        return { ok: false }
      }
    } else if (scopeKind === 'tag') {
      locationIds = locationIds.filter((id) => granted.includes(id))
      if (locationIds.length === 0) {
        sendOutOfUnitScopeNotFound(res, 'Location tag not found')
        return { ok: false }
      }
    }
  }

  return { ok: true, locationIds, focusOrgId }
}

/**
 * Practice-group and organization membership for a tree the caller already loaded.
 * The dashboard routes do not pass these kinds. KPI history does, with the one
 * viewer tree, so this is not a second walk.
 */
export function resolveSharedRollupScope(input: {
  kind: 'practiceGroup' | 'organization'
  slug?: string
  effectiveOrg: { id: number; slug: string; name: string } | null
  practiceIds: readonly number[]
  parentByPracticeId: ReadonlyMap<number, number | null>
  group?: { id: number; slug: string; name: string }
}):
  | { ok: true; practiceIds: number[]; slug: string; label: string }
  | { ok: false; code: 'not_found' | 'bad_request' } {
  if (input.kind === 'organization') {
    if (input.effectiveOrg == null) return { ok: false, code: 'not_found' }
    if (input.slug != null && input.slug !== input.effectiveOrg.slug) {
      return { ok: false, code: 'not_found' }
    }
    return {
      ok: true,
      practiceIds: [...input.practiceIds],
      slug: input.effectiveOrg.slug,
      label: input.effectiveOrg.name,
    }
  }
  if (input.slug == null) return { ok: false, code: 'bad_request' }
  if (input.group == null || input.group.slug !== input.slug)
    return { ok: false, code: 'not_found' }
  return {
    ok: true,
    practiceIds: input.practiceIds.filter(
      (id) => input.parentByPracticeId.get(id) === input.group?.id,
    ),
    slug: input.group.slug,
    label: input.group.name,
  }
}
