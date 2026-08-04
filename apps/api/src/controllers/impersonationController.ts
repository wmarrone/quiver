import type { Request, RequestHandler, Response } from 'express'
import { IsNull, type DataSource } from 'typeorm'
import { z } from 'zod'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { Org } from '../entities/Org'
import { User } from '../entities/User'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { recordAuditEvent } from '../services/audit/recordAuditEvent'
import { isOperator, isPlatformHomeAdmin } from '../services/authz/operatorAccess'
import type { Principal } from '../types/principal'
import { parseBody } from '../util/zodBody'

const postBodySchema = z.object({ userId: z.number().int().positive() }).strict()

const candidatesQuerySchema = z
  .object({
    orgSlug: z.string().min(1).max(128),
    q: z.string().max(200).optional(),
  })
  .strict()

/** Escape MySQL LIKE wildcards so user-supplied input matches literally. */
function escapeLike(input: string): string {
  return input.replace(/[\\%_]/g, (c) => `\\${c}`)
}

function saveSession(req: Request): Promise<void> {
  return new Promise((resolve, reject) => {
    req.session.save((err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

export function createImpersonationController(dataSource: DataSource): {
  listCandidates: RequestHandler
  start: RequestHandler
  stop: RequestHandler
} {
  return {
    listCandidates: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null || !isOperator(p)) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden')
        return
      }
      const parsed = candidatesQuerySchema.safeParse(req.query)
      if (!parsed.success) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid query', parsed.error.message)
        return
      }
      const { orgSlug, q } = parsed.data
      const org = await dataSource.getRepository(Org).findOne({
        where: { slug: orgSlug, deactivatedAt: IsNull() },
      })
      if (org == null) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Organization not found')
        return
      }
      const qb = dataSource
        .getRepository(User)
        .createQueryBuilder('u')
        .where('u.org_id = :orgId', { orgId: org.id })
        .andWhere('u.deactivated_at IS NULL')
        .orderBy('u.email', 'ASC')
        .take(100)
      const term = q?.trim() ?? ''
      if (term.length > 0) {
        qb.andWhere("u.email LIKE :q ESCAPE '\\\\'", { q: `%${escapeLike(term)}%` })
      }
      const rows = await qb.getMany()
      res.json({
        users: rows.map((u) => ({
          id: u.id,
          email: u.email,
          firstName: u.firstName,
          lastName: u.lastName,
          isAdmin: u.isAdmin,
          isProvider: u.isProvider,
        })),
      })
    },

    start: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null || !isOperator(p)) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden')
        return
      }
      const parsed = parseBody(req.body, postBodySchema, {})
      if (!parsed.ok) {
        sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request', parsed.message)
        return
      }
      const { userId } = parsed.value
      const target = await dataSource.getRepository(User).findOne({
        where: { id: userId },
        relations: ['org'],
      })
      if (
        target == null ||
        target.deactivatedAt != null ||
        target.org == null ||
        target.org.deactivatedAt != null
      ) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'User not found')
        return
      }
      if (target.org.type === PLATFORM_ORG_TYPE_CODE && target.isAdmin) {
        sendProblem(
          res,
          403,
          PROBLEM_TYPES.forbidden,
          'Cannot impersonate a platform administrator',
        )
        return
      }
      const session = req.session as { actingAsUserId?: number; activeOrgId?: number }
      session.actingAsUserId = userId
      // Start each act-as session on the target's default org (not a prior hat).
      delete session.activeOrgId
      await saveSession(req)
      await recordAuditEvent(
        { dataSource, request: req, principal: p as Principal },
        {
          action: 'IMPERSONATION_STARTED',
          resourceType: 'user',
          resourceId: userId,
          actingAsUserId: userId,
          details: { targetUserId: userId, targetOrgId: target.orgId },
        },
      )
      res.status(204).end()
    },

    stop: async (req: Request, res: Response) => {
      const p = req.principal
      if (p == null || !isPlatformHomeAdmin(p)) {
        sendProblem(res, 403, PROBLEM_TYPES.forbidden, 'Forbidden')
        return
      }
      const had = (req.session as { actingAsUserId?: number }).actingAsUserId
      delete (req.session as { actingAsUserId?: number }).actingAsUserId
      await saveSession(req)
      if (had != null) {
        await recordAuditEvent(
          { dataSource, request: req, principal: p as Principal },
          {
            action: 'IMPERSONATION_STOPPED',
            resourceType: 'user',
            resourceId: had,
            actingAsUserId: had,
            details: { targetUserId: had },
          },
        )
      }
      res.status(204).end()
    },
  }
}
