import type { RequestHandler } from 'express'
import { PLATFORM_ORG_TYPE_CODE, type SunoSidecarClinicResponse } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { resolveSunoSidecarClinic } from '../services/suno/sidecar/resolveClinic'

const MAX_EHR_CLINIC_ID = 128

export function createSunoSidecarClinicController(dataSource: DataSource): {
  clinic: RequestHandler
} {
  return {
    clinic: async (req, res) => {
      const principal = req.principal
      if (principal == null) {
        sendProblem(
          res,
          401,
          PROBLEM_TYPES.authRequired,
          'Authentication required',
          'A valid session is required to access this resource.',
        )
        return
      }
      const raw = typeof req.query.ehrClinicId === 'string' ? req.query.ehrClinicId.trim() : ''
      if (raw.length === 0 || raw.length > MAX_EHR_CLINIC_ID) {
        sendProblem(
          res,
          400,
          PROBLEM_TYPES.badRequest,
          'Clinic id is required',
          'Pass the Suno clinic id as ehrClinicId.',
        )
        return
      }
      const decision = await resolveSunoSidecarClinic(
        dataSource,
        {
          homeOrgId: principal.homeOrgId,
          isAdmin: principal.homeIsAdmin,
          isPlatformAdmin:
            principal.homeIsAdmin === true && principal.homeOrgType === PLATFORM_ORG_TYPE_CODE,
        },
        raw,
      )
      if (decision.kind === 'no_access') {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'No access to this clinic',
          'The signed-in user cannot open an org linked to this clinic.',
        )
        return
      }
      const payload: SunoSidecarClinicResponse = decision
      res.status(200).json(payload)
    },
  }
}
