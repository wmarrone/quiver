import type { Request, RequestHandler, Response } from 'express'
import { In, type DataSource, type EntityManager } from 'typeorm'
import type { OpsScopeKey } from '@quiver/types'
import {
  BILLING_FREQUENCY_BY_KEY,
  CONTRACT_STATUS_BY_KEY,
  CONTRACT_TYPE_BY_CODE,
  CONTRACT_TYPE_BY_KEY,
  INSURANCE_TYPE_BY_CODE,
  INSURANCE_TYPE_BY_KEY,
  OPS_SCOPE_BY_KEY,
  catalogAuditValue,
  readCatalogCode,
  createVendorContractRequestSchema,
  patchVendorContractRequestSchema,
} from '@quiver/types'
import { Location } from '../entities/Location'
import { VendorContract } from '../entities/VendorContract'
import { VendorContractLocation } from '../entities/VendorContractLocation'
import { VendorContractPractice } from '../entities/VendorContractPractice'
import { PROBLEM_TYPES, sendProblem, sendProblemResult } from '../middleware/problemJson'
import {
  applyMasterAssignment,
  resolveOwnerMasterAssignment,
  type AssignmentAudit,
} from '../services/masterData/ownerMasterAssignment'
import {
  loadOrgOwnerLabels,
  resolveAppliesToPracticeIds,
  resolveLocationIdForOwner,
  resolveLocationIdsForOwner,
  resolveOpsWriteTarget,
} from '../services/operational/opsScopeWriteTarget'
import { resolveReadableOpsScopeOrgIds } from '../services/operational/readableOpsScope'
import {
  applyVendorContractRentSteps,
  isActiveRentStepDateCollision,
  RentStepRefusal,
  type RentStepWriteResult,
} from '../services/operational/vendorContractRentSteps'
import {
  assertNonclinicalAccess,
  rowVisibleByLocationAndCoverage,
  sendOutOfUnitScopeNotFound,
} from '../services/authz/resolveNonclinicalScope'
import { loadAppliesToLocationIds } from '../services/authz/nonclinicalHostScope'
import {
  billingFrequencyKey,
  contractTypeKey,
  getVendorContract,
  listVendorContracts,
  loadAppliesToPracticeSlugsByContractIds,
  loadAppliesToSlugsByContractIds,
  loadSlugMap,
  loadVendorContractDocumentRollups,
  scopeKey,
  vendorContractDocumentRollup,
  vendorContractToResponse,
} from '../services/iwmsReads/vendorContracts'
import { loadContactLabels, loadVendorLabels } from '../services/iwmsReads/masterDataLabels'
import { storedBoolean } from '../services/iwmsReads/storedBoolean'
import {
  parseBody,
  vendorContractCreateBodyLegacyKeys,
  vendorContractPatchBodyLegacyKeys,
} from '../util/zodBody'
import { isMysqlDuplicateKeyError } from '../util/mysqlErrors'
import { requireSlugParam } from '../util/resourceSlug'
import { parseBoolQuery } from '../util/requestQuery'
import type { Principal } from '../types/principal'
import { sendIwmsRead } from './sendIwmsRead'

async function replaceAppliesTo(
  em: EntityManager,
  vendorContractId: number,
  locationIds: number[],
): Promise<void> {
  await em.getRepository(VendorContractLocation).delete({ vendorContractId })
  if (locationIds.length === 0) return
  const repo = em.getRepository(VendorContractLocation)
  await repo.save(locationIds.map((locationId) => repo.create({ vendorContractId, locationId })))
}

async function replaceAppliesToPractices(
  em: EntityManager,
  vendorContractId: number,
  practiceOrgIds: number[],
): Promise<void> {
  await em.getRepository(VendorContractPractice).delete({ vendorContractId })
  if (practiceOrgIds.length === 0) return
  const repo = em.getRepository(VendorContractPractice)
  await repo.save(
    practiceOrgIds.map((practiceOrgId) => repo.create({ vendorContractId, practiceOrgId })),
  )
}

