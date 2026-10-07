import { Router } from 'express'
import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { AssistantGrantService } from '../services/assistant/AssistantGrantService'
import { auditWriterFromRequest } from '../services/assistant/assistantRuntime'
import type { PlatformSettingsService } from '../services/platformSettings/PlatformSettingsService'

export function createAssistantGrantRouter(deps: {
  dataSource: DataSource
  grants: AssistantGrantService
  platformSettings: PlatformSettingsService
  oauthClientId: string
}): Router {
  const r = Router()
  r.get('/assistant-grant', async (req, res) => {
    const enabled = await deps.platformSettings.getAssistantMcp()
    if (!enabled) {
      res.json({ enabled: false })
      return
    }
    const userId = req.principal?.homeUserId
    if (userId == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    const grant = await deps.grants.findForUser(userId, deps.oauthClientId)
    const status = grant == null ? 'none' : grant.status === 'active' ? 'connected' : 'revoked'
    res.json({
      enabled: true,
      status,
      slug: grant?.slug ?? null,
      connectedAt: grant?.connectedAt.toISOString() ?? null,
    })
  })
  r.post('/assistant-grant/disconnect', async (req, res) => {
    const enabled = await deps.platformSettings.getAssistantMcp()
    if (!enabled) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const principal = req.principal
    if (principal == null) {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    await deps.grants.disconnect(
      principal.homeUserId,
      deps.oauthClientId,
      principal.homeOrgId,
      auditWriterFromRequest(req),
    )
    res.status(204).end()
  })
  return r
}
