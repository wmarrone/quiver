import type { DataSource } from 'typeorm'
import { PROBLEM_TYPES } from '../middleware/problemJson'
import type { Principal } from '../types/principal'
import { isNeverAgentPath } from './assistantBearerWriteRoutes'
import {
  checkAssistantWriteContent,
  resolveEffectiveOrgForContentCheck,
  type WriteContentGate,
} from './assistantWriteContentCheck'
import { dispatchComposed, type ComposedGetResult, type Handle } from './composedGet'
import { createComposedRequest, type ComposedConfirmedMeta } from './composeRequest'

export type PreComposeGate = WriteContentGate | 'allowlist'

export type PreComposeCheckContext = {
  dataSource: DataSource
  principal: Principal
  /** Optional hook to write `AUTHZ_FORBIDDEN` audit row when refused pre-composition. */
  onRefusal?: (gate: PreComposeGate) => Promise<void>
}

/**
 * One composed POST, PATCH, PUT, or DELETE inside the API process.
 * `xOrgContext` is set only for server-admitted operator acting orgs (R2).
 * `confirmed` is set only after server-side confirm-token redemption (R15).
 * When `precheck` is provided, never-agent and R12 content checks run BEFORE
 * dispatching to Express so disallowed writes never reach route handlers (AC12, AC13).
 */
export async function composedWrite(options: {
  handle: Handle
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: string
  mcpCallId: string
  /** Resolved membership id, or null when the tool omitted orgSlug or used operator context. */
  actingOrgId: number | null
  /** Target org slug when an operator acts via `X-Org-Context` (R2). */
  xOrgContext?: string
  /** Confirmation marker after redeeming a confirm token (R15). */
  confirmed?: ComposedConfirmedMeta | null
  /** Optional pre-composition R12 content check. */
  precheck?: PreComposeCheckContext
  authorization: string
  remoteAddress: string
  timeoutMs?: number
}): Promise<ComposedGetResult> {
  if (options.precheck != null) {
    const qIdx = options.path.indexOf('?')
    const cleanPath = qIdx === -1 ? options.path : options.path.slice(0, qIdx)
    let gate: PreComposeGate | null = null
    if (isNeverAgentPath(cleanPath)) {
      gate = 'allowlist'
    } else {
      let parsedBody: unknown = undefined
      if (options.body != null && options.body.length > 0) {
        try {
          parsedBody = JSON.parse(options.body) as unknown
        } catch {
          parsedBody = undefined
        }
      }
      const eff = await resolveEffectiveOrgForContentCheck(
        options.precheck.dataSource,
        options.precheck.principal,
        options.xOrgContext,
      )
      gate = await checkAssistantWriteContent(options.precheck.dataSource, {
        method: options.method,
        fullPath: cleanPath,
        body: parsedBody,
        effectiveOrgId: eff.effectiveOrgId,
        effectiveOrgType: eff.effectiveOrgType,
        confirmed: options.confirmed != null,
      })
    }
    if (gate != null) {
      if (options.precheck.onRefusal != null) {
        await options.precheck.onRefusal(gate).catch(() => undefined)
      }
      return {
        status: 403,
        body: {
          type: PROBLEM_TYPES.forbidden,
          title: 'Write not permitted',
          status: 403,
          gate,
        },
        principal: options.precheck.principal,
      }
    }
  }

  const composed = createComposedRequest({
    url: options.path,
    method: options.method,
    ...(options.body != null ? { body: options.body } : {}),
    mcpCallId: options.mcpCallId,
    actingOrgId: options.actingOrgId,
    ...(options.xOrgContext != null ? { xOrgContext: options.xOrgContext } : {}),
    ...(options.confirmed != null ? { confirmed: options.confirmed } : {}),
    authorization: options.authorization,
    remoteAddress: options.remoteAddress,
  })
  return dispatchComposed(options.handle, composed, options.timeoutMs)
}
