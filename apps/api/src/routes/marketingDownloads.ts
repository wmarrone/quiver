import rateLimit, { ipKeyGenerator } from 'express-rate-limit'
import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { z } from 'zod'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import { MARKETING_AUDIT_ACTIONS } from '../audit/marketingAuditActions'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import { createMarketingHandoff, MarketingHandoffError } from '../services/marketing/marketingHandoff'
import { TypeOrmRateLimitStore } from '../services/rateLimit/TypeOrmRateLimitStore'
import type { AuditLogWriter } from '../services/audit/AuditLogWriter'
import type { Request } from 'express'

const bodySchema = z.object({ token: z.string().min(20).max(200) }).strict()

export function createMarketingDownloadsRouter(
  dataSource: DataSource,
  encryptedFields: EncryptedFieldService,
): ReturnType<typeof Router> {
  const r = Router()
  const handoff = createMarketingHandoff(dataSource, encryptedFields)
  const limit = rateLimit({
    windowMs: 60_000,
    max: 30,
    standardHeaders: true,
    legacyHeaders: false,
    store: new TypeOrmRateLimitStore(dataSource),
    keyGenerator: (req) => `marketing-download:${ipKeyGenerator(req.ip ?? '0.0.0.0')}`,
    handler: (_req, res) => {
      sendProblem(res, 429, PROBLEM_TYPES.badRequest, 'Too many download attempts')
    },
  })

  r.post('/redeem', limit, async (req, res) => {
    const parsed = bodySchema.safeParse(req.body)
    if (!parsed.success) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid request')
      return
    }
    try {
      const file = await handoff.redeemDownload(parsed.data.token)
      const audit = (req as Request & { audit?: AuditLogWriter }).audit
      if (audit != null) {
        await audit.log(
          {
            action: MARKETING_AUDIT_ACTIONS.downloadRedeem,
            resourceType: 'marketing_support_list_download',
            resourceId: file.grantId,
            actorUserId: null,
            actorOrgId: file.orgId,
            details: { grantSlug: file.grantSlug, rowCount: file.rowCount },
          },
          null,
        )
      }
      res.status(200)
      res.setHeader('Content-Type', 'text/csv; charset=utf-8')
      res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`)
      res.setHeader('Cache-Control', 'no-store')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.send(file.csv)
    } catch (err) {
      if (err instanceof MarketingHandoffError) {
        sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Download link is not valid')
        return
      }
      throw err
    }
  })

  return r
}
