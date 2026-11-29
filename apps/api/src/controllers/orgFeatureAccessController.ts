import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import type { OrgFeatureAccessOverridesPayload } from '@quiver/types'
import { putOrgFeatureAccessOverridesRequestSchema, roleKeysForOrg } from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgFeatureGrant } from '../entities/OrgFeatureGrant'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  isClinicalFeatureEnabledRow,
  loadActiveOutgoingSupportServiceEdges,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../services/featureAccess/supportServiceClinicalBa'
import {
  completeGrantChecklist,
  replaceOrgFeatureGrants,
  replaceOrgFeatureGrantsFromCells,
} from '../services/featureAccess/materializeOrgFeatureGrants'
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
      const grants = await dataSource
        .getRepository(OrgFeatureGrant)
        .find({ where: { orgId: org.id }, order: { id: 'ASC' } })
      const body: OrgFeatureAccessOverridesPayload = {
        featureOverrides: grants.map((r) => ({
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

      const allowedRoles = new Set<string>(roleKeysForOrg(org.type, org.isPracticeGroup))
      if (parsed.value.featureOverrides.some((row) => !allowedRoles.has(row.roleKey))) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid role key',
          'Grant rows must match the organization’s role columns.',
        )
        return
      }

      const cells = completeGrantChecklist(
        org.type,
        org.isPracticeGroup,
        parsed.value.featureOverrides,
      )
      const wantsClinical =
        org.type === SUPPORT_SERVICE_ORG_TYPE_CODE && cells.some(isClinicalFeatureEnabledRow)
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
          .getRepository(OrgFeatureGrant)
          .find({ where: { orgId: org.id }, order: { id: 'ASC' } })

        const beforeFeatRows: OrgFeatureOverrideAuditRow[] = beforeFeat.map((r) => ({
          roleKey: r.roleKey,
          featureKey: r.featureKey,
          enabled: r.enabled,
        }))

        await replaceOrgFeatureGrantsFromCells(em, org.id, cells)

        return {
          featureChanges: diffOrgFeatureOverrides(beforeFeatRows, cells),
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
          .getRepository(OrgFeatureGrant)
          .count({ where: { orgId: org.id } })
        await replaceOrgFeatureGrants(em, org.id, org.type, org.isPracticeGroup, null)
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
              mode: 'reset-to-template',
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
