import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import { putOrgFeatureAccessOverridesRequestSchema } from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgFeatureOverride } from '../entities/OrgFeatureOverride'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  isClinicalFeatureEnabledRow,
  loadActiveOutgoingSupportServiceEdges,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../services/featureAccess/supportServiceClinicalBa'
import {
  diffOrgFeatureOverrides,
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
      const featureOverrides = await dataSource
        .getRepository(OrgFeatureOverride)
        .find({ where: { orgId: org.id }, order: { id: 'ASC' } })
      const body: OrgFeatureAccessOverridesPayload = {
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

      const wantsClinical =
        org.type === SUPPORT_SERVICE_ORG_TYPE_CODE &&
        parsed.value.featureOverrides.some(isClinicalFeatureEnabledRow)
      if (wantsClinical) {
        const edges = await loadActiveOutgoingSupportServiceEdges(dataSource, org.id)
        if (
          !supportServiceClinicalRequiresAllOutgoingBa({
            orgType: org.type,
            clinicalEnabled: true,
            activeOutgoingSupportServiceEdges: edges,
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
      }

      const { featureChanges } = await dataSource.transaction(async (em) => {
        const beforeFeat = await em
          .getRepository(OrgFeatureOverride)
          .find({ where: { orgId: org.id }, order: { id: 'ASC' } })

        const beforeFeatRows: OrgFeatureOverrideAuditRow[] = beforeFeat.map((r) => ({
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        }))

        await em.delete(OrgFeatureOverride, { orgId: org.id })
        for (const row of parsed.value.featureOverrides) {
          await em.insert(OrgFeatureOverride, {
            orgId: org.id,
            roleKey: row.roleKey,
            featureKey: row.featureKey,
            enabled: row.enabled,
          })
        }

        return {
          featureChanges: diffOrgFeatureOverrides(beforeFeatRows, parsed.value.featureOverrides),
        }
      })

      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_OVERRIDE_UPDATED',
            resourceType: 'organization',
            resourceId: org.id,
            details: {
              mode: 'replace',
              orgSlug: org.slug,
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
      const { priorFeatureOverrideCount } = await dataSource.transaction(async (em) => {
        const priorFeatureOverrideCount = await em
          .getRepository(OrgFeatureOverride)
          .count({ where: { orgId: org.id } })
        await em.delete(OrgFeatureOverride, { orgId: org.id })
        return { priorFeatureOverrideCount }
      })
      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_OVERRIDE_UPDATED',
            resourceType: 'organization',
            resourceId: org.id,
            details: {
              mode: 'cleared',
              orgSlug: org.slug,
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
