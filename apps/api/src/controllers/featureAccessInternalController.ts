import type { Request, RequestHandler, Response } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import type {
  ApplyFeatureTemplateResponse,
  FeatureAccessDefaultsPayload,
  FeatureTemplateDiff,
} from '@quiver/types'
import {
  applyFeatureTemplateRequestSchema,
  putFeatureAccessDefaultsRequestSchema,
} from '@quiver/types'
import { FeatureDefault } from '../entities/FeatureDefault'
import { Org } from '../entities/Org'
import { OrgFeatureGrant } from '../entities/OrgFeatureGrant'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  isClinicalFeatureEnabledRow,
} from '../services/featureAccess/supportServiceClinicalBa'
import {
  grantsFromStoredTemplate,
  loadFeatureDefaultEnabledSet,
  replaceOrgFeatureGrants,
} from '../services/featureAccess/materializeOrgFeatureGrants'
import { diffFeatureDefaults, type FeatureDefaultAuditRow } from '../util/featureAccessAuditDiff'
import { parseBody } from '../util/zodBody'

export function createFeatureAccessInternalController(dataSource: DataSource): {
  getDefaults: RequestHandler
  putDefaults: RequestHandler
  deleteDefaults: RequestHandler
  previewApplyTemplate: RequestHandler
  applyTemplate: RequestHandler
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
      // Clinical defaults are per org-type, not per org. Support Service orgs
      // may only receive clinical access via org overrides after every outgoing
      // support-service edge is a HIPAA BA — never as a type-wide default.
      const ssClinical = parsed.value.featureDefaults.some(
        (r) => r.orgType === SUPPORT_SERVICE_ORG_TYPE_CODE && isClinicalFeatureEnabledRow(r),
      )
      if (ssClinical) {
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

    previewApplyTemplate: async (req: Request, res: Response) => {
      const slugs = String(req.query.orgSlugs ?? '')
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0)
      if (slugs.length === 0) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', 'orgSlugs is required')
        return
      }
      const diffs = await buildTemplateDiffs(dataSource, slugs)
      const body: ApplyFeatureTemplateResponse = { diffs }
      res.json(body)
    },

    applyTemplate: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, applyFeatureTemplateRequestSchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const diffs = await buildTemplateDiffs(dataSource, parsed.value.orgSlugs)
      const orgIdBySlug = new Map<string, number>()
      await dataSource.transaction(async (em) => {
        for (const diff of diffs) {
          const org = await em.getRepository(Org).findOne({
            where: { slug: diff.orgSlug, deactivatedAt: IsNull() },
          })
          if (org == null) continue
          orgIdBySlug.set(org.slug, org.id)
          await replaceOrgFeatureGrants(em, org.id, org.type, org.isPracticeGroup, null)
        }
      })
      const audit = req.audit
      const p = req.principal
      if (audit && p != null) {
        await audit.log(
          {
            action: 'FEATURE_OVERRIDE_UPDATED',
            resourceType: 'feature_access',
            resourceId: 0,
            details: { mode: 'apply-template', orgSlugs: parsed.value.orgSlugs },
          },
          p,
        )
        for (const diff of diffs) {
          const orgId = orgIdBySlug.get(diff.orgSlug)
          if (orgId == null) continue
          await audit.log(
            {
              action: 'FEATURE_OVERRIDE_UPDATED',
              resourceType: 'organization',
              resourceId: orgId,
              effectiveOrgId: orgId,
              details: {
                mode: 'apply-template',
                orgSlug: diff.orgSlug,
                featureChanges: diff.changes.map((c) => ({
                  roleKey: c.roleKey,
                  featureKey: c.featureKey,
                  before: c.current,
                  after: c.next,
                })),
              },
            },
            p,
          )
        }
      }
      const body: ApplyFeatureTemplateResponse = { diffs }
      res.json(body)
    },
  }
}

async function buildTemplateDiffs(
  dataSource: DataSource,
  slugs: string[],
): Promise<FeatureTemplateDiff[]> {
  const orgs = await dataSource.getRepository(Org).find({
    where: { slug: In(slugs), deactivatedAt: IsNull() },
  })
  const enabledSet = await loadFeatureDefaultEnabledSet(dataSource.manager)
  const diffs: FeatureTemplateDiff[] = []
  for (const org of orgs) {
    const current = await dataSource
      .getRepository(OrgFeatureGrant)
      .find({ where: { orgId: org.id } })
    const currentMap = new Map(current.map((r) => [`${r.roleKey}\0${r.featureKey}`, r.enabled]))
    const next = grantsFromStoredTemplate(org.type, org.isPracticeGroup, enabledSet, null)
    const changes = next
      .filter(
        (cell) => (currentMap.get(`${cell.roleKey}\0${cell.featureKey}`) ?? false) !== cell.enabled,
      )
      .map((cell) => ({
        roleKey: cell.roleKey,
        featureKey: cell.featureKey,
        current: currentMap.get(`${cell.roleKey}\0${cell.featureKey}`) ?? false,
        next: cell.enabled,
      }))
    diffs.push({ orgSlug: org.slug, orgName: org.name, changes })
  }
  return diffs
}
