import { Router, type Request, type Response } from 'express'
import express from 'express'
import type { NoahEsWebhookService } from '../services/noahEs/NoahEsWebhookService'

const CHALLENGE_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'x-content-type-options': 'nosniff',
  'content-security-policy': "default-src 'none'; sandbox",
} as const

/**
 * Public HIMSA receiver. Mount before express.json().
 * Every path finishes the response. Nothing calls next().
 */
export function createNoahEsWebhookRouter(deps: {
  webhooks: NoahEsWebhookService
  kick: (connectionSlug: string) => void
}): Router {
  const router = Router()

  router.get('/:connectionSlug', (req, res) => {
    void (async () => {
      const challenge = typeof req.query.challenge === 'string' ? req.query.challenge : ''
      const result = await deps.webhooks.challenge({
        ip: req.ip ?? '0.0.0.0',
        connectionSlug: req.params.connectionSlug ?? '',
        challenge,
      })
      if (result.status === 200) {
        res.status(200).set(CHALLENGE_HEADERS).send(result.body)
        return
      }
      res.status(result.status).end()
    })().catch((err: unknown) => {
      finishWebhookError(err, res)
    })
  })

  router.post('/:connectionSlug', express.raw({ type: () => true, limit: '512kb' }), (req, res) => {
    void (async () => {
      const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0)
      const result = await deps.webhooks.receive({
        ip: req.ip ?? '0.0.0.0',
        connectionSlug: req.params.connectionSlug ?? '',
        contentType: req.get('content-type') ?? '',
        rawBody: raw,
        signatureHeader: req.get('x-hub-signature'),
      })
      res.status(result.status).end()
      if (result.status === 200 && result.accepted > 0) {
        deps.kick(req.params.connectionSlug ?? '')
      }
    })().catch((err: unknown) => {
      finishWebhookError(err, res)
    })
  })

  router.use((error: unknown, _req: Request, res: Response, _next: (err?: unknown) => void) => {
    finishWebhookError(error, res)
  })

  router.use((_req, res) => {
    res.status(401).end()
  })

  return router
}

function finishWebhookError(error: unknown, res: Response): void {
  if (res.headersSent) return
  const status = (error as { status?: number }).status
  const type = (error as { type?: string }).type
  if (status === 413 || type === 'entity.too.large') {
    res.status(413).end()
    return
  }
  res.status(503).end()
}
