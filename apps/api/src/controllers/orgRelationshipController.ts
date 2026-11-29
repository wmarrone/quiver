import type { Request, RequestHandler, Response } from 'express'
import { IsNull, QueryFailedError, type DataSource } from 'typeorm'
import type { OrgRelationshipResponse } from '@quiver/types'
import {
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  createOrgRelationshipRequestSchema,
  isStakeholderContextCode,
  orgRelationshipListQuerySchema,
  patchOrgRelationshipRequestSchema,
  validatePairing,
} from '@quiver/types'
import { Org } from '../entities/Org'
import { OrgRelationship } from '../entities/OrgRelationship'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { parseBody, parseQuery } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { problems } from '../middleware/problemFactories'
import type { Principal } from '../types/principal'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { parseBoolQuery } from '../util/requestQuery'
import { holdingCycleWouldExist } from '../services/orgRelationships/holdingCycle'
import { lockOrgRows } from '../services/orgRelationships/lockOrgRows'
import {
  SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE,
  SUPPORT_SERVICE_CONTEXT_CODE,
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  checkSupportServiceClinicalBa,
  loadActiveOutgoingSupportServiceEdges,
  orgHasEnabledClinicalFeatures,
  supportServiceClinicalRequiresAllOutgoingBa,
} from '../services/featureAccess/supportServiceClinicalBa'
import { pruneGroupMembershipsReachedThrough } from '../services/operational/groupMembershipCascade'
import {
  emitPrunedFeatureAssignmentAudits,
  pruneFeatureAssignmentsReachedThrough,
  type PrunedFeatureAssignmentAudit,
} from '../services/featureAccess/pruneFeatureAssignments'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const AUD_PRACTICE_TYPE_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE_TYPE_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code

function isPracticeOrgType(typeCode: number): boolean {
  return typeCode === AUD_PRACTICE_TYPE_CODE || typeCode === ENT_PRACTICE_TYPE_CODE
}

class OrgEndpointUnavailableError extends Error {
  constructor() {
    super('sourceOrgSlug and targetOrgSlug must refer to existing organizations.')
    this.name = 'OrgEndpointUnavailableError'
  }
}

/** Which unique index MySQL reported on duplicate key (1062), when present in the message. */
function mysqlDuplicateOrgRelIndex(err: unknown): 'owner_active_target' | 'triple_active' | null {
  if (!(err instanceof QueryFailedError)) {
    return null
  }
  const msg = err.message
  if (msg.includes('UQ_org_rel_owner_active_target')) {
    return 'owner_active_target'
  }
  if (msg.includes('UQ_org_rel_source_target_context_active')) {
    return 'triple_active'
  }
  return null
}

