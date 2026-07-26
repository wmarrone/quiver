import type { RequestHandler } from 'express'
import type { DataSource } from 'typeorm'
import { z } from 'zod'
import { ARCHIMEDES_LEVER_DEFINITIONS, type ArchimedesLeverKey } from '@quiver/types'

import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { DEFAULT_INPUTS, getArchimedesMeta } from '../services/archimedes/defaults'
import { hydrateArchimedesFromPlannerActuals } from '../services/archimedes/hydrateFromPlannerActuals'
import { runSimulate } from '../services/archimedes/runSimulate'
import { createVcpPlannerActualsService } from '../services/vcp/vcpPlannerActualsService'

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

const inputsPartialSchema = inputsSchema.partial()

const scenarioValKeys = [...leverKeys, 'tpaEnabled', 'usedHours'] as [
  ArchimedesLeverKey | 'tpaEnabled' | 'usedHours',
  ...(ArchimedesLeverKey | 'tpaEnabled' | 'usedHours')[],
]

const scenarioValsSchema = z.partialRecord(
  z.enum(scenarioValKeys),
  z.union([z.number(), z.boolean()]),
)

const scenarioSchema = z
  .object({
    id: z.string().min(1),
    name: z.string().min(1),
    color: z.string().min(1),
    vals: scenarioValsSchema,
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

const throughputSourceSchema = z.enum(['hours', 'demand'])

const simulateBodySchema = z
  .object({
    base: inputsSchema,
    scenarios: z.array(scenarioSchema).optional(),
    horizon: projectionMonthsSchema.optional(),
    tornadoPct: z.union([z.literal(5), z.literal(10), z.literal(20)]).optional(),
    difficulty: z.partialRecord(z.enum(leverKeys), difficultyValueSchema).optional(),
    includeSensitivity: z.boolean().optional(),
    activeId: z.string().optional(),
    throughputSource: throughputSourceSchema.optional(),
    baseThroughputSource: throughputSourceSchema.optional(),
  })
  .strict()

const plannerSimulateBodySchema = z
  .object({
    horizon: z.enum(['T3', 'T12']),
    overrides: inputsPartialSchema.optional(),
    scenarios: z.array(scenarioSchema).optional(),
    projectionMonths: projectionMonthsSchema.optional(),
    tornadoPct: z.union([z.literal(5), z.literal(10), z.literal(20)]).optional(),
    difficulty: z.partialRecord(z.enum(leverKeys), difficultyValueSchema).optional(),
    includeSensitivity: z.boolean().optional(),
    activeId: z.string().optional(),
    throughputSource: throughputSourceSchema.optional(),
  })
  .strict()

export function createArchimedesController(dataSource: DataSource): {
  meta: RequestHandler
  simulate: RequestHandler
  plannerSimulate: RequestHandler
} {
  const actualsService = createVcpPlannerActualsService(dataSource)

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

    plannerSimulate: async (req, res) => {
      const p = req.principal
      if (p == null) return

      const parsed = plannerSimulateBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const {
        horizon,
        overrides,
        scenarios,
        projectionMonths,
        tornadoPct,
        difficulty,
        includeSensitivity,
        activeId,
        throughputSource,
      } = parsed.data

      const actuals = await actualsService.getActuals(p.effectiveOrgId, horizon)
      const { inputs: hydratedBase, pulledKeys } = hydrateArchimedesFromPlannerActuals(
        actuals,
        DEFAULT_INPUTS,
      )
      const base = { ...hydratedBase, ...overrides }

      const sim = runSimulate({
        base,
        scenarios,
        horizon: projectionMonths,
        tornadoPct,
        difficulty,
        includeSensitivity,
        activeId,
        throughputSource,
        // Current Actuals always means "continue at the measured used hours":
        // pin the base line to hours mode regardless of the scenario toggle.
        baseThroughputSource: 'hours',
      })

      res.json({
        ...sim,
        hydratedBase,
        pulledKeys,
        periodStart: actuals.periodStart,
        periodEnd: actuals.periodEnd,
        practiceOrgCount: actuals.practiceOrgCount,
        actualsHorizon: horizon,
      })
    },
  }
}
