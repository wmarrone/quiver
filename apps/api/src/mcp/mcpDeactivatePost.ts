import type { Request } from 'express'
import type { McpToolAuditLog } from './mcpToolContract'

export const DEACTIVATE_IWMS_RECORD = 'deactivate_iwms_record'

export const EXTRA_DEACTIVATE_BODY = {
  error: 'Only one deactivation is allowed in a call.',
} as const

export type DeactivatePostState = { used: boolean }

/**
 * The first `deactivate_iwms_record` in a POST runs. Each later one is refused
 * before the tool, so it does not claim a token or charge a bucket.
 * `charge` is a write tool that still pays the route's write buckets.
 */
export function deactivatePostDecision(
  state: DeactivatePostState,
  tool: { name: string; writes?: boolean; deferWriteCharge?: boolean } | null,
): 'extra' | 'charge' | 'run' {
  if (tool?.name === DEACTIVATE_IWMS_RECORD) {
    if (state.used) return 'extra'
    state.used = true
    return 'run'
  }
  if (tool?.writes === true && tool.deferWriteCharge !== true) return 'charge'
  return 'run'
}

/** `assistant.mcp` rows a self-audited tool writes on this outer request. Home org only. */
export function toolAuditLog(req: Request): McpToolAuditLog | undefined {
  const principal = req.principal!
  const authn = principal.authn
  if (authn?.method !== 'assistant_bearer') return undefined
  return (details) =>
    req.audit!.log(
      {
        action: 'assistant.mcp',
        resourceType: 'assistant_oauth_grant',
        resourceId: authn.grantId,
        details: {
          ...details,
          authMethod: 'oauth_bearer_assistant',
          oauthClientId: authn.oauthClientId,
          grantSlug: authn.grantSlug,
          effectiveOrgSlug: principal.homeOrgSlug,
        },
      },
      principal,
    )
}

export function writeAllowed(req: Request): boolean {
  const authn = req.principal?.authn
  return authn?.method === 'assistant_bearer' && authn.writeAllowed === true
}

export function assistantGrantId(req: Request): number | undefined {
  const authn = req.principal?.authn
  return authn?.method === 'assistant_bearer' ? authn.grantId : undefined
}
