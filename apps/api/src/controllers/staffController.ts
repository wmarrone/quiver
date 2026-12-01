import type { Request, RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  NPI_INVALID_MESSAGE,
  createStaffLicenseRequestSchema,
  patchStaffLicenseRequestSchema,
  patchStaffProfileRequestSchema,
  staffIncludeDeactivatedQuerySchema,
  staffLicenseRenewalsQuerySchema,
  staffListQuerySchema,
} from '@quiver/types'
import {
  PROBLEM_TYPES,
  sendProblem,
  sendProblemResult,
  type ProblemResult,
} from '../middleware/problemJson'
import type { Principal } from '../types/principal'
import {
  buildAuditLogRowFromHttpRequest,
  type AuditLogEvent,
} from '../services/audit/AuditLogWriter'
import { logNonclinicalScopeDenial } from '../services/authz/resolveNonclinicalScope'
import {
  getStaffProviderDetail,
  listStaffLicenseRenewals,
  listStaffProviderLicenses,
  listStaffProviders,
} from '../services/staff/staffLicenseReads'
import {
  createStaffLicense,
  deactivateStaffLicense,
  updateStaffLicense,
} from '../services/staff/staffLicenseService'
import { updateStaffProfile } from '../services/staff/staffProfileService'
import { slugParamResult } from '../util/resourceSlug'
import { parseBody, parseQuery } from '../util/zodBody'

async function sendStaffProblem(
  req: Request,
  res: Response,
  principal: Principal,
  problem: ProblemResult,
): Promise<void> {
  if (problem.scopeDenial) {
    await logNonclinicalScopeDenial(req, principal)
  }
  sendProblemResult(res, problem)
}

function makeAuditRowBuilder(req: Request, principal: Principal) {
  return (event: AuditLogEvent) => buildAuditLogRowFromHttpRequest(req, event, principal)
}

export function createStaffController(dataSource: DataSource): {
  listProviders: RequestHandler
  listRenewals: RequestHandler
  getProvider: RequestHandler
  updateProfile: RequestHandler
  listProviderLicenses: RequestHandler
  createLicense: RequestHandler
  updateLicense: RequestHandler
  deactivateLicense: RequestHandler
} {
  return {
    listProviders: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseQuery(req.query, staffListQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const result = await listStaffProviders(dataSource, p, parsed.value)
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    listRenewals: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const parsed = parseQuery(req.query, staffLicenseRenewalsQuerySchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.message)
        return
      }
      const result = await listStaffLicenseRenewals(dataSource, p, parsed.value)
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    getProvider: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const parsedQuery = parseQuery(req.query, staffIncludeDeactivatedQuerySchema)
      if (!parsedQuery.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsedQuery.message)
        return
      }
      const result = await getStaffProviderDetail(dataSource, p, userSlug.slug, {
        includeDeactivated: parsedQuery.value.includeDeactivated === 'true',
      })
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    updateProfile: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const parsed = parseBody(req.body, patchStaffProfileRequestSchema)
      if (!parsed.ok) {
        const detail = parsed.message.endsWith(NPI_INVALID_MESSAGE)
          ? NPI_INVALID_MESSAGE
          : parsed.message
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', detail)
        return
      }
      const result = await updateStaffProfile(
        dataSource,
        p,
        userSlug.slug,
        parsed.value,
        makeAuditRowBuilder(req, p),
      )
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    listProviderLicenses: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const parsedQuery = parseQuery(req.query, staffIncludeDeactivatedQuerySchema)
      if (!parsedQuery.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsedQuery.message)
        return
      }
      const result = await listStaffProviderLicenses(dataSource, p, userSlug.slug, {
        includeDeactivated: parsedQuery.value.includeDeactivated === 'true',
      })
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    createLicense: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const parsed = parseBody(req.body, createStaffLicenseRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const result = await createStaffLicense(
        dataSource,
        p,
        userSlug.slug,
        parsed.value,
        makeAuditRowBuilder(req, p),
      )
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.status(201).json(result.data)
    },

    updateLicense: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const licenseSlug = slugParamResult(req.params['licenseSlug'], 'License', 'format-or-missing')
      if (licenseSlug.kind === 'problem') {
        sendProblemResult(res, licenseSlug)
        return
      }
      const parsed = parseBody(req.body, patchStaffLicenseRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const result = await updateStaffLicense(
        dataSource,
        p,
        userSlug.slug,
        licenseSlug.slug,
        parsed.value,
        makeAuditRowBuilder(req, p),
      )
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.json(result.data)
    },

    deactivateLicense: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null) return
      const userSlug = slugParamResult(req.params['userSlug'], 'Staff member', 'format-or-missing')
      if (userSlug.kind === 'problem') {
        sendProblemResult(res, userSlug)
        return
      }
      const licenseSlug = slugParamResult(req.params['licenseSlug'], 'License', 'format-or-missing')
      if (licenseSlug.kind === 'problem') {
        sendProblemResult(res, licenseSlug)
        return
      }
      const result = await deactivateStaffLicense(
        dataSource,
        p,
        userSlug.slug,
        licenseSlug.slug,
        makeAuditRowBuilder(req, p),
      )
      if (result.kind === 'problem') {
        await sendStaffProblem(req, res, p, result)
        return
      }
      res.status(204).send()
    },
  }
}
