import { Router } from 'express'
import { PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import type { DataSource } from 'typeorm'
import { getApiPublicBaseUrl, getAssistantOauthRedirectAllowlist } from '../config/env'
import { User } from '../entities/User'
import { PROBLEM_TYPES, sendProblem } from '../middleware/problemJson'
import type { AssistantGrantService } from '../services/assistant/AssistantGrantService'
import { assistantConnectorsFrom } from '../services/assistant/assistantConnectors'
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
    const [grant, home, operatorEnabled] = await Promise.all([
      deps.grants.findForUser(userId, deps.oauthClientId),
      deps.dataSource.getRepository(User).findOne({ where: { id: userId }, relations: ['org'] }),
      typeof deps.platformSettings.getAssistantMcpOperator === 'function'
        ? deps.platformSettings.getAssistantMcpOperator().catch(() => false)
        : Promise.resolve(false),
    ])
    const active = grant?.status === 'active'
    const status = grant == null ? 'none' : active ? 'connected' : 'revoked'
    res.json({
      enabled: true,
      status,
      slug: grant?.slug ?? null,
      connectedAt: grant?.connectedAt.toISOString() ?? null,
      connectedVia: !active ? null : grant.connectorRefreshHash != null ? 'assistant' : 'settings',
      canConnect: home != null && (home.org?.type !== PLATFORM_ORG_TYPE_CODE || operatorEnabled),
      mcpUrl: `${getApiPublicBaseUrl()}/mcp`,
      connectors: assistantConnectorsFrom(getAssistantOauthRedirectAllowlist()),
      accessLevel: grant == null ? null : grant.scopeLevel === 'read_write' ? 'read_write' : 'read',
    })
  })
  r.post('/assistant-grant/scope', async (req, res) => {
    const enabled = await deps.platformSettings.getAssistantMcp()
    if (!enabled) {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    const principal = req.principal
    if (principal == null || principal.authn?.method === 'assistant_bearer') {
      sendProblem(res, 401, PROBLEM_TYPES.authRequired, 'Authentication required')
      return
    }
    if (!readOnlyScopeBody(req.body)) {
      sendProblem(res, 400, PROBLEM_TYPES.badRequest, 'Invalid scope')
      return
    }
    const result = await deps.grants.downgradeToRead(
      principal.homeUserId,
      deps.oauthClientId,
      principal.homeOrgId,
      auditWriterFromRequest(req),
    )
    if (result === 'missing') {
      sendProblem(res, 404, PROBLEM_TYPES.notFound, 'Not found')
      return
    }
    res.status(204).end()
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

/** `{ level: 'read' }` only. Any other body is refused, including a write upgrade. */
function readOnlyScopeBody(body: unknown): boolean {
  if (body == null || typeof body !== 'object' || Array.isArray(body)) return false
  const record = body as Record<string, unknown>
  const keys = Object.keys(record)
  return keys.length === 1 && record.level === 'read'
}
