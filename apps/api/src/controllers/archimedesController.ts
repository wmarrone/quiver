import type { RequestHandler } from 'express'
import { In, IsNull, type DataSource } from 'typeorm'
import { z } from 'zod'
import { ARCHIMEDES_LEVER_DEFINITIONS, type ArchimedesLeverKey } from '@quiver/types'

import { Location } from '../entities/Location'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { isOperator } from '../services/authz/operatorAccess'
import {
  assertNonclinicalAccess,
  inScopeLocationIds,
} from '../services/authz/resolveNonclinicalScope'
import { resolveAssignedPractices } from '../services/featureAccess/resolveAssignedPractices'
import type { Principal } from '../types/principal'
import { DEFAULT_INPUTS, getArchimedesMeta } from '../services/archimedes/defaults'
import { hydrateArchimedesFromPlannerActuals } from '../services/archimedes/hydrateFromPlannerActuals'
import { runPlannerSimulate } from '../services/archimedes/runPlannerSimulate'
import { runSimulate } from '../services/archimedes/runSimulate'
import { createVcpPlannerActualsService } from '../services/vcp/vcpPlannerActualsService'
import { createVcpPlannerBreakoutService } from '../services/vcp/vcpPlannerBreakoutService'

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

const scenarioValsSchema = z.partialRecord(
  z.enum(scenarioValKeys),
  z.union([z.number(), z.boolean()]),
)

const throughputSourceSchema = z.enum(['hours', 'demand'])

/** Display chrome (name/color) stays client-side; only id/vals/throughputSource go to the engine. */
const scenarioSimSchema = z
  .object({
    id: z.string().min(1),
    vals: scenarioValsSchema,
    throughputSource: throughputSourceSchema.optional(),
  })
  .strict()

const difficultyValueSchema = z.union([
  z.literal(1),
  z.literal(2),
  z.literal(3),
  z.literal(4),
  z.literal(5),
])

const projectionMonthsSchema = z.union([z.literal(12), z.literal(24), z.literal(36), z.literal(60)])

const simulateBodySchema = z
  .object({
    base: inputsSchema,
    scenarios: z.array(scenarioSimSchema).optional(),
    horizon: projectionMonthsSchema.optional(),
    tornadoPct: z.union([z.literal(5), z.literal(10), z.literal(20)]).optional(),
    difficulty: z.partialRecord(z.enum(leverKeys), difficultyValueSchema).optional(),
    includeSensitivity: z.boolean().optional(),
    throughputSource: throughputSourceSchema.optional(),
    baseThroughputSource: throughputSourceSchema.optional(),
  })
  .strict()

const plannerSimulateEntrySchema = z
  .object({
    id: z.string().min(1),
    inputs: inputsSchema,
    throughputSource: throughputSourceSchema,
  })
  .strict()

const plannerSimulateBodySchema = z
  .object({
    base: inputsSchema,
    scenarios: z.array(scenarioSimSchema).optional(),
    entries: z.array(plannerSimulateEntrySchema).optional(),
    projectionMonths: projectionMonthsSchema.optional(),
    tornadoPct: z.union([z.literal(5), z.literal(10), z.literal(20)]).optional(),
    difficulty: z.partialRecord(z.enum(leverKeys), difficultyValueSchema).optional(),
    includeSensitivity: z.boolean().optional(),
    includeMaxUtilization: z.boolean().optional(),
    throughputSource: throughputSourceSchema.optional(),
    baseThroughputSource: throughputSourceSchema.optional(),
  })
  .strict()

const plannerHydrateQuerySchema = z
  .object({
    horizon: z.enum(['T3', 'T12']),
  })
  .strict()

async function resolvePlannerLocationFilter(
  dataSource: DataSource,
  principal: Principal,
): Promise<number[] | null> {
  const nonclinical = inScopeLocationIds(principal.nonclinicalScope)
  const assigned = await resolveAssignedPractices(dataSource, principal, 'vcp.planner')
  if (assigned.kind === 'unrestricted') return nonclinical
  if (assigned.kind === 'none') return []
  const locs = await dataSource.getRepository(Location).find({
    where: { orgId: In(assigned.practiceOrgIds), deactivatedAt: IsNull() },
    select: ['id'],
  })
  const assignedIds = locs.map((l) => l.id)
  if (nonclinical == null) return assignedIds
  const allowed = new Set(nonclinical)
  return assignedIds.filter((id) => allowed.has(id))
}

export function createArchimedesController(dataSource: DataSource): {
  meta: RequestHandler
  simulate: RequestHandler
  plannerHydrate: RequestHandler
  plannerBreakout: RequestHandler
  plannerSimulate: RequestHandler
} {
  const actualsService = createVcpPlannerActualsService(dataSource)
  const breakoutService = createVcpPlannerBreakoutService(dataSource)

  return {
    meta: (_req, res) => {
      res.json(getArchimedesMeta())
    },

    simulate: (req, res) => {
      if (req.principal == null) return

      const parsed = simulateBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      res.json(runSimulate(parsed.data))
    },

    plannerHydrate: async (req, res) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const parsed = plannerHydrateQuerySchema.safeParse(req.query)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query parameters')
        return
      }

      const { horizon } = parsed.data
      const granted = await resolvePlannerLocationFilter(dataSource, p)
      const actuals = await actualsService.getActuals(p.effectiveOrgId, horizon, {
        ...(granted != null ? { locationIds: granted, scopeKind: 'operating_unit' as const } : {}),
        homeOrgId: p.orgId,
      })
      const {
        inputs: hydratedBase,
        pulledKeys,
        calibration,
      } = hydrateArchimedesFromPlannerActuals(actuals, DEFAULT_INPUTS)

      res.json({
        hydratedBase,
        pulledKeys,
        periodStart: actuals.periodStart,
        periodEnd: actuals.periodEnd,
        practiceOrgCount: actuals.practiceOrgCount,
        actualsHorizon: horizon,
        source: actuals.source,
        calibration,
      })
    },

    plannerBreakout: async (req, res) => {
      const p = req.principal
      if (p == null) return
      if (!(await assertNonclinicalAccess(p.nonclinicalScope, res, { req, principal: p }))) {
        return
      }

      const parsed = plannerHydrateQuerySchema.safeParse(req.query)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query parameters')
        return
      }

      const { horizon } = parsed.data
      const granted = await resolvePlannerLocationFilter(dataSource, p)
      const result = await breakoutService.getBreakout(
        p.effectiveOrgId,
        horizon,
        granted,
        new Date(),
        p.orgId,
        { operatorGrant: isOperator(p) },
      )
      res.json(result)
    },

    plannerSimulate: (req, res) => {
      if (req.principal == null) return

      const parsed = plannerSimulateBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const {
        base,
        scenarios,
        projectionMonths,
        tornadoPct,
        difficulty,
        includeSensitivity,
        throughputSource,
        baseThroughputSource,
      } = parsed.data

      // Pure CPU — no getActuals. Hydration is a separate cached GET.
      res.json(
        runPlannerSimulate({
          base,
          scenarios,
          entries: parsed.data.entries,
          projectionMonths,
          tornadoPct,
          difficulty,
          includeSensitivity,
          includeMaxUtilization: parsed.data.includeMaxUtilization,
          throughputSource,
          // Current Actuals projects measured opportunity counts; residual
          // calibration of existingSeenRate reconciles modelled used hours.
          baseThroughputSource: baseThroughputSource ?? 'demand',
        }),
      )
    },
  }
}