function validateScopeFields(
  scope: OpsScopeKey,
  locationSlug: string | null | undefined,
  appliesTo: string[] | undefined,
  appliesToPractices: string[] | undefined,
  res: Response,
): boolean {
  if (scope === 'location') {
    if (locationSlug == null || locationSlug === '') {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'locationSlug is required when scope is location',
      )
      return false
    }
    if (appliesTo != null && appliesTo.length > 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'appliesToLocationSlugs is only allowed when scope is practice',
      )
      return false
    }
    if (appliesToPractices != null && appliesToPractices.length > 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'appliesToPracticeSlugs is only allowed when scope is network',
      )
      return false
    }
  }
  if (scope === 'practice') {
    if (locationSlug != null) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'locationSlug is only allowed when scope is location',
      )
      return false
    }
    if (appliesToPractices != null && appliesToPractices.length > 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'appliesToPracticeSlugs is only allowed when scope is network',
      )
      return false
    }
  }
  if (scope === 'network') {
    if (locationSlug != null && locationSlug !== '') {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'locationSlug is only allowed when scope is location',
      )
      return false
    }
    if (appliesTo != null && appliesTo.length > 0) {
      sendProblem(
        res,
        400,
        PROBLEM_TYPES.badRequest,
        'Invalid request',
        'appliesToLocationSlugs is only allowed when scope is practice',
      )
      return false
    }
  }
  return true
}

