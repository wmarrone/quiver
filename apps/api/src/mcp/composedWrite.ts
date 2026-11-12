import { dispatchComposed, type ComposedGetResult, type Handle } from './composedGet'
import { createComposedRequest } from './composeRequest'

/**
 * One composed POST, PATCH, PUT, or DELETE inside the API process. Never sends
 * `X-Org-Context`: writes run as the user's home org. DELETE sends no body.
 * Any other body is JSON the caller has already validated and capped.
 */
export async function composedWrite(options: {
  handle: Handle
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: string
  mcpCallId: string
  /** Resolved membership id, or null when the tool omitted orgSlug. */
  actingOrgId: number | null
  authorization: string
  remoteAddress: string
  timeoutMs?: number
}): Promise<ComposedGetResult> {
  const composed = createComposedRequest({
    url: options.path,
    method: options.method,
    ...(options.body != null ? { body: options.body } : {}),
    mcpCallId: options.mcpCallId,
    actingOrgId: options.actingOrgId,
    authorization: options.authorization,
    remoteAddress: options.remoteAddress,
  })
  return dispatchComposed(options.handle, composed, options.timeoutMs)
}
