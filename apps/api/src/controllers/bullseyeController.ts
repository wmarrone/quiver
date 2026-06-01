import { z } from 'zod'
import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { In } from 'typeorm'
import type { BullseyeComputeResponse } from '@quiver/types'
import { CdrPatient } from '../entities/CdrPatient'
import { CdrPatientMeasure } from '../entities/CdrPatientMeasure'
import { CdrSourceCapture } from '../entities/CdrSourceCapture'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { computeBullseye } from '../services/bullseye/bullseyeEngine'
import {
  earFreqMapsToMeasurements,
  extractBullseyeMeasurements,
  remsHasTargetGains,
  resolveRemsWithTargetFallback,
  selectedMeasuresLackTargets,
  type RemMeasureRef,
} from '../services/bullseye/bullseyeMeasureExtract'
import { remsDataV1Schema } from '../cdr/adapters/suno/sunoNoahHimsaProjections'
import { noahSessionIdFromCapturePayload } from '../services/bullseye/noahSessionFromCapture'
import { isOperator } from '../services/authz/operatorAccess'
import { BULLSEYE_FREQUENCIES } from '../services/bullseye/bullseyeConfig'

const configSchema = z
  .object({
    rings: z.number().int().min(1).max(10).optional(),
    breakpoints: z.array(z.number()).optional(),
    weights: z.record(z.string(), z.number()).optional(),
  })
  .optional()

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

export function createBullseyeController(dataSource: DataSource): {
  compute: RequestHandler
  simulate: RequestHandler
} {
  return {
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

      const payload: BullseyeComputeResponse = computeBullseye({
        measurements: earFreqMapsToMeasurements(measurements),
        configOverrides: config,
      })
      res.json(payload)
    },

    compute: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return

      if (p.canAccessPhi !== true) {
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

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug: patientSlug, orgId: p.effectiveOrgId },
      })
      if (patient == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Patient not found')
        return
      }

      const measureRepo = dataSource.getRepository(CdrPatientMeasure)
      const audgMeasure = await measureRepo.findOne({
        where: { slug: audgMeasureSlug, patientId: patient.id, orgId: p.effectiveOrgId },
      })
      const remsMeasure = await measureRepo.findOne({
        where: { slug: remsMeasureSlug, patientId: patient.id, orgId: p.effectiveOrgId },
      })

      if (audgMeasure == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Audiogram measure not found')
        return
      }
      if (remsMeasure == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'REM measure not found')
        return
      }
      if (audgMeasure.typeCode !== 'AUDG') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Selected measure is not an audiogram')
        return
      }
      if (remsMeasure.typeCode !== 'REMS') {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Selected measure is not a REM measure')
        return
      }

      const selectedRemMeasures: CdrPatientMeasure[] = [remsMeasure]
      if (remsMeasure.visitId != null) {
        const siblingRems = await measureRepo.find({
          where: {
            patientId: patient.id,
            orgId: p.effectiveOrgId,
            typeCode: 'REMS',
            visitId: remsMeasure.visitId,
          },
        })

        const captureRepo = dataSource.getRepository(CdrSourceCapture)
        const captureIds = [
          remsMeasure.sourceCaptureId,
          ...siblingRems.map((m) => m.sourceCaptureId),
        ].filter((id): id is string => id != null)
        const captures =
          captureIds.length > 0 ? await captureRepo.find({ where: { id: In(captureIds) } }) : []
        const sessionByCaptureId = new Map(
          captures.map((c) => [c.id, noahSessionIdFromCapturePayload(c.rawPayload)]),
        )
        const selectedSessionId =
          remsMeasure.sourceCaptureId != null
            ? (sessionByCaptureId.get(remsMeasure.sourceCaptureId) ?? null)
            : null

        for (const m of siblingRems) {
          if (m.slug === remsMeasure.slug || m.data == null) continue
          if (selectedSessionId != null) {
            const siblingSessionId =
              m.sourceCaptureId != null ? (sessionByCaptureId.get(m.sourceCaptureId) ?? null) : null
            if (siblingSessionId !== selectedSessionId) continue
          }
          selectedRemMeasures.push(m)
        }
      }

      const toMeasureRef = (m: CdrPatientMeasure): RemMeasureRef => ({
        slug: m.slug,
        observedAt: m.observedAt,
        data: m.data,
      })

      const selectedRefs = selectedRemMeasures.map(toMeasureRef)
      let remsDataList: unknown[]
      let targetProvenance: ReturnType<typeof resolveRemsWithTargetFallback>['targetProvenance']

      if (selectedMeasuresLackTargets(selectedRefs)) {
        const allRemMeasures = await measureRepo.find({
          where: {
            patientId: patient.id,
            orgId: p.effectiveOrgId,
            typeCode: 'REMS',
          },
          order: { observedAt: 'DESC' },
        })
        const allRefs = allRemMeasures.filter((m) => m.data != null).map(toMeasureRef)
        const resolved = resolveRemsWithTargetFallback({
          audgObservedAt: audgMeasure.observedAt,
          selectedMeasures: selectedRefs,
          allPatientRemMeasures: allRefs,
        })
        remsDataList = resolved.remsDataList
        targetProvenance = resolved.targetProvenance

        const stillMissingTargets = remsDataList.some((data) => {
          const parsed = remsDataV1Schema.safeParse(data)
          return parsed.success && !remsHasTargetGains(parsed.data)
        })
        if (stillMissingTargets) {
          sendProblem(
            res,
            422,
            PROBLEM_TYPES.badRequest,
            'Unable to extract bullseye measurements',
            'No NAL-NL2 target block at 65 dB SPL was found in the selected or prior REM sessions.',
          )
          return
        }
      } else {
        remsDataList = selectedRefs.map((m) => m.data)
      }

      const measurements = extractBullseyeMeasurements(audgMeasure.data, remsDataList, {
        targetProvenance,
      })
      if (measurements == null) {
        sendProblem(
          res,
          422,
          PROBLEM_TYPES.badRequest,
          'Unable to extract bullseye measurements',
          'The selected measures do not contain plottable audiogram and REM data.',
        )
        return
      }

      const payload: BullseyeComputeResponse = computeBullseye({
        measurements,
        configOverrides: config,
      })
      res.json(payload)
    },
  }
}