export function createVendorContractController(dataSource: DataSource): {
  list: RequestHandler
  get: RequestHandler
  create: RequestHandler
  update: RequestHandler
  remove: RequestHandler
} {
  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await listVendorContracts(dataSource, p, {
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      const result = await getVendorContract(dataSource, p, {
        slug: req.params['slug'],
        includeDeactivated: parseBoolQuery(req.query.includeDeactivated),
      })
      await sendIwmsRead(req, res, p, result)
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = parseBody(req.body, createVendorContractRequestSchema, {
        baseLegacyKeys: vendorContractCreateBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      if (
        !validateScopeFields(
          v.scope,
          v.locationSlug,
          v.appliesToLocationSlugs,
          v.appliesToPracticeSlugs,
          res,
        )
      ) {
        return
      }

      const scopeDef = OPS_SCOPE_BY_KEY.get(v.scope)
      const typeDef = CONTRACT_TYPE_BY_KEY.get(v.contractType)
      if (scopeDef == null || typeDef == null) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope or contract type')
        return
      }

      const target =
        v.scope === 'network'
          ? await resolveOpsWriteTarget(dataSource, p, {
              networkWide: true,
              featureKeys: ['operational.facilities.manage'],
              res,
            })
          : await resolveOpsWriteTarget(dataSource, p, {
              ownerPracticeSlug: v.ownerPracticeSlug,
              featureKeys: ['operational.facilities.manage'],
              res,
            })
      if (target == null) return
      if (v.scope !== 'network' && !target.isPractice) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'location and practice scope require a practice owner (set ownerPracticeSlug when operating as a Network)',
        )
        return
      }

      const onCreate = { ownerOrgId: target.ownerOrgId, ownerChanged: false, storedId: null }
      const vendorResolved = await resolveOwnerMasterAssignment(dataSource, 'vendor', {
        ...onCreate,
        submitted: v.vendorSlug,
      })
      if (vendorResolved.kind === 'problem') return sendProblemResult(res, vendorResolved)
      if (vendorResolved.kind !== 'set') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'vendorSlug is required')
        return
      }
      const contactResolved = await resolveOwnerMasterAssignment(dataSource, 'contact', {
        ...onCreate,
        submitted: v.contactSlug ?? null,
      })
      if (contactResolved.kind === 'problem') return sendProblemResult(res, contactResolved)

      let locationId: number | null = null
      let appliesIds: number[] = []
      let practiceAppliesIds: number[] = []

      if (v.scope === 'network') {
        const resolvedPractices = await resolveAppliesToPracticeIds(
          dataSource,
          target.scope,
          v.appliesToPracticeSlugs ?? [],
          res,
        )
        if (resolvedPractices == null) return
        practiceAppliesIds = resolvedPractices
      } else {
        const locationResolved = await resolveLocationIdForOwner(
          dataSource,
          target.ownerOrgId,
          v.scope === 'location' ? v.locationSlug : null,
          res,
        )
        if (!locationResolved.ok) return
        locationId = v.scope === 'location' ? (locationResolved.locationId ?? null) : null

        if (v.scope === 'practice') {
          const resolved = await resolveLocationIdsForOwner(
            dataSource,
            target.ownerOrgId,
            v.appliesToLocationSlugs ?? [],
            res,
          )
          if (resolved == null) return
          appliesIds = resolved
        }
      }

      const insuranceCode =
        v.contractType === 'insurance' && v.insuranceType != null
          ? (INSURANCE_TYPE_BY_KEY.get(v.insuranceType)?.code ?? null)
          : null
      if (v.contractType === 'insurance' && insuranceCode == null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is required when contractType is insurance',
        )
        return
      }
      const billingCode =
        v.billingFrequency != null
          ? (BILLING_FREQUENCY_BY_KEY.get(v.billingFrequency)?.code ?? null)
          : null
      const statusCode =
        v.status != null ? (CONTRACT_STATUS_BY_KEY.get(v.status)?.code ?? null) : null

      let saved: VendorContract
      let stepWrite: RentStepWriteResult = {
        steps: [],
        changed: false,
        stepSlugs: { added: [], updated: [], deactivated: [] },
      }
      try {
        const outcome = await dataSource.transaction(async (em) => {
          const repo = em.getRepository(VendorContract)
          const row = repo.create({
            orgId: target.ownerOrgId,
            scope: scopeDef.code,
            locationId,
            vendorId: vendorResolved.id,
            contractType: typeDef.code,
            insuranceType: insuranceCode,
            description: v.description ?? null,
            amountCents: v.amountCents ?? null,
            billingFrequency: billingCode,
            startDate: v.startDate ?? null,
            endDate: v.endDate ?? null,
            renewalDate: v.renewalDate ?? null,
            autoRenew: v.autoRenew ?? false,
            cancellationNoticeDays: v.cancellationNoticeDays ?? null,
            accountNumber: v.accountNumber ?? null,
            contactId: contactResolved.kind === 'set' ? contactResolved.id : null,
            portalUrl: v.portalUrl ?? null,
            status: statusCode,
            notes: v.notes ?? null,
            deactivatedAt: null,
          })
          const created = await repo.save(row)
          const steps = await applyVendorContractRentSteps(em, {
            contractId: created.id,
            orgId: created.orgId,
            previousOrgId: created.orgId,
            nextType: v.contractType,
            storedType: null,
            nextFrequency: v.billingFrequency ?? null,
            storedFrequency: null,
            frequencyInBody: 'billingFrequency' in v,
            nextAmount: v.amountCents ?? null,
            amountInBody: 'amountCents' in v,
            steps: 'steps' in v ? v.steps : undefined,
            isCreate: true,
          })
          await replaceAppliesTo(em, created.id, appliesIds)
          await replaceAppliesToPractices(em, created.id, practiceAppliesIds)
          return { created, steps }
        })
        saved = outcome.created
        stepWrite = outcome.steps
      } catch (err) {
        if (err instanceof RentStepRefusal) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', err.detail)
          return
        }
        if (isActiveRentStepDateCollision(err)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Two active rent steps cannot share an effective date.',
          )
          return
        }
        if (isMysqlDuplicateKeyError(err)) {
          sendProblem(
            res,
            409,
            PROBLEM_TYPES.conflict,
            'Duplicate slug',
            'Could not allocate a unique slug; retry the request.',
          )
          return
        }
        throw err
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'VENDOR_CONTRACT_CREATED',
            resourceType: 'vendor_contract',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              scope: v.scope,
              contractType: v.contractType,
              vendorSlug: vendorResolved.toSlug,
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
              ...(stepWrite.stepSlugs.added.length > 0
                ? { stepSlugs: { added: stepWrite.stepSlugs.added } }
                : {}),
            },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [saved.id])
      const practiceAppliesMap = await loadAppliesToPracticeSlugsByContractIds(dataSource, [
        saved.id,
      ])
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        saved.locationId != null ? [saved.locationId] : [],
      )
      const documentRollups = await loadVendorContractDocumentRollups(dataSource, [saved.id])
      const vendorMap = await loadVendorLabels(dataSource, [saved.vendorId])
      const contactMap = await loadContactLabels(dataSource, [saved.contactId])
      res
        .status(201)
        .json(
          vendorContractToResponse(
            saved,
            vendorMap.get(saved.vendorId),
            saved.contactId != null ? contactMap.get(saved.contactId) : undefined,
            saved.locationId != null ? (locationMap.get(saved.locationId) ?? null) : null,
            appliesMap.get(saved.id) ?? [],
            target.ownerOrgSlug,
            target.ownerName,
            practiceAppliesMap.get(saved.id) ?? [],
            vendorContractDocumentRollup(documentRollups, saved.id),
            stepWrite.steps,
          ),
        )
    },

    update: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Vendor contract', 'format-only')
      if (slugParsed == null) {
        return
      }
      const parsed = parseBody(req.body, patchVendorContractRequestSchema, {
        baseLegacyKeys: vendorContractPatchBodyLegacyKeys,
      })
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const v = parsed.value
      const opsScopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(VendorContract)
      const existing =
        opsScopeOrgIds.length === 0
          ? null
          : await repo.findOne({
              where: { slug: slugParsed, orgId: In(opsScopeOrgIds) },
            })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
        return
      }
      {
        const appliesIds = await loadAppliesToLocationIds(dataSource, 'contract', [existing.id])
        if (
          !rowVisibleByLocationAndCoverage(
            p.nonclinicalScope,
            existing.locationId,
            appliesIds.get(existing.id) ?? [],
          )
        ) {
          sendOutOfUnitScopeNotFound(res, 'Vendor contract not found')
          return
        }
      }

      const existingOwnerLabels = await loadOrgOwnerLabels(dataSource, [existing.orgId])
      const existingOwnerSlug = existingOwnerLabels.get(existing.orgId)?.slug ?? null

      const nextScope = (v.scope ?? scopeKey(existing.scope)) as OpsScopeKey
      const nextContractType = v.contractType ?? contractTypeKey(existing.contractType)
      const nextLocationSlug =
        'locationSlug' in v
          ? v.locationSlug
          : existing.locationId != null
            ? (await loadSlugMap(dataSource, Location, [existing.locationId])).get(
                existing.locationId,
              )
            : null
      const nextApplies =
        'appliesToLocationSlugs' in v
          ? v.appliesToLocationSlugs
          : ((await loadAppliesToSlugsByContractIds(dataSource, [existing.id])).get(existing.id) ??
            [])
      const nextPracticeApplies =
        'appliesToPracticeSlugs' in v
          ? v.appliesToPracticeSlugs
          : ((await loadAppliesToPracticeSlugsByContractIds(dataSource, [existing.id])).get(
              existing.id,
            ) ?? [])

      if (
        !validateScopeFields(
          nextScope,
          nextLocationSlug ?? null,
          nextApplies,
          nextPracticeApplies,
          res,
        )
      ) {
        return
      }

      const target =
        nextScope === 'network'
          ? await resolveOpsWriteTarget(dataSource, p, {
              networkWide: true,
              featureKeys: ['operational.facilities.manage'],
              res,
            })
          : await resolveOpsWriteTarget(dataSource, p, {
              ownerPracticeSlug: 'ownerPracticeSlug' in v ? v.ownerPracticeSlug : existingOwnerSlug,
              featureKeys: ['operational.facilities.manage'],
              res,
            })
      if (target == null) return
      if (nextScope !== 'network' && !target.isPractice) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'location and practice scope require a practice owner (set ownerPracticeSlug when operating as a Network)',
        )
        return
      }

      if (nextContractType !== 'insurance' && v.insuranceType != null) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is only allowed when contractType is insurance',
        )
        return
      }

      const storedInsurance = readCatalogCode(existing.insuranceType, INSURANCE_TYPE_BY_CODE)
      const nextInsuranceForCheck =
        nextContractType === 'insurance'
          ? 'insuranceType' in v
            ? v.insuranceType
            : existing.insuranceType != null
              ? (storedInsurance.key ?? storedInsurance.unknownLabel)
              : null
          : null
      if (
        nextContractType === 'insurance' &&
        (nextInsuranceForCheck == null || nextInsuranceForCheck === '')
      ) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Invalid request',
          'insuranceType is required when contractType is insurance',
        )
        return
      }

      const changed: string[] = []
      const storedTypeKey = contractTypeKey(existing.contractType)
      const storedFrequencyKey = billingFrequencyKey(existing.billingFrequency)
      const previousOrgId = existing.orgId
      const assignmentAudit: AssignmentAudit = {}
      const flagChanges: { autoRenew?: { from: boolean; to: boolean } } = {}
      const typeChanges: {
        contractType?: { from: string | null; to: string }
        insuranceType?: { from: string | null; to: string | null }
      } = {}

      const onOwner = {
        ownerOrgId: target.ownerOrgId,
        ownerChanged: existing.orgId !== target.ownerOrgId,
      }
      const vendorResolved = await resolveOwnerMasterAssignment(dataSource, 'vendor', {
        ...onOwner,
        storedId: existing.vendorId,
        submitted: v.vendorSlug ?? undefined,
      })
      if (vendorResolved.kind === 'problem') return sendProblemResult(res, vendorResolved)
      const contactResolved = await resolveOwnerMasterAssignment(dataSource, 'contact', {
        ...onOwner,
        storedId: existing.contactId,
        submitted: v.contactSlug,
      })
      if (contactResolved.kind === 'problem') return sendProblemResult(res, contactResolved)

      if (existing.orgId !== target.ownerOrgId) {
        existing.orgId = target.ownerOrgId
        changed.push('ownerOrgSlug')
      }
      if ('ownerPracticeSlug' in v) {
        changed.push('ownerPracticeSlug')
      }

      if (v.scope != null) {
        const def = OPS_SCOPE_BY_KEY.get(v.scope)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
          return
        }
        if (def.code !== existing.scope) {
          existing.scope = def.code
          changed.push('scope')
        }
      }

      if (v.contractType != null) {
        const def = CONTRACT_TYPE_BY_KEY.get(v.contractType)
        if (def == null) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid contract type')
          return
        }
        if (def.code !== existing.contractType) {
          typeChanges.contractType = {
            from: catalogAuditValue(existing.contractType, CONTRACT_TYPE_BY_CODE),
            to: v.contractType,
          }
          existing.contractType = def.code
          changed.push('contractType')
        }
      }

      const onRecord = { changed, audit: assignmentAudit }
      applyMasterAssignment(vendorResolved, 'vendor', {
        ...onRecord,
        setId: (id) => {
          if (id != null) existing.vendorId = id
        },
      })
      applyMasterAssignment(contactResolved, 'contact', {
        ...onRecord,
        setId: (id) => (existing.contactId = id),
      })

      if (nextScope === 'location') {
        const loc = await resolveLocationIdForOwner(
          dataSource,
          target.ownerOrgId,
          nextLocationSlug ?? null,
          res,
        )
        if (!loc.ok) return
        if (loc.locationId !== undefined && loc.locationId !== existing.locationId) {
          existing.locationId = loc.locationId
          changed.push('locationSlug')
        }
      } else if (existing.locationId != null) {
        existing.locationId = null
        changed.push('locationSlug')
      }

      let appliesIds: number[] | undefined
      let practiceAppliesIds: number[] | undefined
      if (nextScope === 'practice') {
        if ('appliesToLocationSlugs' in v || 'scope' in v || 'ownerPracticeSlug' in v) {
          const resolved = await resolveLocationIdsForOwner(
            dataSource,
            target.ownerOrgId,
            nextApplies ?? [],
            res,
          )
          if (resolved == null) return
          appliesIds = resolved
          if ('appliesToLocationSlugs' in v) {
            changed.push('appliesToLocationSlugs')
          }
        }
        practiceAppliesIds = []
        if (nextPracticeApplies != null && nextPracticeApplies.length > 0) {
          changed.push('appliesToPracticeSlugs')
        }
      } else if (nextScope === 'network') {
        appliesIds = []
        if (nextApplies != null && nextApplies.length > 0) {
          changed.push('appliesToLocationSlugs')
        }
        if ('appliesToPracticeSlugs' in v || 'scope' in v) {
          const resolved = await resolveAppliesToPracticeIds(
            dataSource,
            target.scope,
            nextPracticeApplies ?? [],
            res,
          )
          if (resolved == null) return
          practiceAppliesIds = resolved
          if ('appliesToPracticeSlugs' in v) {
            changed.push('appliesToPracticeSlugs')
          }
        }
      } else {
        appliesIds = []
        practiceAppliesIds = []
        if (nextApplies != null && nextApplies.length > 0) {
          changed.push('appliesToLocationSlugs')
        }
        if (nextPracticeApplies != null && nextPracticeApplies.length > 0) {
          changed.push('appliesToPracticeSlugs')
        }
      }

      if ('insuranceType' in v || (nextContractType != null && nextContractType !== 'insurance')) {
        const nextInsurance =
          nextContractType === 'insurance' && v.insuranceType != null
            ? (INSURANCE_TYPE_BY_KEY.get(v.insuranceType)?.code ?? null)
            : nextContractType === 'insurance' && !('insuranceType' in v)
              ? existing.insuranceType
              : null
        if (nextInsurance !== existing.insuranceType) {
          typeChanges.insuranceType = {
            from: catalogAuditValue(existing.insuranceType, INSURANCE_TYPE_BY_CODE),
            to:
              nextContractType === 'insurance' && v.insuranceType != null ? v.insuranceType : null,
          }
          existing.insuranceType = nextInsurance
          changed.push('insuranceType')
        }
      }

      if ('description' in v && v.description !== existing.description) {
        existing.description = v.description ?? null
        changed.push('description')
      }
      if ('amountCents' in v) {
        const next = v.amountCents ?? null
        if (next !== existing.amountCents) {
          existing.amountCents = next
          changed.push('amountCents')
        }
      }
      if ('billingFrequency' in v) {
        const next =
          v.billingFrequency != null
            ? (BILLING_FREQUENCY_BY_KEY.get(v.billingFrequency)?.code ?? null)
            : null
        if (next !== existing.billingFrequency) {
          existing.billingFrequency = next
          changed.push('billingFrequency')
        }
      }
      if ('startDate' in v && v.startDate !== existing.startDate) {
        existing.startDate = v.startDate ?? null
        changed.push('startDate')
      }
      if ('endDate' in v && v.endDate !== existing.endDate) {
        existing.endDate = v.endDate ?? null
        changed.push('endDate')
      }
      if ('renewalDate' in v && v.renewalDate !== existing.renewalDate) {
        existing.renewalDate = v.renewalDate ?? null
        changed.push('renewalDate')
      }
      if (v.autoRenew != null) {
        const stored = storedBoolean(existing.autoRenew) ?? false
        if (v.autoRenew !== stored) {
          existing.autoRenew = v.autoRenew
          changed.push('autoRenew')
          flagChanges.autoRenew = { from: stored, to: v.autoRenew }
        }
      }
      if (
        'cancellationNoticeDays' in v &&
        v.cancellationNoticeDays !== existing.cancellationNoticeDays
      ) {
        existing.cancellationNoticeDays = v.cancellationNoticeDays ?? null
        changed.push('cancellationNoticeDays')
      }
      if ('accountNumber' in v && v.accountNumber !== existing.accountNumber) {
        existing.accountNumber = v.accountNumber ?? null
        changed.push('accountNumber')
      }
      if ('portalUrl' in v && v.portalUrl !== existing.portalUrl) {
        existing.portalUrl = v.portalUrl ?? null
        changed.push('portalUrl')
      }
      if ('status' in v) {
        const next = v.status != null ? (CONTRACT_STATUS_BY_KEY.get(v.status)?.code ?? null) : null
        if (next !== existing.status) {
          existing.status = next
          changed.push('status')
        }
      }
      if ('notes' in v && v.notes !== existing.notes) {
        existing.notes = v.notes ?? null
        changed.push('notes')
      }

      let stepWrite: RentStepWriteResult = {
        steps: [],
        changed: false,
        stepSlugs: { added: [], updated: [], deactivated: [] },
      }
      let saved: VendorContract
      try {
        saved = await dataSource.transaction(async (em) => {
          const steps = await applyVendorContractRentSteps(em, {
            contractId: existing.id,
            orgId: existing.orgId,
            previousOrgId,
            nextType: contractTypeKey(existing.contractType),
            storedType: storedTypeKey,
            nextFrequency: billingFrequencyKey(existing.billingFrequency),
            storedFrequency: storedFrequencyKey,
            frequencyInBody: 'billingFrequency' in v,
            nextAmount: existing.amountCents,
            amountInBody: 'amountCents' in v,
            steps: 'steps' in v ? v.steps : undefined,
            isCreate: false,
          })
          stepWrite = steps
          if (steps.changed && !changed.includes('steps')) changed.push('steps')
          const updated = await em.getRepository(VendorContract).save(existing)
          if (appliesIds != null) {
            await replaceAppliesTo(em, updated.id, appliesIds)
          }
          if (practiceAppliesIds != null) {
            await replaceAppliesToPractices(em, updated.id, practiceAppliesIds)
          }
          return updated
        })
      } catch (err) {
        if (err instanceof RentStepRefusal) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', err.detail)
          return
        }
        if (isActiveRentStepDateCollision(err)) {
          sendProblem(
            res,
            400,
            PROBLEM_TYPES.badRequest,
            'Invalid request',
            'Two active rent steps cannot share an effective date.',
          )
          return
        }
        throw err
      }

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit && changed.length > 0) {
        await audit.log(
          {
            action: 'VENDOR_CONTRACT_UPDATED',
            resourceType: 'vendor_contract',
            resourceId: saved.id,
            details: {
              slug: saved.slug,
              changed,
              ...(Object.keys(flagChanges).length > 0 ? { flagChanges } : {}),
              ownerOrgSlug: target.ownerOrgSlug,
              targetPracticeSlug: v.ownerPracticeSlug ?? null,
              ...typeChanges,
              ...assignmentAudit,
              ...(stepWrite.changed ? { stepSlugs: stepWrite.stepSlugs } : {}),
            },
          },
          p,
        )
      }

      const appliesMap = await loadAppliesToSlugsByContractIds(dataSource, [saved.id])
      const practiceAppliesMap = await loadAppliesToPracticeSlugsByContractIds(dataSource, [
        saved.id,
      ])
      const vendorMap = await loadVendorLabels(dataSource, [saved.vendorId])
      const contactMap = await loadContactLabels(dataSource, [saved.contactId])
      const locationMap = await loadSlugMap(
        dataSource,
        Location,
        saved.locationId != null ? [saved.locationId] : [],
      )
      const documentRollups = await loadVendorContractDocumentRollups(dataSource, [saved.id])
      res.json(
        vendorContractToResponse(
          saved,
          vendorMap.get(saved.vendorId),
          saved.contactId != null ? contactMap.get(saved.contactId) : undefined,
          saved.locationId != null ? (locationMap.get(saved.locationId) ?? null) : null,
          appliesMap.get(saved.id) ?? [],
          target.ownerOrgSlug,
          target.ownerName,
          practiceAppliesMap.get(saved.id) ?? [],
          vendorContractDocumentRollup(documentRollups, saved.id),
          stepWrite.steps,
        ),
      )
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) {
        return
      }
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slugParsed = requireSlugParam(req, res, 'Vendor contract', 'format-or-missing')
      if (slugParsed == null) {
        return
      }
      const opsScopeOrgIds = await resolveReadableOpsScopeOrgIds(dataSource, p, {
        featureKeys: ['operational.facilities.manage'],
      })
      const repo = dataSource.getRepository(VendorContract)
      const existing =
        opsScopeOrgIds.length === 0
          ? null
          : await repo.findOne({
              where: { slug: slugParsed, orgId: In(opsScopeOrgIds) },
            })
      if (existing == null || existing.deactivatedAt != null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Vendor contract not found')
        return
      }
      {
        const appliesIds = await loadAppliesToLocationIds(dataSource, 'contract', [existing.id])
        if (
          !rowVisibleByLocationAndCoverage(
            p.nonclinicalScope,
            existing.locationId,
            appliesIds.get(existing.id) ?? [],
          )
        ) {
          sendOutOfUnitScopeNotFound(res, 'Vendor contract not found')
          return
        }
      }

      const ownerLabels = await loadOrgOwnerLabels(dataSource, [existing.orgId])
      const ownerSlug = ownerLabels.get(existing.orgId)?.slug
      const target = await resolveOpsWriteTarget(dataSource, p, {
        ownerPracticeSlug: ownerSlug,
        networkWide: scopeKey(existing.scope) === 'network',
        featureKeys: ['operational.facilities.manage'],
        res,
      })
      if (target == null) return

      existing.deactivatedAt = new Date()
      await repo.save(existing)

      const audit = (
        req as Request & { audit?: { log: (e: object, pr?: Principal) => Promise<void> } }
      ).audit
      if (audit) {
        await audit.log(
          {
            action: 'VENDOR_CONTRACT_DEACTIVATED',
            resourceType: 'vendor_contract',
            resourceId: existing.id,
            details: { slug: existing.slug, ownerOrgSlug: target.ownerOrgSlug },
          },
          p,
        )
      }
      res.status(204).send()
    },
  }
}
