import type { IncomingMessage, ServerResponse } from 'node:http'
import { ACTIVE_ORG_UNAVAILABLE } from '@quiver/types'
import type { Principal } from '../types/principal'
import { createComposedRequest, type ComposedCall } from './composeRequest'

export type Handle = (
  req: IncomingMessage,
  res: ServerResponse,
  next?: (err?: unknown) => void,
) => void

const DEFAULT_COMPOSE_TIMEOUT_MS = 8_000

export type ComposedGetResult = {
  status: number
  body: unknown
  /**
   * Principal on the composed request after the inner stack finishes.
   * Org-context has already bound `effectiveOrgId` from `X-Org-Context`.
   */
  principal: Principal | null
}

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('compose timeout')), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err: unknown) => {
        clearTimeout(timer)
        reject(err instanceof Error ? err : new Error('compose failed'))
      },
    )
  })
}

function problemType(status: number, body: unknown): string | null {
  if (status !== 403 || body == null || typeof body !== 'object' || Array.isArray(body)) {
    return null
  }
  const type = (body as { type?: unknown }).type
  return typeof type === 'string' ? type : null
}

export function isCrossOrgDenied(status: number, body: unknown): boolean {
  return problemType(status, body) === '/problems/cross-org-denied'
}

/** Membership that was valid for this request is gone. Distinct from a cross-org refusal. */
export function isActiveOrgUnavailable(status: number, body: unknown): boolean {
  return problemType(status, body) === ACTIVE_ORG_UNAVAILABLE
}

/**
 * One allowlisted GET inside the API process. The caller chooses the path
 * and, when switching, the `X-Org-Context` value. This helper never reads
 * the outer `/mcp` headers.
 */
export async function composedGet(options: {
  handle: Handle
  path: string
  authorization: string
  remoteAddress: string
  /** Resolved membership id, or null when the tool omitted orgSlug. */
  actingOrgId: number | null
  xOrgContext?: string
  timeoutMs?: number
}): Promise<ComposedGetResult> {
  const composed = createComposedRequest({
    url: options.path,
    authorization: options.authorization,
    remoteAddress: options.remoteAddress,
    actingOrgId: options.actingOrgId,
    ...(options.xOrgContext != null ? { xOrgContext: options.xOrgContext } : {}),
  })
  return dispatchComposed(options.handle, composed, options.timeoutMs)
}

/** Runs one composed request through the app and waits for its response, with the shared timeout. */
export async function dispatchComposed(
  handle: Handle,
  composed: ComposedCall,
  timeoutMs: number | undefined,
): Promise<ComposedGetResult> {
  try {
    handle(composed.req, composed.res, () => undefined)
  } catch (err) {
    throw err instanceof Error ? err : new Error('compose failed')
  }
  try {
    const result = await withTimeout(composed.done, timeoutMs ?? DEFAULT_COMPOSE_TIMEOUT_MS)
    return { ...result, principal: composed.req.principal ?? null }
  } catch (err) {
    composed.res.destroy()
    throw err instanceof Error ? err : new Error('compose failed')
  }
}
