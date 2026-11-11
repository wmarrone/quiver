import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { z } from 'zod'
import {
  ARCHIMEDES_LEVER_DEFINITIONS,
  ARCHIMEDES_PULLED_KEYS,
  isVcpPlanStatus,
  type ArchimedesLeverKey,
  type ArchimedesPulledKey,
  type VcpPlanStatus,
} from '@quiver/types'
import { VCP_AUDIT_ACTIONS, VCP_AUDIT_RESOURCE_TYPES } from '../audit/vcpAuditActions'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { assertOperationalWriteAllowed } from '../services/authz/investorOriginWrite'
import { assertUnrestrictedNonclinical } from '../services/authz/resolveNonclinicalScope'
import {
  createVcpPlanService,
  VcpPlanConflictError,
  VcpPlanForbiddenError,
  VcpPlanNotFoundError,
  VcpPlanValidationError,
} from '../services/vcp/vcpPlanService'

const leverKeys = ARCHIMEDES_LEVER_DEFINITIONS.map((d) => d.key) as [
  ArchimedesLeverKey,
  ...ArchimedesLeverKey[],
]

const leverNumberFields = Object.fromEntries(leverKeys.map((k) => [k, z.number()])) as Record<
  ArchimedesLeverKey,
  z.ZodNumber
>

const inputsSchema = z
  .object({
    ...leverNumberFields,
    declineIsAnnual: z.boolean(),
    tpaEnabled: z.boolean(),
    usedHours: z.number(),
    existingSeenRate: z.number().optional(),
  })
  .strict()

const scenarioValKeys = [...leverKeys, 'tpaEnabled', 'usedHours'] as [
  ArchimedesLeverKey | 'tpaEnabled' | 'usedHours',
  ...(ArchimedesLeverKey | 'tpaEnabled' | 'usedHours')[],
]

const monthlyDriverKeys = leverKeys.filter((k) => k !== 'activeDatabase') as [
  Exclude<ArchimedesLeverKey, 'activeDatabase'>,
  ...Exclude<ArchimedesLeverKey, 'activeDatabase'>[],
]

const vcpPlanMonthSchema = z
  .object({
    year: z.number().int(),
    month: z.number().int().min(1).max(12),
  })
  .strict()

const committedOutputsSchema = z
  .object({
    revenuePriv: z.number().nonnegative().optional(),
    revenueTpa: z.number().nonnegative().optional(),
    unitsPriv: z.number().nonnegative().optional(),
    unitsTpa: z.number().nonnegative().optional(),
    newBuyersPriv: z.number().nonnegative().optional(),
    newBuyersTpa: z.number().nonnegative().optional(),
    hoursAvailable: z.number().nonnegative().nullable().optional(),
  })
  .strict()

const monthOverrideSchema = z
  .object({
    drivers: z
      .partialRecord(
        z.enum([...monthlyDriverKeys, 'tpaEnabled']),
        z.union([z.number(), z.boolean()]),
      )
      .optional(),
    outputs: committedOutputsSchema.optional(),
  })
  .strict()

const scenarioSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    color: z.string().min(1),
    vals: z.partialRecord(z.enum(scenarioValKeys), z.union([z.number(), z.boolean()])),
    throughputSource: z.enum(['hours', 'demand']).optional(),
    monthly: z
      .record(z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/), monthOverrideSchema)
      .refine((m) => Object.keys(m).length <= 120, 'monthly map exceeds 120 authored months')
      .optional(),
    endMonth: vcpPlanMonthSchema.nullable().optional(),
    startMonth: vcpPlanMonthSchema.nullable().optional(),
  })
  .strict()

const difficultyValueSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
])

const pulledKeys = ARCHIMEDES_PULLED_KEYS as unknown as [
  ArchimedesPulledKey,
  ...ArchimedesPulledKey[],
]

const unitModelSchema = z
  .object({
    base: inputsSchema,
    scenarios: z.array(scenarioSchema).optional(),
    activeScenarioId: z.string().nullable().optional(),
    difficulty: z.partialRecord(z.enum(leverKeys), difficultyValueSchema).optional(),
    tornadoPct: z.union([z.literal(5), z.literal(10), z.literal(20)]).optional(),
    throughputSource: z.enum(['hours', 'demand']).optional(),
    pulledKeys: z.array(z.enum(pulledKeys)).optional(),
  })
  .strict()
  .transform(({ pulledKeys: _clientOwned, ...model }) => model)

const projectionMonthsSchema = z.union([z.literal(12), z.literal(24), z.literal(36), z.literal(60)])

