import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource, type FindOptionsWhere } from 'typeorm'
import type { OrgListResponse, OrgResponse, PatchOrgRequest } from '@quiver/types'
import {
  createOrgFromScenarioRequestSchema,
  createOrgRequestSchema,
  patchOrgRequestSchema,
} from '@quiver/types'
import {
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  rejectOrgEhrBinding,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { OperatingUnit } from '../entities/OperatingUnit'
import { Org } from '../entities/Org'
import { OrgEhrConnection } from '../entities/OrgEhrConnection'
import { User } from '../entities/User'
import { UserOrgMembership } from '../entities/UserOrgMembership'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { problems } from '../middleware/problemFactories'
import { parseBody } from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'
import { OrgFromScenarioError, createOrgFromScenario } from '../services/orgs/createOrgFromScenario'
import { runOrgDeactivation } from '../services/orgRelationships/deactivateIncidentEdges'
import {
  SUPPORT_SERVICE_ORG_TYPE_CODE,
  checkSupportServiceClinicalBa,
} from '../services/featureAccess/supportServiceClinicalBa'
import { replaceOrgFeatureGrants } from '../services/featureAccess/materializeOrgFeatureGrants'
import {
  classifyPracticeGroupRoleTransition,
  rekeyOrgOnPracticeGroupDisable,
  rekeyOrgOnPracticeGroupEnable,
  type PracticeGroupDisableRekeyResult,
  type PracticeGroupEnableRekeyResult,
} from '../services/featureAccess/rekeyPracticeGroupGrants'
import {
  emitPrunedFeatureAssignmentAudits,
  reconcilePersonAssignmentsForOrgChange,
  type PrunedFeatureAssignmentAudit,
} from '../services/featureAccess/pruneFeatureAssignments'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import {
  EHR_PRACTICE_CLAIM_DETAIL,
  EHR_PRACTICE_CLAIM_TITLE,
  findConflictingEhrPracticeClaim,
  isEhrPracticeClaimDuplicateKey,
} from '../services/orgs/ehrPracticeClaim'

const AUD_PRACTICE_TYPE_CODE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ENT_PRACTICE_TYPE_CODE = ORG_TYPE_BY_KEY.get('ent_practice')!.code

function isHipaaCePracticeType(typeCode: number): boolean {
  return typeCode === AUD_PRACTICE_TYPE_CODE || typeCode === ENT_PRACTICE_TYPE_CODE
}

function validateEhrBinding(
  ehrSystem: number | null,
  ehrPracticeId: string | null,
): { ok: true } | { ok: false; message: string } {
  const message = rejectOrgEhrBinding(ehrSystem, ehrPracticeId)
  if (message != null) return { ok: false, message }
  return { ok: true }
}

function orgToResponse(o: Org): OrgResponse {
  return {
    id: o.id,
    slug: o.slug,
    name: o.name,
    type: o.type,
    isHipaaCe: o.isHipaaCe,
    ehrSystem: o.ehrSystem,
    ehrPracticeId: o.ehrPracticeId,
    isPracticeGroup: o.isPracticeGroup,
    deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }
}

async function loadActiveUserCountsByOrgId(
  dataSource: DataSource,
  orgIds: number[],
): Promise<Map<number, number>> {
  if (orgIds.length === 0) {
    return new Map()
  }
  const rows = await dataSource
    .getRepository(UserOrgMembership)
    .createQueryBuilder('m')
    .innerJoin(User, 'u', 'u.id = m.userId AND u.deactivatedAt IS NULL')
    .select('m.orgId', 'orgId')
    .addSelect('COUNT(DISTINCT m.userId)', 'userCount')
    .where('m.deactivatedAt IS NULL')
    .andWhere('m.orgId IN (:...orgIds)', { orgIds })
    .groupBy('m.orgId')
    .getRawMany<{ orgId: number; userCount: string }>()

  const counts = new Map<number, number>()
  for (const row of rows) {
    counts.set(row.orgId, Number(row.userCount))
  }
  return counts
}

async function loadActiveLocationCountsByOrgId(
  dataSource: DataSource,
  orgIds: number[],
): Promise<Map<number, number>> {
  if (orgIds.length === 0) {
    return new Map()
  }
  const rows = await dataSource
    .getRepository(Location)
    .createQueryBuilder('l')
    .select('l.orgId', 'orgId')
    .addSelect('COUNT(l.id)', 'locationCount')
    .where('l.deactivatedAt IS NULL')
    .andWhere('l.orgId IN (:...orgIds)', { orgIds })
    .groupBy('l.orgId')
    .getRawMany<{ orgId: number; locationCount: string }>()

  const counts = new Map<number, number>()
  for (const row of rows) {
    counts.set(row.orgId, Number(row.locationCount))
  }
  return counts
}

/**
 * @returns `undefined` = param absent; `null` = invalid; `number` = valid code
 */
function parseTypeFilter(v: unknown): { ok: true; value: number | null } | { ok: false } {
  if (v == null || v === '') {
    return { ok: true, value: null }
  }
  const n = Number(v)
  if (!Number.isInteger(n)) {
    return { ok: false }
  }
  return { ok: true, value: n }
}

export function createOrgController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  createFromScenario: RequestHandler
  update: RequestHandler
  deactivate: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const typeParsed = parseTypeFilter(req.query.type)
      if (!typeParsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', 'type must be an integer')
        return
      }
      const typeFilter = typeParsed.value
      if (typeFilter != null && !ORG_TYPE_BY_CODE.has(typeFilter)) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid query',
          'type is not a valid organization type',
        )
        return
      }
      const where: FindOptionsWhere<Org> = {}
      if (typeFilter != null) {
        where.type = typeFilter
      }
      if (!includeDeactivated) {
        where.deactivatedAt = IsNull()
      }
      const rows = await dataSource.getRepository(Org).find({
        where,
        order: { name: 'ASC' },
      })
      const orgIds = rows.map((o) => o.id)
      const [userCounts, locationCounts] = await Promise.all([
        loadActiveUserCountsByOrgId(dataSource, orgIds),
        loadActiveLocationCountsByOrgId(dataSource, orgIds),
      ])
      const body: OrgListResponse[] = rows.map((o) => ({
        ...orgToResponse(o),
        userCount: userCounts.get(o.id) ?? 0,
        locationCount: locationCounts.get(o.id) ?? 0,
      }))
      res.json(body)
    },

    get: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const includeDeactivated = parseBoolQuery(req.query.includeDeactivated)
      const o = await dataSource.getRepository(Org).findOne({ where: { slug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      if (!includeDeactivated && o.deactivatedAt != null) {
        problems.orgNotFound(res)
        return
      }
      res.json(orgToResponse(o))
    },

    /** Operator-only. Materializes a full per-org grant checklist from the type template. */
    create: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, createOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = req.principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      if (parsed.value.slug != null) {
        const taken = await repo.findOne({ where: { slug: parsed.value.slug } })
        if (taken != null) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
          )
          return
        }
      }
      const ehrSystem = parsed.value.ehrSystem ?? null
      const ehrPracticeIdRaw =
        parsed.value.ehrPracticeId != null && parsed.value.ehrPracticeId.trim() !== ''
          ? parsed.value.ehrPracticeId.trim()
          : null
      const ehrPracticeId = ehrSystem == null ? null : ehrPracticeIdRaw
      const ehrCheck = validateEhrBinding(ehrSystem, ehrPracticeId)
      if (!ehrCheck.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', ehrCheck.message)
        return
      }
      const claimTaken = await findConflictingEhrPracticeClaim(repo, ehrSystem, ehrPracticeId)
      if (claimTaken != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          EHR_PRACTICE_CLAIM_TITLE,
          EHR_PRACTICE_CLAIM_DETAIL,
        )
        return
      }
      const networkTypeCode = ORG_TYPE_BY_KEY.get('network')!.code
      const isPracticeGroup =
        parsed.value.type === networkTypeCode ? (parsed.value.isPracticeGroup ?? false) : false
      const isCe =
        isHipaaCePracticeType(parsed.value.type) ||
        isPracticeGroup ||
        (parsed.value.isHipaaCe ?? false)
      const o = repo.create({
        name: parsed.value.name,
        type: parsed.value.type,
        isHipaaCe: isCe,
        isPracticeGroup,
        deactivatedAt: null,
        ehrSystem,
        ehrPracticeId,
        ...(parsed.value.slug != null ? { slug: parsed.value.slug } : {}),
      })
      try {
        await repo.save(o)
      } catch (e) {
        if (isEhrPracticeClaimDuplicateKey(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            EHR_PRACTICE_CLAIM_TITLE,
            EHR_PRACTICE_CLAIM_DETAIL,
          )
          return
        }
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
          )
          return
        }
        throw e
      }
      await replaceOrgFeatureGrants(dataSource.manager, o.id, o.type, o.isPracticeGroup, null)
      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'ORG_CREATED',
            resourceType: 'org',
            resourceId: o.id,
            details: {
              slug: o.slug,
              name: o.name,
              type: o.type,
              isHipaaCe: o.isHipaaCe,
              ehrSystem: o.ehrSystem,
              ehrPracticeId: o.ehrPracticeId,
            },
          },
          p,
        )
      }
      res.status(201).json(orgToResponse(o))
    },

    createFromScenario: async (req: Request, res: Response) => {
      const parsed = parseBody(req.body, createOrgFromScenarioRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = req.principal
      if (p == null) {
        return
      }
      try {
        const { result, audits } = await createOrgFromScenario(dataSource, parsed.value)
        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
        ).audit
        if (audit) {
          for (const event of audits) {
            await audit.log(event, p)
          }
        }
        res.status(201).json(result)
      } catch (e) {
        if (e instanceof OrgFromScenarioError) {
          const type = e.status === 409 ? PROBLEM_TYPES.conflict : PROBLEM_TYPES.badRequest
          sendProblem(res, e.status, type, e.title, e.detail)
          return
        }
        throw e
      }
    },

    update: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const parsed = parseBody(req.body, patchOrgRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const p = req.principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      const o = await repo.findOne({ where: { slug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      if (
        o.type === PLATFORM_ORG_TYPE_CODE &&
        parsed.value.type != null &&
        parsed.value.type !== o.type
      ) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Cannot change organization type',
          'The platform organization type cannot be changed.',
        )
        return
      }
      if (o.type !== PLATFORM_ORG_TYPE_CODE && parsed.value.type === PLATFORM_ORG_TYPE_CODE) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Cannot change organization type',
          'Organizations cannot be changed to the platform type.',
        )
        return
      }
      const beforeSnap = {
        name: o.name,
        slug: o.slug,
        type: o.type,
        isHipaaCe: o.isHipaaCe,
        isPracticeGroup: o.isPracticeGroup,
        deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
        ehrSystem: o.ehrSystem,
        ehrPracticeId: o.ehrPracticeId,
      }
      if (parsed.value.name != null) {
        o.name = parsed.value.name
      }
      const previousType = o.type
      const previousIsPracticeGroup = o.isPracticeGroup
      if (parsed.value.type != null) {
        o.type = parsed.value.type
      }
      const effectiveType = parsed.value.type ?? o.type
      if (parsed.value.deactivatedAt === null) {
        o.deactivatedAt = null
      }
      const networkTypeCode = ORG_TYPE_BY_KEY.get('network')!.code
      const nextIsPracticeGroup =
        parsed.value.isPracticeGroup != null
          ? effectiveType === networkTypeCode
            ? parsed.value.isPracticeGroup
            : false
          : effectiveType !== networkTypeCode
            ? false
            : o.isPracticeGroup
      if (o.isPracticeGroup && !nextIsPracticeGroup) {
        const groupUnit = await dataSource.getRepository(OperatingUnit).findOne({
          where: { orgId: o.id, deactivatedAt: IsNull() },
          select: ['id'],
        })
        if (groupUnit != null) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Clear practice-group operating units before turning off the practice group flag.',
          )
          return
        }
      }
      const enablingPracticeGroup = !previousIsPracticeGroup && nextIsPracticeGroup
      const roleTransition = classifyPracticeGroupRoleTransition(
        previousType,
        previousIsPracticeGroup,
        effectiveType,
        nextIsPracticeGroup,
      )
      if (parsed.value.isPracticeGroup != null) {
        o.isPracticeGroup = nextIsPracticeGroup
      } else if (effectiveType !== networkTypeCode) {
        o.isPracticeGroup = false
      }
      if (isHipaaCePracticeType(effectiveType) || o.isPracticeGroup) {
        o.isHipaaCe = true
      } else if (parsed.value.isHipaaCe != null) {
        o.isHipaaCe = parsed.value.isHipaaCe
      }
      if (parsed.value.slug != null) {
        if (parsed.value.slug !== o.slug) {
          const taken = await repo.findOne({ where: { slug: parsed.value.slug } })
          if (taken != null) {
            sendProblem(
              res,
              409,
              PROBLEM_TYPES.conflict,
              'Duplicate slug',
              'An organization with this slug already exists.',
            )
            return
          }
        }
        o.slug = parsed.value.slug
      }

      let nextEhrSystem = o.ehrSystem
      let nextEhrPracticeId = o.ehrPracticeId
      if (parsed.value.ehrSystem !== undefined) {
        nextEhrSystem = parsed.value.ehrSystem
      }
      if (parsed.value.ehrPracticeId !== undefined) {
        nextEhrPracticeId =
          parsed.value.ehrPracticeId != null && parsed.value.ehrPracticeId.trim() !== ''
            ? parsed.value.ehrPracticeId.trim()
            : null
      }
      if (nextEhrSystem == null) {
        nextEhrPracticeId = null
      }
      const ehrCheck = validateEhrBinding(nextEhrSystem, nextEhrPracticeId)
      if (!ehrCheck.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', ehrCheck.message)
        return
      }
      const claimTaken = await findConflictingEhrPracticeClaim(
        repo,
        nextEhrSystem,
        nextEhrPracticeId,
        o.id,
      )
      if (claimTaken != null) {
        sendProblem(
          res,
          409,
          PROBLEM_TYPES.conflict,
          EHR_PRACTICE_CLAIM_TITLE,
          EHR_PRACTICE_CLAIM_DETAIL,
        )
        return
      }
      const ehrBindingChanged =
        o.ehrSystem !== nextEhrSystem || o.ehrPracticeId !== nextEhrPracticeId
      o.ehrSystem = nextEhrSystem
      o.ehrPracticeId = nextEhrPracticeId

      // Only on the transition into Support Service. An org already sitting in a
      // violating state must stay patchable so the clinical override can be cleared.
      if (
        effectiveType === SUPPORT_SERVICE_ORG_TYPE_CODE &&
        previousType !== SUPPORT_SERVICE_ORG_TYPE_CODE
      ) {
        const ba = await checkSupportServiceClinicalBa(dataSource, o.id, effectiveType)
        if (!ba.ok) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', ba.message)
          return
        }
      }

      const txState: {
        membershipsUpgraded: number
        enableRekey: PracticeGroupEnableRekeyResult | null
        disableRekey: PracticeGroupDisableRekeyResult | null
        assignmentAudits: PrunedFeatureAssignmentAudit[]
      } = {
        membershipsUpgraded: 0,
        enableRekey: null,
        disableRekey: null,
        assignmentAudits: [],
      }
      const hatChanged =
        previousType !== effectiveType || previousIsPracticeGroup !== nextIsPracticeGroup
      try {
        await dataSource.transaction(async (manager) => {
          await manager.getRepository(Org).save(o)
          if (ehrBindingChanged) {
            await manager
              .getRepository(OrgEhrConnection)
              .update(
                { orgId: o.id },
                { lastTestAt: null, lastTestStatus: null, lastTestError: null },
              )
          }
          if (enablingPracticeGroup) {
            const result = await manager
              .getRepository(UserOrgMembership)
              .createQueryBuilder()
              .update(UserOrgMembership)
              .set({ nonclinicalScope: 1 })
              .where('org_id = :orgId', { orgId: o.id })
              .andWhere('deactivated_at IS NULL')
              .andWhere('nonclinical_scope = 0')
              .execute()
            txState.membershipsUpgraded = result.affected ?? 0
          }
          if (roleTransition === 'enter') {
            txState.enableRekey = await rekeyOrgOnPracticeGroupEnable(manager, o.id)
          } else if (roleTransition === 'leave') {
            txState.disableRekey = await rekeyOrgOnPracticeGroupDisable(manager, o.id)
          }
          if (hatChanged) {
            const revoked = await reconcilePersonAssignmentsForOrgChange(
              manager,
              o.id,
              { type: previousType, isPracticeGroup: previousIsPracticeGroup },
              { type: effectiveType, isPracticeGroup: nextIsPracticeGroup },
              nextIsPracticeGroup && !previousIsPracticeGroup
                ? 'entered_practice_group'
                : 'org_type_changed',
            )
            txState.assignmentAudits = revoked.audits
          }
        })
      } catch (e) {
        if (isEhrPracticeClaimDuplicateKey(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            EHR_PRACTICE_CLAIM_TITLE,
            EHR_PRACTICE_CLAIM_DETAIL,
          )
          return
        }
        if (isMysqlDuplicateKeyError(e)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'An organization with this slug already exists.',
          )
          return
        }
        throw e
      }
      const { membershipsUpgraded, enableRekey, disableRekey, assignmentAudits } = txState
      const audit = (req as Request & { audit?: AuditLogWriter }).audit
      if (audit) {
        const patchForAudit: PatchOrgRequest = { ...parsed.value }
        if (isHipaaCePracticeType(o.type) || o.isPracticeGroup) {
          patchForAudit.isHipaaCe = o.isHipaaCe
        }
        const rekeyAuditDetails =
          enableRekey != null
            ? {
                grantCellsRekeyed: enableRekey.grantCellsRekeyed,
                providerFlagsSet: enableRekey.providerFlagsSet,
              }
            : disableRekey != null
              ? {
                  grantCellsRekeyed: disableRekey.grantCellsRekeyed,
                  providerFlagsCleared: disableRekey.providerFlagsCleared,
                }
              : {}
        const afterSnap = {
          name: o.name,
          slug: o.slug,
          type: o.type,
          isHipaaCe: o.isHipaaCe,
          isPracticeGroup: o.isPracticeGroup,
          deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
          ehrSystem: o.ehrSystem,
          ehrPracticeId: o.ehrPracticeId,
        }
        const beforeDiff: Record<string, unknown> = {}
        const afterDiff: Record<string, unknown> = {}
        for (const key of Object.keys(beforeSnap) as Array<keyof typeof beforeSnap>) {
          if (beforeSnap[key] !== afterSnap[key]) {
            beforeDiff[key] = beforeSnap[key]
            afterDiff[key] = afterSnap[key]
          }
        }
        await audit.log(
          {
            action: 'ORG_UPDATED',
            resourceType: 'org',
            resourceId: o.id,
            details: {
              slug: o.slug,
              patch: patchForAudit,
              before: beforeDiff,
              after: afterDiff,
              ...(enablingPracticeGroup ? { practiceGroupEnabled: true, membershipsUpgraded } : {}),
              ...rekeyAuditDetails,
            },
          },
          p,
        )
        await emitPrunedFeatureAssignmentAudits(audit, p, assignmentAudits)
        if (enableRekey != null || disableRekey != null) {
          const mode = enableRekey != null ? 'practice-group-enable' : 'practice-group-disable'
          const featureChanges =
            enableRekey != null ? enableRekey.featureChanges : disableRekey!.featureChanges
          await audit.log(
            {
              action: 'FEATURE_OVERRIDE_UPDATED',
              resourceType: 'organization',
              resourceId: o.id,
              details: {
                mode,
                orgSlug: o.slug,
                featureChanges,
              },
            },
            p,
          )
        }
      }
      res.json(orgToResponse(o))
    },

    deactivate: async (req: Request, res: Response) => {
      const slug = req.params.slug as string
      const p = req.principal
      if (p == null) {
        return
      }
      const repo = dataSource.getRepository(Org)
      const o = await repo.findOne({ where: { slug } })
      if (o == null) {
        problems.orgNotFound(res)
        return
      }
      if (o.type === PLATFORM_ORG_TYPE_CODE) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Cannot deactivate platform organization',
          'The platform organization cannot be deactivated.',
        )
        return
      }
      const pruned = await dataSource.transaction(async (manager) => runOrgDeactivation(manager, o))
      const audit = (req as Request & { audit?: AuditLogWriter }).audit
      if (audit) {
        const { assignmentAudits, ...pruneCounts } = pruned
        await audit.log(
          {
            action: 'ORG_DEACTIVATED',
            resourceType: 'org',
            resourceId: o.id,
            details: { slug: o.slug, ...pruneCounts },
          },
          p,
        )
        await emitPrunedFeatureAssignmentAudits(audit, p, assignmentAudits)
      }
      res.status(204).send()
    },
  }
}
