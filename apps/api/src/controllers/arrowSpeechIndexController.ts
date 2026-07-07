import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import { z } from 'zod'
import type { ArrowSpeechIndexComputeResponse, ArrowSpeechIndexIssue } from '@quiver/types'

import { CdrPatient } from '../entities/CdrPatient'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { computeArrowSpeechIndex } from '../services/arrowSpeechIndex/asiEngine'
import { loadAsiMeasureContext } from '../services/arrowSpeechIndex/asiComputeLoad'

const AUDIT_ACTION_ASI_VIEW = 'ARROW_SPEECH_INDEX_VIEWED'

const bodySchema = z
  .object({
    patientSlug: z.string().min(1),
    audgMeasureSlug: z.string().min(1),
    remsMeasureSlug: z.string().min(1),
  })
  .strict()

async function auditAsiView(
  dataSource: DataSource,
  req: Request,
  patientId: number,
): Promise<void> {
  const p = req.principal
  if (p == null) return

  await recordAuditEvent(
    { dataSource, request: req, principal: p },
    {
      action: AUDIT_ACTION_ASI_VIEW,
      actorUserId: p.userId,
      actorOrgId: p.effectiveOrgId,
      resourceType: 'cdr_patient',
      resourceId: patientId,
      details: {
        surface: 'arrow-speech-index',
      },
    },
  )
}

export function createArrowSpeechIndexController(dataSource: DataSource): {
  compute: RequestHandler
  preview: RequestHandler
} {
  return {
    preview: async (req: Request, res: Response) => {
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

      const parsed = bodySchema.safeParse(req.body)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request body')
        return
      }

      const loaded = await loadAsiMeasureContext(dataSource, {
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
        await auditAsiView(dataSource, req, patient.id)
      }

      res.json(loaded.preview)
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

      const patient = await dataSource.getRepository(CdrPatient).findOne({
        where: { slug: patientSlug, orgId: p.effectiveOrgId },
      })
      if (patient != null) {
        await auditAsiView(dataSource, req, patient.id)
      }

      const payload: ArrowSpeechIndexComputeResponse = computeArrowSpeechIndex({
        measurements,
        preview,
      })

      res.json(payload)
    },
  }
}

export { AUDIT_ACTION_ASI_VIEW }
