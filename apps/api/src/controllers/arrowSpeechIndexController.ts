import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { z } from 'zod'
import type { ArrowSpeechIndexComputeResponse, ArrowSpeechIndexIssue } from '@quiver/types'

import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { canPrincipalAccessPhi } from '../services/authz/withinOrg'
import { computeArrowSpeechIndex } from '../services/arrowSpeechIndex/asiEngine'
import { loadAsiMeasureContext } from '../services/arrowSpeechIndex/asiComputeLoad'
import { buildAsiPreviewResponse } from '../services/arrowSpeechIndex/asiDiagnostics'
import {
  asiMeasurementsFromEarFreqMaps,
  hasAnyTargetRem,
} from '../services/arrowSpeechIndex/asiSimulator'

const bodySchema = z
  .object({
    patientSlug: z.string().min(1),
    audgMeasureSlug: z.string().min(1),
    remsMeasureSlug: z.string().min(1),
  })
  .strict()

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
  })
  .strict()

export function createArrowSpeechIndexController(dataSource: DataSource): {
  compute: RequestHandler
  simulate: RequestHandler
} {
  return {
    simulate: async (req: Request, res: Response) => {
      if (req.principal == null) return

      const parsed = simulateBodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const measurements = asiMeasurementsFromEarFreqMaps(parsed.data.measurements)
      const preview = buildAsiPreviewResponse({
        measurements,
        stillMissingTargets: !hasAnyTargetRem(parsed.data.measurements),
      })

      if (!preview.canCompute) {
        const primary =
          preview.issues.find((issue) => issue.severity === 'error') ?? preview.issues[0]
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to simulate Arrow Speech Index',
          primary?.message ?? 'An audiogram is required to compute Arrow Speech Index scores.',
        )
        return
      }

      res.json(computeArrowSpeechIndex({ measurements, preview }))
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

      const parsed = bodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const { patientSlug, audgMeasureSlug, remsMeasureSlug } = parsed.data

      const loaded = await loadAsiMeasureContext(dataSource, {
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

      if (!preview.canCompute) {
        const primary =
          preview.issues.find((i: ArrowSpeechIndexIssue) => i.severity === 'error') ??
          preview.issues[0]
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to compute Arrow Speech Index',
          primary?.message ?? 'An audiogram is required to compute Arrow Speech Index scores.',
        )
        return
      }

      const payload: ArrowSpeechIndexComputeResponse = computeArrowSpeechIndex({
        measurements,
        preview,
      })

      res.json(payload)
    },
  }
}
