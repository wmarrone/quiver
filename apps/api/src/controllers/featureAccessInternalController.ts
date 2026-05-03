import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import type { FeatureAccessDefaultsPayload } from '@quiver/types'
import { putFeatureAccessDefaultsRequestSchema } from '@quiver/types'
import { AppDefault } from '../entities/AppDefault'
import { FeatureDefault } from '../entities/FeatureDefault'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { Principal } from '../types/principal'
import {
  diffAppDefaults,
  diffFeatureDefaults,
  type AppDefaultAuditRow,
  type FeatureDefaultAuditRow,
} from '../util/featureAccessAuditDiff'
import { parseBody } from '../util/zodBody'

export function createFeatureAccessInternalController(dataSource: DataSource): {
  getDefaults: RequestHandler
  putDefaults: RequestHandler
  deleteDefaults: RequestHandler
} {
  return {
    getDefaults: async (_req: Request, res: Response) => {
      const appDefaults = await dataSource.getRepository(AppDefault).find({ order: { id: 'ASC' } })
      const featureDefaults = await dataSource
        .getRepository(FeatureDefault)
        .find({ order: { id: 'ASC' } })
      const body: FeatureAccessDefaultsPayload = {
        appDefaults: appDefaults.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          appKey: r.appKey,
          enabled: r.enabled,
        })),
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
      const { appChanges, featureChanges } = await dataSource.transaction(async (em) => {
        const beforeApp = await em.getRepository(AppDefault).find({ order: { id: 'ASC' } })
        const beforeFeat = await em.getRepository(FeatureDefault).find({ order: { id: 'ASC' } })

        const beforeAppRows: AppDefaultAuditRow[] = beforeApp.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          appKey: r.appKey,
          enabled: r.enabled,
        }))
        const beforeFeatRows: FeatureDefaultAuditRow[] = beforeFeat.map((r) => ({
          orgType: r.orgType,
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        }))

        await em.createQueryBuilder().delete().from(AppDefault).execute()
        await em.createQueryBuilder().delete().from(FeatureDefault).execute()
        if (parsed.value.appDefaults.length > 0) {
          await em.getRepository(AppDefault).insert(
            parsed.value.appDefaults.map((row) => ({
              orgType: row.orgType,
              roleKey: row.roleKey,
              appKey: row.appKey,
              enabled: row.enabled,
            })),
          )
        }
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
          appChanges: diffAppDefaults(beforeAppRows, parsed.value.appDefaults),
          featureChanges: diffFeatureDefaults(beforeFeatRows, parsed.value.featureDefaults),
        }
      })

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      const p = (req as Request & { principal?: Principal }).principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_DEFAULT_UPDATED',
            resourceType: 'feature_access',
            resourceId: 0,
            details: {
              mode: 'replace',
              appChanges,
              featureChanges,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },

    deleteDefaults: async (req: Request, res: Response) => {
      const { priorAppDefaultCount, priorFeatureDefaultCount } = await dataSource.transaction(
        async (em) => {
          const beforeApp = await em.getRepository(AppDefault).find()
          const beforeFeat = await em.getRepository(FeatureDefault).find()
          await em.createQueryBuilder().delete().from(AppDefault).execute()
          await em.createQueryBuilder().delete().from(FeatureDefault).execute()
          return {
            priorAppDefaultCount: beforeApp.length,
            priorFeatureDefaultCount: beforeFeat.length,
          }
        },
      )
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      const p = (req as Request & { principal?: Principal }).principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_DEFAULT_UPDATED',
            resourceType: 'feature_access',
            resourceId: 0,
            details: {
              mode: 'cleared',
              priorAppDefaultCount,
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
