import type { Request, RequestHandler, Response } from 'express'
import type { DataSource, QueryDeepPartialEntity } from 'typeorm'
import {
  marketingGuestCsvQuerySchema,
  marketingGuestEmailStartRequestSchema,
  marketingGuestGrantSlugSchema,
  marketingGuestVerifyRequestSchema,
} from '@quiver/types'
import type { AuditLog } from '../entities/AuditLog'
import { marketingCsvDisposition } from '../http/contentDisposition'
import { regenerateSession } from '../http/regenerateSession'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import {
  buildAuditLogRowFromHttpRequest,
  insertAppendOnlyAuditLogRow,
} from '../services/audit/AuditLogWriter'
import type { EncryptedFieldService } from '../services/crypto/EncryptedFieldService'
import {
  marketingGuestFromSession,
  snapshotMarketingGuestGrants,
  writeMarketingGuestSession,
} from '../services/guest/guestSession'
import type {
  GuestDownloadAuditFacts,
  GuestDownloadSelection,
} from '../services/marketing/marketingGuestDownload'
import { readMarketingGuestRuns } from '../services/marketing/marketingGuestRuns'
import {
  createMarketingHandoff,
  MarketingGuestSessionError,
  MarketingHandoffError,
  maskMarketingEmail,
} from '../services/marketing/marketingHandoff'
import {
  loadMarketingGrantForSlug,
  sendMarketingEmailOtp,
  startMarketingEmailOtp,
  verifyMarketingEmailOtp,
} from '../services/marketing/marketingGuestOtp'

function sendGuestLinkInvalid(res: Response): void {
  sendProblem(
    res,
    400,
    PROBLEM_TYPES.guestLinkInvalid,
    'Link unavailable',
    'This link is invalid, expired, or no longer available.',
  )
}

function sendGuestRequired(res: Response): void {
  sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Guest session required')
}

function recordBody(body: unknown): Record<string, unknown> | null {
  if (typeof body !== 'object' || body == null || Array.isArray(body)) return null
  return body as Record<string, unknown>
}

function requireMarketingSession(req: Request, res: Response, grantSlug: string | null) {
  if (grantSlug == null) {
    sendGuestRequired(res)
    return null
  }
  const session = marketingGuestFromSession(req.session, grantSlug)
  if (session == null) {
    sendGuestRequired(res)
    return null
  }
  return session
}

async function saveGuestSession(req: Request): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    req.session.save((err) => (err != null ? reject(err) : resolve()))
  })
}

function rejectUnlessMarketingHandoff(err: unknown, res: Response): void {
  if (err instanceof MarketingGuestSessionError) {
    sendGuestRequired(res)
    return
  }
  if (err instanceof MarketingHandoffError) {
    sendGuestLinkInvalid(res)
    return
  }
  throw err
}

function verifiedMarketingSession(req: Request, res: Response) {
  const grantParsed = marketingGuestGrantSlugSchema.safeParse(req.query.grantSlug)
  const session = requireMarketingSession(req, res, grantParsed.success ? grantParsed.data : null)
  if (session == null) return null
  if (session.verifiedAt == null) {
    sendGuestRequired(res)
    return null
  }
  return session
}

function selectionFromQuery(query: Request['query']): GuestDownloadSelection | null {
  const parsed = marketingGuestCsvQuerySchema.safeParse({
    grantSlug: query.grantSlug,
    runSlug: query.runSlug,
    earlierItems: query.earlierItems,
  })
  if (!parsed.success) return null
  const mode = parsed.data.runSlug.length === 0 && !parsed.data.earlierItems ? 'full' : 'runs'
  return { mode, runSlugs: parsed.data.runSlug, earlierItems: parsed.data.earlierItems }
}

function downloadAuditRow(
  req: Request,
  facts: GuestDownloadAuditFacts,
): QueryDeepPartialEntity<AuditLog> {
  const row = buildAuditLogRowFromHttpRequest(req, {
    action: 'marketing_support_list.download',
    actorUserId: null,
    actorOrgId: facts.orgId,
    actorGrantId: null,
    resourceType: 'marketing_support_list_download',
    resourceId: facts.grantId,
    details: {
      grantSlug: facts.grantSlug,
      maskedEmail: facts.maskedEmail,
      mode: facts.mode,
      runSlugs: facts.runSlugs,
      includesEarlierItems: facts.includesEarlierItems,
      rowCount: facts.rowCount,
    },
  })
  row.actorGrantId = null
  row.effectiveOrgId = facts.orgId
  return row
}

async function auditMarketingGuest(
  dataSource: DataSource,
  req: Request,
  ownerOrgId: number,
  action: string,
  resourceId: number,
  details: Record<string, unknown>,
): Promise<void> {
  const row = buildAuditLogRowFromHttpRequest(req, {
    action,
    actorUserId: null,
    actorOrgId: ownerOrgId,
    actorGrantId: null,
    resourceType: 'marketing_support_list_download',
    resourceId,
    details,
  })
  row.actorGrantId = null
  row.effectiveOrgId = ownerOrgId
  await insertAppendOnlyAuditLogRow(dataSource, row)
}

