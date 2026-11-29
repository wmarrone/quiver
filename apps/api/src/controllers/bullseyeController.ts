import { z } from 'zod'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  BULLSEYE_BREAKPOINT_MAX,
  BULLSEYE_RING_MAX,
  BULLSEYE_RING_MIN,
  type BullseyeComputeResponse,
  type BullseyeDefaultChart,
} from '@quiver/types'
import { CdrPatient } from '../entities/CdrPatient'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { computeBullseye } from '../services/bullseye/bullseyeEngine'
import { loadBullseyeMeasureContext } from '../services/bullseye/bullseyeComputeLoad'
import { earFreqMapsToMeasurements } from '../services/bullseye/bullseyeMeasureExtract'
import { isOperator } from '../services/authz/operatorAccess'
import { BULLSEYE_FREQUENCIES } from '../services/bullseye/bullseyeConfig'

export const AUDIT_ACTION_FITTING_DATA_VIEW = 'FITTING_DATA_VIEWED'

const configSchema = z
  .object({
    rings: z.number().int().min(BULLSEYE_RING_MIN).max(BULLSEYE_RING_MAX).optional(),
    breakpoints: z
      .array(z.number().min(-BULLSEYE_BREAKPOINT_MAX).max(BULLSEYE_BREAKPOINT_MAX))
      .max(BULLSEYE_RING_MAX)
      .optional(),
    weights: z.record(z.string(), z.number()).optional(),
  })
  .optional()

export type BullseyeDefaultsPort = {
  getBullseyeDefaultChart(): Promise<BullseyeDefaultChart>
}

const earFreqMapSchema = z.object({
  left: z.record(z.string(), z.number().nullable()),
  right: z.record(z.string(), z.number().nullable()),
})

const simulateBodySchema = z
  .object({
    measurements: z.object({
      audiogram: earFreqMapSchema,
      targetRem: earFreqMapSchema,
      actualRem: earFreqMapSchema,
    }),
    config: configSchema,
  })
  .strict()

const computeBodySchema = z
  .object({
    patientSlug: z.string().min(1),
    audgMeasureSlug: z.string().min(1),
    remsMeasureSlug: z.string().min(1),
    config: configSchema,
  })
  .strict()

function hasSimulatableRemData(maps: {
  targetRem: { left: Record<string, number | null>; right: Record<string, number | null> }
  actualRem: { left: Record<string, number | null>; right: Record<string, number | null> }
}): boolean {
  for (const side of ['left', 'right'] as const) {
    for (const freq of BULLSEYE_FREQUENCIES) {
      const key = String(freq)
      if (maps.targetRem[side][key] != null || maps.actualRem[side][key] != null) {
        return true
      }
    }
  }
  return false
}

export function createBullseyeController(
  dataSource: DataSource,
  defaults: BullseyeDefaultsPort,
): {
  compute: RequestHandler
  preview: RequestHandler
  simulate: RequestHandler
  defaults: RequestHandler
} {
  return {
    defaults: async (_req: Request, res: Response) => {
      const chart = await defaults.getBullseyeDefaultChart()
      res.setHeader('Cache-Control', 'private, no-store')
      res.json({ chart })
    },

    simulate: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      const parsed = simulateBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const { measurements, config } = parsed.data

      if (!hasSimulatableRemData(measurements)) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to simulate bullseye',
          'Provide at least one target or actual REM value.',
        )
        return
      }

      const baseChart = await defaults.getBullseyeDefaultChart()
      const payload: BullseyeComputeResponse = computeBullseye({
        measurements: earFreqMapsToMeasurements(measurements),
        configOverrides: config,
        baseChart,
      })
      res.json(payload)
    },

    preview: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      if (!canPrincipalAccessPhi(p)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'PHI access required',
          'You do not have permission to view clinical measure data.',
        )
        return
      }

      const parsed = computeBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const loaded = await loadBullseyeMeasureContext(dataSource, {
        orgId: p.effectiveOrgId,
        patientSlug: parsed.data.patientSlug,
        audgMeasureSlug: parsed.data.audgMeasureSlug,
        remsMeasureSlug: parsed.data.remsMeasureSlug,
      })

      if (!loaded.ok) {
        sendProblem(
          res,
          loaded.status,
          loaded.status === 404 ? PROBLEM_TYPES.notFound : PROBLEM_TYPES.badRequest,
          loaded.title,
          loaded.detail,
        )
        return
      }

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug: parsed.data.patientSlug, orgId: p.effectiveOrgId },
      })
      if (patient != null) {
        await recordAuditEvent(
          { dataSource, request: req, principal: p },
          {
            action: AUDIT_ACTION_FITTING_DATA_VIEW,
            actorUserId: p.userId,
            actorOrgId: p.effectiveOrgId,
            resourceType: 'cdr_patient',
            resourceId: patient.id,
            details: { surface: 'fitting-viewer' },
          },
        )
      }

      const chart = await defaults.getBullseyeDefaultChart()
      res.json({ ...loaded.preview, chart })
    },

    compute: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      if (!canPrincipalAccessPhi(p)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'PHI access required',
          'You do not have permission to view clinical measure data.',
        )
        return
      }

      const parsed = computeBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const { patientSlug, audgMeasureSlug, remsMeasureSlug, config } = parsed.data

      if (config != null && !isOperator(p)) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Operator access required',
          'Only platform operators may override bullseye configuration.',
        )
        return
      }

      const loaded = await loadBullseyeMeasureContext(dataSource, {
        orgId: p.effectiveOrgId,
        patientSlug,
        audgMeasureSlug,
        remsMeasureSlug,
      })

      if (!loaded.ok) {
        sendProblem(
          res,
          loaded.status,
          loaded.status === 404 ? PROBLEM_TYPES.notFound : PROBLEM_TYPES.badRequest,
          loaded.title,
          loaded.detail,
        )
        return
      }

      const { measurements, preview } = loaded

      if (measurements == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to extract bullseye measurements',
          'The selected measures do not contain plottable REM data.',
        )
        return
      }

      if (!preview.canCompute) {
        const primary = preview.issues.find((i) => i.severity === 'error') ?? preview.issues[0]
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to compute bullseye score',
          primary?.message ??
            'NAL-NL2 targets and actual REIG are required to compute a bullseye score.',
        )
        return
      }

      const baseChart = await defaults.getBullseyeDefaultChart()
      const payload: BullseyeComputeResponse = computeBullseye({
        measurements,
        configOverrides: config,
        baseChart,
      })
      res.json(payload)
    },
  }
}
