import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { FeatureAccessDefaultsPayload } from '@quiver/types'
import { putFeatureAccessDefaultsRequestSchema } from '@quiver/types'
import { FeatureDefault } from '../entities/FeatureDefault'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  isClinicalFeatureEnabledRow,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../services/featureAccess/supportServiceClinicalBa'
import { diffFeatureDefaults, type FeatureDefaultAuditRow } from '../util/featureAccessAuditDiff'
import { parseBody } from '../util/zodBody'

export function createFeatureAccessInternalController(dataSource: DataSource): {
  getDefaults: RequestHandler
  putDefaults: RequestHandler
  deleteDefaults: RequestHandler
} {
  return {
    getDefaults: async (_req: Request, res: Response) => {
      const featureDefaults = await dataSource
        .getRepository(FeatureDefault)
        .find({ order: { id: 'ASC' } })
      const body: FeatureAccessDefaultsPayload = {
        featureDefaults: featureDefaults.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        })),
      }
      res.json(body)
    },

    putDefaults: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, putFeatureAccessDefaultsRequestSchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const ssClinical = parsed.value.featureDefaults.some(
        (r) => r.orgType === SUPPORT_SERVICE_ORG_TYPE_CODE && isClinicalFeatureEnabledRow(r),
      )
      if (
        ssClinical &&
        !supportServiceClinicalRequiresAllOutgoingBa({
          orgType: SUPPORT_SERVICE_ORG_TYPE_CODE,
          clinicalEnabled: true,
          activeOutgoingSupportServiceEdges: [],
        })
      ) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
        )
        return
      }
      const { featureChanges } = await dataSource.transaction(async (em) => {
        const beforeFeat = await em.getRepository(FeatureDefault).find({ order: { id: 'ASC' } })

        const beforeFeatRows: FeatureDefaultAuditRow[] = beforeFeat.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        }))

        await em.createQueryBuilder().delete().from(FeatureDefault).execute()
        if (parsed.value.featureDefaults.length > 0) {
          await em.getRepository(FeatureDefault).insert(
            parsed.value.featureDefaults.map((row) => ({
              orgType: row.orgType,
              roleKey: row.roleKey,
              featureKey: row.featureKey,
              enabled: row.enabled,
            })),
          )
        }

        return {
          featureChanges: diffFeatureDefaults(beforeFeatRows, parsed.value.featureDefaults),
        }
      })

      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_DEFAULT_UPDATED',
            resourceType: 'feature_access',
            resourceId: 0,
            details: {
              mode: 'replace',
              featureChanges,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },

    deleteDefaults: async (req: Request, res: Response) => {
      const { priorFeatureDefaultCount } = await dataSource.transaction(async (em) => {
        const beforeFeat = await em.getRepository(FeatureDefault).find()
        await em.createQueryBuilder().delete().from(FeatureDefault).execute()
        return {
          priorFeatureDefaultCount: beforeFeat.length,
        }
      })
      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_DEFAULT_UPDATED',
            resourceType: 'feature_access',
            resourceId: 0,
            details: {
              mode: 'cleared',
              priorFeatureDefaultCount,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