function marketingStart(dataSource: DataSource): RequestHandler {
  return (async (req, res) => {
    const body = recordBody(req.body)
    const grantSlug = typeof body?.grantSlug === 'string' ? body.grantSlug.trim() : ''
    if (grantSlug.length === 0) {
      sendGuestLinkInvalid(res)
      return
    }
    try {
      const { grant, listName } = await loadMarketingGrantForSlug(dataSource, grantSlug)
      const prior = snapshotMarketingGuestGrants(req.session)
      await regenerateSession(req)
      if (prior != null) req.session.marketingGrants = prior
      writeMarketingGuestSession(req.session, {
        grantId: grant.id,
        grantSlug: grant.slug,
        ownerOrgId: grant.orgId,
        verifiedAt: null,
      })
      await saveGuestSession(req)
      res.status(200).json({ grantSlug: grant.slug, listName })
    } catch (err) {
      rejectUnlessMarketingHandoff(err, res)
    }
  }) as RequestHandler
}

function marketingStartEmail(dataSource: DataSource): RequestHandler {
  return (async (req, res) => {
    const body = recordBody(req.body)
    const parsed = marketingGuestEmailStartRequestSchema.safeParse({ grantSlug: body?.grantSlug })
    const session = requireMarketingSession(req, res, parsed.success ? parsed.data.grantSlug : null)
    if (session == null) return
    try {
      const loaded = await loadMarketingGrantForSlug(dataSource, session.grantSlug)
      if (loaded.grant.id !== session.grantId) {
        sendGuestRequired(res)
        return
      }
      const issued = await startMarketingEmailOtp(dataSource, session.grantId)
      try {
        await sendMarketingEmailOtp(loaded.grant.recipientEmail ?? '', issued.code, loaded.listName)
      } catch {
        if (process.env.QUIVER_ENV === 'dev' || process.env.QUIVER_ENV === 'test') {
          res.status(200).json({ attemptId: issued.attemptId, devCode: issued.code })
          return
        }
        sendProblem(res, 503, PROBLEM_TYPES.upstreamError, 'Unable to send verification email')
        return
      }
      res.status(200).json({ attemptId: issued.attemptId })
    } catch (err) {
      rejectUnlessMarketingHandoff(err, res)
    }
  }) as RequestHandler
}

function marketingVerify(dataSource: DataSource): RequestHandler {
  return (async (req, res) => {
    const body = recordBody(req.body)
    const parsed = marketingGuestVerifyRequestSchema.safeParse({
      grantSlug: body?.grantSlug,
      attemptId: typeof body?.attemptId === 'string' ? body.attemptId : '',
      code: typeof body?.code === 'string' ? body.code : '',
    })
    const session = requireMarketingSession(req, res, parsed.success ? parsed.data.grantSlug : null)
    if (session == null || !parsed.success) return
    try {
      const ok = await verifyMarketingEmailOtp(
        dataSource,
        session.grantId,
        parsed.data.attemptId,
        parsed.data.code,
      )
      if (!ok) {
        sendGuestLinkInvalid(res)
        return
      }
      writeMarketingGuestSession(req.session, {
        grantId: session.grantId,
        grantSlug: session.grantSlug,
        ownerOrgId: session.ownerOrgId,
        verifiedAt: new Date(),
      })
      await saveGuestSession(req)
      const { grant } = await loadMarketingGrantForSlug(dataSource, session.grantSlug)
      await auditMarketingGuest(
        dataSource,
        req,
        grant.orgId,
        'marketing_support_list.otp_verified',
        grant.id,
        {
          grantSlug: grant.slug,
          maskedEmail:
            grant.recipientEmail != null ? maskMarketingEmail(grant.recipientEmail) : null,
        },
      )
      res.status(200).json({ verified: true })
    } catch (err) {
      rejectUnlessMarketingHandoff(err, res)
    }
  }) as RequestHandler
}

function marketingReadRuns(dataSource: DataSource): RequestHandler {
  return (async (req, res) => {
    const session = verifiedMarketingSession(req, res)
    if (session == null) return
    try {
      const body = await readMarketingGuestRuns(dataSource, session.grantId, session.grantSlug)
      res.status(200).json(body)
    } catch (err) {
      rejectUnlessMarketingHandoff(err, res)
    }
  }) as RequestHandler
}

function marketingDownloadCsv(
  marketingHandoff: ReturnType<typeof createMarketingHandoff>,
): RequestHandler {
  return (async (req, res) => {
    const session = verifiedMarketingSession(req, res)
    if (session == null) return
    const selection = selectionFromQuery(req.query)
    if (selection == null) {
      sendGuestLinkInvalid(res)
      return
    }
    try {
      const now = new Date()
      const file = await marketingHandoff.downloadGrantCsv(session.grantId, now, {
        sessionGrantSlug: session.grantSlug,
        selection,
        buildAuditRow: (facts) => downloadAuditRow(req, facts),
      })
      sendGuestCsv(res, file, now)
    } catch (err) {
      rejectUnlessMarketingHandoff(err, res)
    }
  }) as RequestHandler
}

function sendGuestCsv(res: Response, file: { filename: string; csv: string }, now: Date): void {
  res.status(200)
  res.setHeader('Content-Type', 'text/csv; charset=utf-8')
  res.setHeader('Content-Disposition', marketingCsvDisposition(file.filename, now))
  res.setHeader('Cache-Control', 'no-store')
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.send(file.csv)
}

export function createMarketingGuestHandlers(dataSource: DataSource): {
  start: RequestHandler
  startEmail: RequestHandler
  verify: RequestHandler
  readRuns: RequestHandler
  downloadCsv: RequestHandler
} {
  const marketingHandoff = createMarketingHandoff(
    dataSource,
    null as unknown as EncryptedFieldService,
  )
  return {
    start: marketingStart(dataSource),
    startEmail: marketingStartEmail(dataSource),
    verify: marketingVerify(dataSource),
    readRuns: marketingReadRuns(dataSource),
    downloadCsv: marketingDownloadCsv(marketingHandoff),
  }
}
