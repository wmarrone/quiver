import type { RequestHandler, Response } from 'express'
import type { DataSource } from 'typeorm'
import {
  ACQUISITION_SELLER_FORBIDDEN_PATCH_KEYS,
  sellerClaimRequestSchema,
  sellerPatchAcquisitionDealRequestSchema,
} from '@quiver/types'
import { getAcqSessionCookieName } from '../config/env'
import { sessionCookieConfig } from '../app'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { AcquisitionInviteInvalidError } from '../services/acquisition/acquisitionDealErrors'
import { createAcquisitionDealService } from '../services/acquisition/acquisitionDealService'
import {
  clearSellerSession,
  writeSellerSession,
} from '../services/acquisition/acquisitionSellerSession'
import { regenerateSession } from '../http/regenerateSession'
import { parseBody } from '../util/zodBody'

function sendInvalid(res: Response): void {
  sendProblem(
    res,
    404,
    PROBLEM_TYPES.notFound,
    'Not found',
    'This link is invalid or no longer available.',
  )
}

function hasForbiddenSellerKey(body: unknown): string | null {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return null
  const rec = body as Record<string, unknown>
  for (const key of ACQUISITION_SELLER_FORBIDDEN_PATCH_KEYS) {
    if (Object.prototype.hasOwnProperty.call(rec, key)) return key
  }
  return null
}

export function createAcquisitionSellerController(dataSource: DataSource): {
  claim: RequestHandler
  getDeal: RequestHandler
  patchDeal: RequestHandler
  logout: RequestHandler
} {
  const service = createAcquisitionDealService(dataSource)

  return {
    claim: async (req, res) => {
      const parsed = parseBody(req.body, sellerClaimRequestSchema)
      if (!parsed.ok) {
        sendInvalid(res)
        return
      }
      try {
        const claimed = await service.claimInvite(parsed.value.token)
        await regenerateSession(req)
        writeSellerSession(req.session, { inviteId: claimed.inviteId, dealId: claimed.dealId })
        res.json(await service.getSellerDeal(claimed.inviteId))
      } catch (err) {
        if (err instanceof AcquisitionInviteInvalidError) {
          sendInvalid(res)
          return
        }
        throw err
      }
    },

    getDeal: async (req, res) => {
      const inviteId = req.session.acqInviteId
      if (inviteId == null) {
        sendInvalid(res)
        return
      }
      try {
        await service.requireLiveInvite(inviteId)
        res.json(await service.getSellerDeal(inviteId))
      } catch (err) {
        if (err instanceof AcquisitionInviteInvalidError) {
          sendInvalid(res)
          return
        }
        throw err
      }
    },

    patchDeal: async (req, res) => {
      const forbidden = hasForbiddenSellerKey(req.body)
      if (forbidden != null) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Forbidden',
          'Sellers can only confirm the practice name and primary contact.',
        )
        return
      }
      const inviteId = req.session.acqInviteId
      if (inviteId == null) {
        sendInvalid(res)
        return
      }
      const parsed = parseBody(req.body, sellerPatchAcquisitionDealRequestSchema)
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      try {
        await service.requireLiveInvite(inviteId)
        const deal = await service.patchSellerDeal(inviteId, parsed.value)
        res.json(deal)
      } catch (err) {
        if (err instanceof AcquisitionInviteInvalidError) {
          sendInvalid(res)
          return
        }
        throw err
      }
    },

    logout: async (req, res) => {
      clearSellerSession(req.session)
      res.clearCookie(getAcqSessionCookieName(), { ...sessionCookieConfig, path: '/' })
      res.status(204).end()
    },
  }
}
