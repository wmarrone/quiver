import { dispatchComposed, type ComposedGetResult, type Handle } from './composedGet'
import { createComposedRequest } from './composeRequest'

/**
 * One composed POST, PATCH, or PUT inside the API process. Never sends
 * `X-Org-Context`: writes run as the user's home org. The body is JSON the
 * caller has already validated and capped.
 */
export async function composedWrite(options: {
  handle: Handle
  method: 'POST' | 'PATCH' | 'PUT'
  path: string
  body: string
  mcpCallId: string
  authorization: string
  remoteAddress: string
  timeoutMs?: number
}): Promise<ComposedGetResult> {
  const composed = createComposedRequest({
    url: options.path,
    method: options.method,
    body: options.body,
    mcpCallId: options.mcpCallId,
    authorization: options.authorization,
    remoteAddress: options.remoteAddress,
  })
  return dispatchComposed(options.handle, composed, options.timeoutMs)
}
