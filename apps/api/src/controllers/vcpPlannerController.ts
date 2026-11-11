import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In, IsNull } from 'typeorm'
import { VCP_ACTUALS_HORIZONS, type VcpPlannerActualsScopeKind } from '@quiver/types'
import { Location } from '../entities/Location'
import { LocationTag } from '../entities/LocationTag'
import { LocationTagAssignment } from '../entities/LocationTagAssignment'
import { OperatingUnit } from '../entities/OperatingUnit'
import { Org } from '../entities/Org'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import {
  assertNonclinicalAccess,
  inScopeLocationIds,
  locationInNonclinicalScope,
  operatingUnitInNonclinicalScope,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import {
  createVcpPlannerActualsService,
  VcpPlannerLocationNotInScopeError,
} from '../services/vcp/vcpPlannerActualsService'
import { VcpOrgRollupService } from '../services/vcp/vcpOrgRollupService'
import { expandOperatingUnitToLocationIds } from '../services/operational/expandOperatingUnit'

export function createVcpPlannerController(dataSource: DataSource): {
  getActuals: RequestHandler
} {
  const actualsService = createVcpPlannerActualsService(dataSource)
  const rollupService = new VcpOrgRollupService(dataSource)

  return {
    getActuals: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const rawHorizon = typeof req.query.horizon === 'string' ? req.query.horizon : ''
      if (!VCP_ACTUALS_HORIZONS.includes(rawHorizon as (typeof VCP_ACTUALS_HORIZONS)[number])) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid horizon',
          `horizon must be one of: ${VCP_ACTUALS_HORIZONS.join(', ')}`,
        )
        return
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
          return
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

      const scopeCount =
        (locationId != null ? 1 : 0) +
        (operatingUnitSlug != null ? 1 : 0) +
        (tagSlug != null ? 1 : 0)
      if (scopeCount > 1) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid scope',
          'Specify at most one of locationId, operatingUnitSlug, or tagSlug',
        )
        return
      }

      let locationIds: number[] | undefined
      let scopeKind: VcpPlannerActualsScopeKind | undefined
      let scopeSlug: string | undefined

      try {
        if (locationId != null) {
          locationIds = [locationId]
          scopeKind = 'location'
        } else if (operatingUnitSlug != null || tagSlug != null) {
          const rollup = await rollupService.resolvePracticeOrgs(p.effectiveOrgId, p.orgId, {
            isAdmin: p.isAdmin,
            operatorGrant: isOperator(p),
          })
          if (rollup.orgIds.length === 0) {
            sendProblem(
              res,
              404,
              PROBLEM_TYPES.notFound,
              'Not found',
              operatingUnitSlug != null
                ? 'operatingUnitSlug is not part of this practice rollup'
                : 'tagSlug is not part of this practice rollup',
            )
            return
          }

          if (operatingUnitSlug != null) {
            let unit = await dataSource.getRepository(OperatingUnit).findOne({
              where: {
                slug: operatingUnitSlug,
                orgId: In(rollup.orgIds),
                deactivatedAt: IsNull(),
              },
            })
            if (unit == null) {
              const effectiveOrg = await dataSource.getRepository(Org).findOne({
                where: { id: p.effectiveOrgId, deactivatedAt: IsNull() },
                select: ['id', 'isPracticeGroup'],
              })
              if (effectiveOrg?.isPracticeGroup === true) {
                unit = await dataSource.getRepository(OperatingUnit).findOne({
                  where: {
                    slug: operatingUnitSlug,
                    orgId: effectiveOrg.id,
                    deactivatedAt: IsNull(),
                  },
                })
              }
            }
            if (unit == null) {
              sendProblem(
                res,
                404,
                PROBLEM_TYPES.notFound,
                'Operating unit not found',
                'operatingUnitSlug is not part of this practice rollup',
              )
              return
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
              return
            }
            const locSet = new Set(rollup.orgIds)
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
              return
            }
            scopeKind = 'operating_unit'
            scopeSlug = operatingUnitSlug
          } else if (tagSlug != null) {
            const tag = await dataSource.getRepository(LocationTag).findOne({
              where: {
                slug: tagSlug,
                orgId: In(rollup.orgIds),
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
              return
            }
            const assignments = await dataSource
              .getRepository(LocationTagAssignment)
              .createQueryBuilder('a')
              .innerJoin(Location, 'l', 'l.id = a.locationId')
              .where('a.locationTagId = :tagId', { tagId: tag.id })
              .andWhere('l.orgId IN (:...orgIds)', { orgIds: rollup.orgIds })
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
              return
            }
            locationIds = assignments.map((row) => row.id)
            scopeKind = 'tag'
            scopeSlug = tagSlug
          }
        }

        const granted = inScopeLocationIds(p.nonclinicalScope)
        if (granted != null) {
          if (locationIds == null) {
            locationIds = granted
            scopeKind = 'operating_unit'
          } else if (scopeKind === 'location') {
            const requested = locationIds[0]
            if (requested == null || !locationInNonclinicalScope(p.nonclinicalScope, requested)) {
              sendOutOfUnitScopeNotFound(res, 'Location not found')
              return
            }
          } else if (scopeKind === 'operating_unit') {
            const unit = await dataSource.getRepository(OperatingUnit).findOne({
              where: { slug: scopeSlug, deactivatedAt: IsNull() },
            })
            if (unit == null || !operatingUnitInNonclinicalScope(p.nonclinicalScope, unit.id)) {
              sendOutOfUnitScopeNotFound(res, 'Operating unit not found')
              return
            }
            locationIds = locationIds.filter((id) => granted.includes(id))
            if (locationIds.length === 0) {
              sendOutOfUnitScopeNotFound(res, 'Operating unit not found')
              return
            }
          } else if (scopeKind === 'tag') {
            locationIds = locationIds.filter((id) => granted.includes(id))
            if (locationIds.length === 0) {
              sendOutOfUnitScopeNotFound(res, 'Location tag not found')
              return
            }
          }
        }

        const result = await actualsService.getActuals(
          p.effectiveOrgId,
          rawHorizon as (typeof VCP_ACTUALS_HORIZONS)[number],
          {
            locationIds,
            scopeKind,
            scopeSlug,
            homeOrgId: p.orgId,
            operatorGrant: isOperator(p),
          },
        )
        res.json(result)
      } catch (err) {
        if (err instanceof VcpPlannerLocationNotInScopeError) {
          sendProblem(
            res,
            404,
            PROBLEM_TYPES.notFound,
            'Location not found',
            'locationId is not part of this practice rollup',
          )
          return
        }
        throw err
      }
    },
  }
}