const startMonthDateField = z
  .string()
  .regex(/^\d{4}-(0[1-9]|1[0-2])-01$/, 'startDate must be YYYY-MM-01')

const createPlanSchema = z
  .object({
    name: z.string().min(1),
    kind: z.enum(['calculator', 'planner']).optional(),
    startDate: startMonthDateField,
    projectionMonths: projectionMonthsSchema.optional(),
    defaultModel: unitModelSchema.nullable().optional(),
    notes: z.string().nullable().optional(),
    initialUnit: z
      .object({
        label: z.string().min(1),
        model: unitModelSchema.optional(),
      })
      .strict()
      .optional(),
  })
  .strict()

const patchPlanSchema = z
  .object({
    name: z.string().min(1).optional(),
    startDate: startMonthDateField.optional(),
    projectionMonths: projectionMonthsSchema.optional(),
    defaultModel: unitModelSchema.nullable().optional(),
    notes: z.string().nullable().optional(),
  })
  .strict()

const statusSchema = z
  .object({
    status: z.enum(['draft', 'in_review', 'approved', 'active', 'closed']),
  })
  .strict()

const createGroupSchema = z
  .object({
    name: z.string().min(1),
    parentGroupSlug: z.string().nullable().optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict()

const patchGroupSchema = z
  .object({
    name: z.string().min(1).optional(),
    parentGroupSlug: z.string().nullable().optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict()

/** Exported for unit tests — keep in sync with CreateVcpPlanUnitRequest. */
export const createUnitSchema = z
  .object({
    label: z.string().min(1),
    groupSlug: z.string().nullable().optional(),
    targetOrgId: z.number().int().nullable().optional(),
    locationId: z.number().int().nullable().optional(),
    operatingUnitId: z.number().int().nullable().optional(),
    unattributed: z.boolean().optional(),
    model: unitModelSchema.optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict()

/** Exported for unit tests — keep in sync with PatchVcpPlanUnitRequest. */
export const patchUnitSchema = z
  .object({
    label: z.string().min(1).optional(),
    groupSlug: z.string().nullable().optional(),
    targetOrgId: z.number().int().nullable().optional(),
    locationId: z.number().int().nullable().optional(),
    operatingUnitId: z.number().int().nullable().optional(),
    unattributed: z.boolean().optional(),
    model: unitModelSchema.optional(),
    sortOrder: z.number().int().optional(),
  })
  .strict()

const actualsHorizonSchema = z.union([z.literal('T3'), z.literal('T12')])

const fromBreakoutSchema = z
  .object({
    name: z.string().min(1),
    actualsHorizon: actualsHorizonSchema,
    startDate: startMonthDateField,
    projectionMonths: projectionMonthsSchema.optional(),
  })
  .strict()

const refreshFromActualsSchema = z
  .object({
    actualsHorizon: actualsHorizonSchema,
  })
  .strict()

function handleServiceError(res: Response, err: unknown): boolean {
  if (err instanceof VcpPlanNotFoundError) {
    sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Plan not found')
    return true
  }
  if (err instanceof VcpPlanValidationError) {
    sendProblem(res, 422, PROBLEM_TYPES.badRequest, 'Invalid request', err.message)
    return true
  }
  if (err instanceof VcpPlanForbiddenError) {
    sendProblem(res, 403, PROBLEM_TYPES.forbidden, err.message)
    return true
  }
  if (err instanceof VcpPlanConflictError) {
    sendProblem(res, 409, PROBLEM_TYPES.conflict, err.message)
    return true
  }
  return false
}

export function createVcpPlanController(dataSource: DataSource): {
  list: RequestHandler
  create: RequestHandler
  get: RequestHandler
  patch: RequestHandler
  setStatus: RequestHandler
  remove: RequestHandler
  createGroup: RequestHandler
  patchGroup: RequestHandler
  deleteGroup: RequestHandler
  createUnit: RequestHandler
  patchUnit: RequestHandler
  deleteUnit: RequestHandler
  project: RequestHandler
  fromBreakout: RequestHandler
  refreshFromActuals: RequestHandler
  startRevision: RequestHandler
  discardDraftRevision: RequestHandler
  publishRevision: RequestHandler
  listRevisions: RequestHandler
  getRevision: RequestHandler
} {
  const service = createVcpPlanService(dataSource)

  return {
    list: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const rawStatus = typeof req.query.status === 'string' ? req.query.status : undefined
      let status: VcpPlanStatus | undefined
      if (rawStatus != null) {
        if (!isVcpPlanStatus(rawStatus)) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid status')
          return
        }
        status = rawStatus
      }
      res.json(await service.list(p.effectiveOrgId, status))
    },

    create: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = createPlanSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        const detail = await service.create(p.effectiveOrgId, parsed.data)
        res.status(201).json(detail)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    get: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      try {
        res.json(await service.getDetail(p.effectiveOrgId, slug))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    patch: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const parsed = patchPlanSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.json(await service.patch(p.effectiveOrgId, slug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    setStatus: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const parsed = statusSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        const { planId, fromStatus, revisionNumber, detail } = await service.setStatus(
          p.effectiveOrgId,
          slug,
          parsed.data.status,
        )
        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: typeof p) => Promise<void> } }
        ).audit
        if (audit && fromStatus !== detail.status) {
          await audit.log(
            {
              action: VCP_AUDIT_ACTIONS.PLAN_STATUS_CHANGED,
              resourceType: VCP_AUDIT_RESOURCE_TYPES.plan,
              resourceId: planId,
              details: {
                planSlug: detail.slug,
                fromStatus,
                toStatus: detail.status,
                revisionNumber: revisionNumber ?? undefined,
              },
            },
            p,
          )
        }
        res.json(detail)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    remove: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      try {
        await service.softDelete(p.effectiveOrgId, slug)
        res.status(204).send()
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    createGroup: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const parsed = createGroupSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.status(201).json(await service.createGroup(p.effectiveOrgId, slug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    patchGroup: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const groupSlug = String(req.params.groupSlug ?? '')
      const parsed = patchGroupSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.json(await service.patchGroup(p.effectiveOrgId, slug, groupSlug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    deleteGroup: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const groupSlug = String(req.params.groupSlug ?? '')
      try {
        res.json(await service.deleteGroup(p.effectiveOrgId, slug, groupSlug))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    createUnit: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const parsed = createUnitSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.status(201).json(await service.createUnit(p, slug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    patchUnit: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const unitSlug = String(req.params.unitSlug ?? '')
      const parsed = patchUnitSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.json(await service.patchUnit(p, slug, unitSlug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    deleteUnit: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const unitSlug = String(req.params.unitSlug ?? '')
      try {
        res.json(await service.deleteUnit(p.effectiveOrgId, slug, unitSlug))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    project: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const rawMonths = typeof req.query.months === 'string' ? req.query.months : undefined
      let months: 12 | 24 | 36 | 60 | undefined
      if (rawMonths != null) {
        const parsed = projectionMonthsSchema.safeParse(Number.parseInt(rawMonths, 10))
        if (!parsed.success) {
          sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid months')
          return
        }
        months = parsed.data
      }
      try {
        res.json(await service.project(p.effectiveOrgId, slug, months))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    fromBreakout: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const parsed = fromBreakoutSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.status(201).json(await service.createFromBreakout(p, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    refreshFromActuals: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!assertOperationalWriteAllowed(p, res)) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const slug = String(req.params.slug ?? '')
      const parsed = refreshFromActualsSchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.error.message)
        return
      }
      try {
        res.json(await service.refreshFromActuals(p, slug, parsed.data))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    startRevision: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      try {
        res
          .status(201)
          .json(await service.startDraftRevision(p.effectiveOrgId, String(req.params.slug ?? '')))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    discardDraftRevision: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      try {
        res.json(
          await service.discardDraftRevision(p.effectiveOrgId, String(req.params.slug ?? '')),
        )
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    publishRevision: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      try {
        const { detail, revisionNumber, planId } = await service.publishDraftRevision(
          p.effectiveOrgId,
          String(req.params.slug ?? ''),
        )
        const audit = (
          req as Request & { audit?: { log: (e: object, pr?: typeof p) => Promise<void> } }
        ).audit
        if (audit) {
          await audit.log(
            {
              action: VCP_AUDIT_ACTIONS.PLAN_REVISION_PUBLISHED,
              resourceType: VCP_AUDIT_RESOURCE_TYPES.plan,
              resourceId: planId,
              details: {
                planSlug: detail.slug,
                revisionNumber,
              },
            },
            p,
          )
        }
        res.json(detail)
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    listRevisions: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      try {
        res.json(await service.listRevisions(p.effectiveOrgId, String(req.params.slug ?? '')))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },

    getRevision: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertUnrestrictedNonclinical(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }
      const n = Number.parseInt(String(req.params.n ?? ''), 10)
      if (!Number.isInteger(n) || n < 1) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid revision number')
        return
      }
      try {
        res.json(await service.getRevision(p.effectiveOrgId, String(req.params.slug ?? ''), n))
      } catch (err) {
        if (!handleServiceError(res, err)) throw err
      }
    },
  }
}