function relToResponse(
  r: OrgRelationship,
  orgSlugById: ReadonlyMap<number, string>,
): OrgRelationshipResponse {
  return {
    id: r.id,
    slug: r.slug,
    sourceOrgId: r.sourceOrgId,
    targetOrgId: r.targetOrgId,
    sourceOrgSlug: orgSlugById.get(r.sourceOrgId) ?? '',
    targetOrgSlug: orgSlugById.get(r.targetOrgId) ?? '',
    context: r.context,
    isHipaaBa: r.isHipaaBa,
    metadata: r.metadata,
    deactivatedAt: r.deactivatedAt != null ? r.deactivatedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

async function loadOrgSlugMap(
  dataSource: DataSource,
  rows: readonly OrgRelationship[],
): Promise<Map<number, string>> {
  const ids = new Set<number>()
  for (const r of rows) {
    ids.add(r.sourceOrgId)
    ids.add(r.targetOrgId)
  }
  if (ids.size === 0) return new Map()
  const orgs = await dataSource
    .getRepository(Org)
    .createQueryBuilder('o')
    .select(['o.id', 'o.slug'])
    .where('o.id IN (:...ids)', { ids: [...ids] })
    .getMany()
  return new Map(orgs.map((o) => [o.id, o.slug]))
}

export function createOrgRelationshipController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  listByOrgSlug: RequestHandler
  getBySlug: RequestHandler
  patchBySlug: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const parsed = parseQuery(req.query, orgRelationshipListQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const orgRepo = dataSource.getRepository(Org)
      let sourceOrgId: number | null = null
      let targetOrgId: number | null = null
      if (parsed.value.sourceOrgSlug != null) {
        const src = await orgRepo.findOne({
          where: { slug: parsed.value.sourceOrgSlug },
          select: ['id'],
        })
        if (src == null) {
          res.json([])
          return
        }
        sourceOrgId = src.id
      }
      if (parsed.value.targetOrgSlug != null) {
        const tgt = await orgRepo.findOne({
          where: { slug: parsed.value.targetOrgSlug },
          select: ['id'],
        })
        if (tgt == null) {
          res.json([])
          return
        }
        targetOrgId = tgt.id
      }
      const qb = dataSource
        .getRepository(OrgRelationship)
        .createQueryBuilder('r')
        .orderBy('r.id', 'ASC')
      if (sourceOrgId != null) {
        qb.andWhere('r.sourceOrgId = :s', { s: sourceOrgId })
      }
      if (targetOrgId != null) {
        qb.andWhere('r.targetOrgId = :t', { t: targetOrgId })
      }
      if (parsed.value.context != null) {
        qb.andWhere('r.context = :c', { c: parsed.value.context })
      }
      if (parsed.value.includeDeactivated !== true) {
        qb.andWhere('r.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const slugMap = await loadOrgSlugMap(dataSource, rows)
      res.json(rows.map((r) => relToResponse(r, slugMap)))
    },

    create: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, createOrgRelationshipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = req.principal
      if (p == null) {
        return
      }
      if (parsed.value.sourceOrgSlug === parsed.value.targetOrgSlug) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid relationship',
          'Source and target organization must differ.',
        )
        return
      }
      const orgRepo = dataSource.getRepository(Org)
      const [src, tgt] = await Promise.all([
        orgRepo.findOne({ where: { slug: parsed.value.sourceOrgSlug } }),
        orgRepo.findOne({ where: { slug: parsed.value.targetOrgSlug } }),
      ])
      if (src == null || tgt == null || src.deactivatedAt != null || tgt.deactivatedAt != null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid reference',
          'sourceOrgSlug and targetOrgSlug must refer to existing organizations.',
        )
        return
      }
      const sourceOrgId = src.id
      const targetOrgId = tgt.id
      const pairing = validatePairing(src.type, parsed.value.context, tgt.type)
      if (!pairing.ok) {
        await recordAuditEvent(
          { dataSource, request: req, principal: p },
          {
            action: 'ACCESS_DENIED',
            resourceType: 'org_relationship',
            resourceId: 0,
            details: {
              reason: 'relationship_type_pairing',
              message: pairing.message,
              sourceOrgId,
              targetOrgId,
              sourceOrgSlug: src.slug,
              targetOrgSlug: tgt.slug,
              context: parsed.value.context,
            },
          },
        )
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid relationship', pairing.message)
        return
      }
      if (pairing.forbidsHipaaBa === true && parsed.value.isHipaaBa === true) {
        await recordAuditEvent(
          { dataSource, request: req, principal: p },
          {
            action: 'ACCESS_DENIED',
            resourceType: 'org_relationship',
            resourceId: 0,
            details: {
              reason: 'stakeholder_forbids_hipaa_ba',
              sourceOrgId,
              targetOrgId,
              sourceOrgSlug: src.slug,
              targetOrgSlug: tgt.slug,
              context: parsed.value.context,
            },
          },
        )
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid relationship',
          'Stakeholder relationships cannot be marked as HIPAA business associate edges.',
        )
        return
      }
      const relRepo = dataSource.getRepository(OrgRelationship)
      if (parsed.value.context === PORTFOLIO_CONTEXT_CODE && isPracticeOrgType(tgt.type)) {
        const activePortfolioParent = await relRepo.findOne({
          where: {
            targetOrgId,
            context: PORTFOLIO_CONTEXT_CODE,
            deactivatedAt: IsNull(),
          },
        })
        if (activePortfolioParent != null && activePortfolioParent.sourceOrgId !== sourceOrgId) {
          await recordAuditEvent(
            { dataSource, request: req, principal: p },
            {
              action: 'ACCESS_DENIED',
              resourceType: 'org_relationship',
              resourceId: 0,
              details: {
                reason: 'practice_single_portfolio_parent',
                sourceOrgId,
                targetOrgId,
                sourceOrgSlug: src.slug,
                targetOrgSlug: tgt.slug,
                context: parsed.value.context,
                existingSourceOrgId: activePortfolioParent.sourceOrgId,
              },
            },
          )
          problems.practiceAlreadyHasPortfolioParent(res)
          return
        }
      }
      if (parsed.value.context === HOLDING_CONTEXT_CODE) {
        const hasCycle = await holdingCycleWouldExist(dataSource, sourceOrgId, targetOrgId)
        if (hasCycle) {
          await recordAuditEvent(
            { dataSource, request: req, principal: p },
            {
              action: 'ACCESS_DENIED',
              resourceType: 'org_relationship',
              resourceId: 0,
              details: {
                reason: 'holding_cycle',
                sourceOrgId,
                targetOrgId,
                sourceOrgSlug: src.slug,
                targetOrgSlug: tgt.slug,
                context: parsed.value.context,
              },
            },
          )
          problems.holdingCycle(res)
          return
        }
      }
      const duplicate = await relRepo.findOne({
        where: {
          sourceOrgId,
          targetOrgId,
          context: parsed.value.context,
          deactivatedAt: IsNull(),
        },
      })
      if (duplicate != null) {
        problems.relationshipExists(res)
        return
      }
      if (
        parsed.value.context === SUPPORT_SERVICE_CONTEXT_CODE &&
        src.type === SUPPORT_SERVICE_ORG_TYPE_CODE &&
        (await orgHasEnabledClinicalFeatures(dataSource, src.id, src.type))
      ) {
        const existing = await loadActiveOutgoingSupportServiceEdges(dataSource, src.id)
        const proposed = [...existing, { isHipaaBa: parsed.value.isHipaaBa ?? false }]
        if (
          !supportServiceClinicalRequiresAllOutgoingBa({
            orgType: src.type,
            clinicalEnabled: true,
            activeOutgoingSupportServiceEdges: proposed,
          })
        ) {
          await recordAuditEvent(
            { dataSource, request: req, principal: p },
            {
              action: 'ACCESS_DENIED',
              resourceType: 'org_relationship',
              resourceId: 0,
              details: {
                reason: 'support_service_clinical_requires_ba',
                sourceOrgId,
                targetOrgId,
                sourceOrgSlug: src.slug,
                targetOrgSlug: tgt.slug,
                context: parsed.value.context,
              },
            },
          )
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
      const rel = relRepo.create({
        sourceOrgId,
        targetOrgId,
        context: parsed.value.context,
        isHipaaBa: parsed.value.isHipaaBa ?? false,
        deactivatedAt: null,
        metadata: parsed.value.metadata ?? null,
      })
      try {
        await dataSource.transaction(async (manager) => {
          const locked = await lockOrgRows(manager, [sourceOrgId, targetOrgId])
          const lockedSrc = locked.find((o) => o.id === sourceOrgId)
          const lockedTgt = locked.find((o) => o.id === targetOrgId)
          if (
            lockedSrc == null ||
            lockedTgt == null ||
            lockedSrc.deactivatedAt != null ||
            lockedTgt.deactivatedAt != null
          ) {
            throw new OrgEndpointUnavailableError()
          }
          await manager.getRepository(OrgRelationship).save(rel)
        })
      } catch (e) {
        if (e instanceof OrgEndpointUnavailableError) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid reference',
            'sourceOrgSlug and targetOrgSlug must refer to existing organizations.',
          )
          return
        }
        if (isMysqlDuplicateKeyError(e)) {
          const idx = mysqlDuplicateOrgRelIndex(e)
          if (idx === 'owner_active_target') {
            problems.practiceAlreadyHasPortfolioParent(res)
          } else {
            problems.relationshipExists(res)
          }
          return
        }
        throw e
      }
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RELATIONSHIP_CREATED',
            resourceType: 'org_relationship',
            resourceId: rel.id,
            details: {
              slug: rel.slug,
              sourceOrgId: rel.sourceOrgId,
              targetOrgId: rel.targetOrgId,
              sourceOrgSlug: src.slug,
              targetOrgSlug: tgt.slug,
              context: rel.context,
              isHipaaBa: rel.isHipaaBa,
            },
          },
          p,
        )
      }
      const slugMap = new Map<number, string>([
        [src.id, src.slug],
        [tgt.id, tgt.slug],
      ])
      res.status(201).json(relToResponse(rel, slugMap))
    },

    listByOrgSlug: async (req: Request, res: Response) => {
      const orgSlug = req.params.slug as string
      const o = await dataSource.getRepository(Org).findOne({ where: { slug: orgSlug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const qb = dataSource
        .getRepository(OrgRelationship)
        .createQueryBuilder('r')
        .where('(r.sourceOrgId = :oid OR r.targetOrgId = :oid)', { oid: o.id })
        .orderBy('r.id', 'ASC')
      if (!includeDeactivated) {
        qb.andWhere('r.deactivatedAt IS NULL')
      }
      const rows = await qb.getMany()
      const slugMap = await loadOrgSlugMap(dataSource, rows)
      res.json(rows.map((r) => relToResponse(r, slugMap)))
    },

    getBySlug: async (req: Request, res: Response) => {
      const slugParsed = requireSlugParam(req, res, 'Relationship', 'format-only')
      if (slugParsed == null) {
        return
      }
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const r = await dataSource
        .getRepository(OrgRelationship)
        .findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (r.deactivatedAt != null && !includeDeactivated) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      const slugMap = await loadOrgSlugMap(dataSource, [r])
      res.json(relToResponse(r, slugMap))
    },

    patchBySlug: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Relationship', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchOrgRelationshipRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const repo = dataSource.getRepository(OrgRelationship)
      const r = await repo.findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (r.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (parsed.value.isHipaaBa === true && isStakeholderContextCode(r.context)) {
        await recordAuditEvent(
          { dataSource, request: req, principal: p },
          {
            action: 'ACCESS_DENIED',
            resourceType: 'org_relationship',
            resourceId: r.id,
            details: {
              reason: 'stakeholder_forbids_hipaa_ba',
              slug: r.slug,
              context: r.context,
            },
          },
        )
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'Stakeholder relationships cannot be marked as HIPAA business associate edges.',
        )
        return
      }
      if (parsed.value.isHipaaBa != null && r.context === SUPPORT_SERVICE_CONTEXT_CODE) {
        const src = await dataSource.getRepository(Org).findOne({ where: { id: r.sourceOrgId } })
        if (
          src != null &&
          src.type === SUPPORT_SERVICE_ORG_TYPE_CODE &&
          (await orgHasEnabledClinicalFeatures(dataSource, src.id, src.type))
        ) {
          const existing = await loadActiveOutgoingSupportServiceEdges(dataSource, src.id)
          const proposed = [
            ...existing.filter((e) => e.id !== r.id),
            { isHipaaBa: parsed.value.isHipaaBa },
          ]
          if (
            !supportServiceClinicalRequiresAllOutgoingBa({
              orgType: src.type,
              clinicalEnabled: true,
              activeOutgoingSupportServiceEdges: proposed,
            })
          ) {
            await recordAuditEvent(
              { dataSource, request: req, principal: p },
              {
                action: 'ACCESS_DENIED',
                resourceType: 'org_relationship',
                resourceId: r.id,
                details: {
                  reason: 'support_service_clinical_requires_ba',
                  slug: r.slug,
                  context: r.context,
                },
              },
            )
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
      }
      const before = {
        isHipaaBa: r.isHipaaBa,
        metadata: r.metadata,
      }
      if (parsed.value.isHipaaBa != null) {
        r.isHipaaBa = parsed.value.isHipaaBa
      }
      if (parsed.value.metadata !== undefined) {
        r.metadata = parsed.value.metadata
      }
      await repo.save(r)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'RELATIONSHIP_UPDATED',
            resourceType: 'org_relationship',
            resourceId: r.id,
            details: {
              slug: r.slug,
              patch: parsed.value,
              before,
              after: {
                isHipaaBa: r.isHipaaBa,
                metadata: r.metadata,
              },
            },
          },
          p,
        )
      }
      const slugMap = await loadOrgSlugMap(dataSource, [r])
      res.json(relToResponse(r, slugMap))
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Relationship', 'format-only')
      if (slugParsed == null) {
        return
      }
      const repo = dataSource.getRepository(OrgRelationship)
      const r = await repo.findOne({ where: { slug: slugParsed } })
      if (r == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (r.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Relationship not found')
        return
      }
      if (r.context === SUPPORT_SERVICE_CONTEXT_CODE) {
        const src = await dataSource.getRepository(Org).findOne({ where: { id: r.sourceOrgId } })
        if (src != null) {
          const ba = await checkSupportServiceClinicalBa(dataSource, src.id, src.type, {
            removingEdgeId: r.id,
          })
          if (!ba.ok) {
            await recordAuditEvent(
              { dataSource, request: req, principal: p },
              {
                action: 'ACCESS_DENIED',
                resourceType: 'org_relationship',
                resourceId: r.id,
                details: {
                  reason: 'support_service_clinical_requires_ba',
                  slug: r.slug,
                  context: r.context,
                },
              },
            )
            sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', ba.message)
            return
          }
        }
      }
      const relId = r.id
      const slugMap = await loadOrgSlugMap(dataSource, [r])
      const snap = { ...relToResponse(r, slugMap) }
      const sourceOrgId = r.sourceOrgId
      const pruned = await dataSource.transaction(async (manager) => {
        const txRepo = manager.getRepository(OrgRelationship)
        const row = await txRepo.findOne({ where: { id: relId } })
        if (row == null) {
          return {
            removedUnits: 0,
            removedLocations: 0,
            prunedAssignmentPractices: 0,
            autoRevokedAssignments: 0,
            assignmentAudits: [] as PrunedFeatureAssignmentAudit[],
          }
        }
        row.deactivatedAt = new Date()
        await txRepo.save(row)
        const groupPruned = await pruneGroupMembershipsReachedThrough(manager, sourceOrgId, {
          includeSelf: true,
        })
        const assignmentPruned = await pruneFeatureAssignmentsReachedThrough(manager, sourceOrgId, {
          includeSelf: true,
          trigger: 'relationship_removed',
        })
        return {
          ...groupPruned,
          prunedAssignmentPractices: assignmentPruned.prunedPractices,
          autoRevokedAssignments: assignmentPruned.autoRevokedAssignments,
          assignmentAudits: assignmentPruned.audits,
        }
      })
      const audit = (req as Request & { audit?: AuditLogWriter }).audit
      if (audit) {
        const { assignmentAudits, ...pruneCounts } = pruned
        await audit.log(
          {
            action: 'RELATIONSHIP_DELETED',
            resourceType: 'org_relationship',
            resourceId: relId,
            details: { ...snap, ...pruneCounts },
          },
          p,
        )
        await emitPrunedFeatureAssignmentAudits(audit, p, assignmentAudits)
      }
      res.status(204).send()
    },
  }
}
