import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import { putOrgFeatureAccessOverridesRequestSchema } from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgAppOverride } from '../entities/OrgAppOverride'
import { OrgFeatureOverride } from '../entities/OrgFeatureOverride'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { Principal } from '../types/principal'
import {
  diffOrgAppOverrides,
  diffOrgFeatureOverrides,
  type OrgAppOverrideAuditRow,
  type OrgFeatureOverrideAuditRow,
} from '../util/featureAccessAuditDiff'
import { parseBody } from '../util/zodBody'
import { requireSlugParam } from '../util/resourceSlug'

export function createOrgFeatureAccessController(dataSource: DataSource): {
  getOverrides: RequestHandler
  putOverrides: RequestHandler
  deleteOverrides: RequestHandler
} {
  return {
    getOverrides: async (req: Request, res: Response) => {
      const slugParsed = requireSlugParam(req, res, 'Organization', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: slugParsed, deactivatedAt: IsNull() },
      })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const appOverrides = await dataSource
        .getRepository(OrgAppOverride)
        .find({ where: { orgId: org.id }, order: { id: 'ASC' } })
      const featureOverrides = await dataSource
        .getRepository(OrgFeatureOverride)
        .find({ where: { orgId: org.id }, order: { id: 'ASC' } })
      const body: OrgFeatureAccessOverridesPayload = {
        appOverrides: appOverrides.map((r) => ({
          roleKey: r.roleKey,
          appKey: r.appKey,
          enabled: r.enabled,
        })),
        featureOverrides: featureOverrides.map((r) => ({
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        })),
      }
      res.json(body)
    },

    putOverrides: async (req: Request, res: Response) => {
      const slugParsed = requireSlugParam(req, res, 'Organization', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, putOrgFeatureAccessOverridesRequestSchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: slugParsed, deactivatedAt: IsNull() },
      })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }

      const { appChanges, featureChanges } = await dataSource.transaction(async (em) => {
        const beforeApp = await em
          .getRepository(OrgAppOverride)
          .find({ where: { orgId: org.id }, order: { id: 'ASC' } })
        const beforeFeat = await em
          .getRepository(OrgFeatureOverride)
          .find({ where: { orgId: org.id }, order: { id: 'ASC' } })

        const beforeAppRows: OrgAppOverrideAuditRow[] = beforeApp.map((r) => ({
          roleKey: r.roleKey,
          appKey: r.appKey,
          enabled: r.enabled,
        }))
        const beforeFeatRows: OrgFeatureOverrideAuditRow[] = beforeFeat.map((r) => ({
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        }))

        await em.delete(OrgAppOverride, { orgId: org.id })
        await em.delete(OrgFeatureOverride, { orgId: org.id })
        for (const row of parsed.value.appOverrides) {
          await em.insert(OrgAppOverride, {
            orgId: org.id,
            roleKey: row.roleKey,
            appKey: row.appKey,
            enabled: row.enabled,
          })
        }
        for (const row of parsed.value.featureOverrides) {
          await em.insert(OrgFeatureOverride, {
            orgId: org.id,
            roleKey: row.roleKey,
            featureKey: row.featureKey,
            enabled: row.enabled,
          })
        }

        return {
          appChanges: diffOrgAppOverrides(beforeAppRows, parsed.value.appOverrides),
          featureChanges: diffOrgFeatureOverrides(beforeFeatRows, parsed.value.featureOverrides),
        }
      })

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      const p = (req as Request & { principal?: Principal }).principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_OVERRIDE_UPDATED',
            resourceType: 'organization',
            resourceId: org.id,
            details: {
              mode: 'replace',
              orgSlug: org.slug,
              appChanges,
              featureChanges,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },

    deleteOverrides: async (req: Request, res: Response) => {
      const slugParsed = requireSlugParam(req, res, 'Organization', 'format-only')
      if (slugParsed == null) {
        return
      }
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: slugParsed, deactivatedAt: IsNull() },
      })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const { priorAppOverrideCount, priorFeatureOverrideCount } = await dataSource.transaction(
        async (em) => {
          const priorAppOverrideCount = await em
            .getRepository(OrgAppOverride)
            .count({ where: { orgId: org.id } })
          const priorFeatureOverrideCount = await em
            .getRepository(OrgFeatureOverride)
            .count({ where: { orgId: org.id } })
          await em.delete(OrgAppOverride, { orgId: org.id })
          await em.delete(OrgFeatureOverride, { orgId: org.id })
          return { priorAppOverrideCount, priorFeatureOverrideCount }
        },
      )
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      const p = (req as Request & { principal?: Principal }).principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_OVERRIDE_UPDATED',
            resourceType: 'organization',
            resourceId: org.id,
            details: {
              mode: 'cleared',
              orgSlug: org.slug,
              priorAppOverrideCount,
              priorFeatureOverrideCount,
            },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
