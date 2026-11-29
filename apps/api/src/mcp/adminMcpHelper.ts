import { appendAuditEvent } from '../services/audit/AuditLogWriter'
import {
  bindWriteIdempotency,
  hashIdempotencyData,
} from '../services/assistant/assistantWriteIdempotency'
import type { ComposedConfirmedMeta } from './composeRequest'
import {
  composedGet,
  isActiveOrgUnavailable,
  isCrossOrgDenied,
  type ComposedGetResult,
} from './composedGet'
import { composedWrite, type PreComposeGate } from './composedWrite'
import {
  IWMS_WRITE_OUTCOME_UNKNOWN,
  WRITE_REFUSED,
  newMcpCallId,
  writeOutcome,
  type IwmsWriteIdempotency,
  type IwmsWriteResult,
} from './iwmsWriteTool'
import {
  ACTIVE_ORG_UNAVAILABLE_TOOL_BODY,
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  ORG_NOT_MEMBER_RECORD_DETAIL,
  isRecord,
  orgNotMemberReadOnlyToolBody,
  readableDenialSlug,
  type McpAuditDetails,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'
import { projectToolProblem } from './mcpToolProblem'

export function encodeQuery(params: Record<string, string | number | boolean | undefined>): string {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) {
    if (v === undefined) continue
    qs.set(k, String(v))
  }
  const s = qs.toString()
  return s.length > 0 ? `?${s}` : ''
}

/**
 * Shared composed GET helper for operator monitoring, directory, and QVR-176 read tools.
 * Forwards `actingOrgId` and `xOrgContext` unless `omitOrgContext` is true (e.g. `GET /api/orgs/:slug`
 * for deactivated org inspection, AC3).
 */
export async function composeAdminGet(
  ctx: McpToolContext,
  path: string,
  opts?: { omitOrgContext?: boolean; audit?: McpAuditDetails },
): Promise<{ ok: true; result: ComposedGetResult } | { ok: false; outcome: McpToolOutcome }> {
  const res = await composedGet({
    handle: ctx.handle,
    path,
    authorization: ctx.authorization,
    remoteAddress: ctx.remoteAddress,
    actingOrgId: opts?.omitOrgContext === true ? null : ctx.actingOrgId,
    ...(opts?.omitOrgContext !== true && ctx.xOrgContext != null
      ? { xOrgContext: ctx.xOrgContext }
      : {}),
    ...(ctx.timeoutMs != null ? { timeoutMs: ctx.timeoutMs } : {}),
  })
  if (res.status === 401) return { ok: false, outcome: { kind: 'unauthorized' } }
  if (isActiveOrgUnavailable(res.status, res.body) || isCrossOrgDenied(res.status, res.body)) {
    return {
      ok: false,
      outcome: {
        kind: 'denied',
        principal: res.principal,
        ...(isActiveOrgUnavailable(res.status, res.body) ? { unavailable: true } : {}),
        ...(opts?.audit != null ? { audit: opts.audit } : {}),
      },
    }
  }
  if (res.principal == null) {
    return { ok: false, outcome: { kind: 'internal' } }
  }
  if (res.status < 200 || res.status >= 300) {
    return {
      ok: false,
      outcome: {
        kind: 'failed',
        principal: res.principal,
        body: projectToolProblem(res.status, res.body),
        ...(opts?.audit != null ? { audit: opts.audit } : {}),
      },
    }
  }
  return { ok: true, result: res }
}

/**
 * Formats an error body from a composed admin write, preserving R12 `gate` codes
 * (`platform_protected`, `field_not_agent`, `confirm_required`, `allowlist`) and safe problem metadata.
 */
export function projectAdminWriteProblem(status: number, body: unknown): Record<string, unknown> {
  if (!isRecord(body)) return { status, problem: { status } }
  const gate = typeof body.gate === 'string' ? body.gate : undefined
  const detail =
    typeof body.detail === 'string' && body.detail.length <= 240 ? body.detail : undefined
  return {
    status,
    ...(gate != null ? { gate } : {}),
    problem: {
      ...(typeof body.type === 'string' ? { type: body.type } : {}),
      ...(typeof body.title === 'string' ? { title: body.title } : {}),
      status: typeof body.status === 'number' ? body.status : status,
      ...(gate != null ? { gate } : {}),
      ...(detail != null ? { detail } : {}),
    },
  }
}

export type PreparedAdminWrite = {
  tool: string
  resource: string
  writeOp: 'create' | 'update' | 'delete' | 'action' | 'confirm'
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: unknown
  targetSlug?: string
  /** Optional confirmation metadata stamped into entity audit rows (R15). */
  confirmed?: ComposedConfirmedMeta
  /** When true, omits `xOrgContext` / `actingOrgId` (e.g. `PATCH /api/orgs/:slug` reactivate). */
  omitOrgContext?: boolean
  /** Optional mapper transforming a 2xx route response body into a typed projected payload. */
  projectSuccess?: (rawBody: unknown, status: number) => unknown
  /** Optional idempotency key for R9 create operations (AC19). */
  idempotencyKey?: string
}

/**
 * Shared audit-before-write + R12 pre-composition content check + idempotency wrapper
 * for all QVR-171 admin write, confirm, and batch tools.
 */
export async function runAdminWrite(
  ctx: McpToolContext,
  write: PreparedAdminWrite,
): Promise<{
  outcome: McpToolOutcome
  status?: number
  rawBody?: unknown
  gate?: string
}> {
  if (ctx.writeAllowed !== true) {
    return { outcome: { kind: 'result', body: WRITE_REFUSED, isError: true } }
  }
  const mcpCallId = newMcpCallId()
  const audit = ctx.audit
  const bodyStr = write.body !== undefined ? JSON.stringify(write.body) : undefined

  let idempotency: IwmsWriteIdempotency | undefined
  if (write.idempotencyKey != null) {
    if (ctx.writeIdempotency == null || ctx.homeUserId == null) {
      return { outcome: { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true } }
    }
    idempotency = bindWriteIdempotency(ctx.writeIdempotency, {
      userId: ctx.homeUserId,
      key: write.idempotencyKey,
      resource: `admin:${write.resource}`,
      dataHash: hashIdempotencyData(
        { path: write.path, body: write.body ?? null },
        {
          actingOrgId: ctx.effectiveActingOrgId,
          userId: ctx.homeUserId,
          grantId: ctx.grantId ?? 0,
          resource: `admin:${write.resource}`,
        },
      ),
    })
    const claim = await idempotency.claim()
    if (claim.kind === 'replay') {
      return { outcome: { kind: 'result', ...claim.result }, status: 200 }
    }
    if (claim.kind === 'refused') {
      return { outcome: { kind: 'result', ...claim.result }, status: 409 }
    }
  }

  const fields: Record<string, string | number> = {
    mcpTool: write.tool,
    adminResource: write.resource,
    writeOp: write.writeOp,
    mcpCallId,
  }
  const attempt: Record<string, string | number> = {
    ...fields,
    phase: 'attempt',
    ...(write.targetSlug != null ? { targetSlug: write.targetSlug } : {}),
  }
  if (
    audit == null ||
    !(await audit(attempt).then(
      () => true,
      () => false,
    ))
  ) {
    await idempotency?.release()
    return { outcome: { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true } }
  }

  const precheckPrincipal = ctx.outerPrincipal
  const precheck =
    ctx.dataSource != null && precheckPrincipal != null
      ? {
          dataSource: ctx.dataSource,
          principal: precheckPrincipal,
          onRefusal: async (gate: PreComposeGate) => {
            await appendAuditEvent(ctx.dataSource!, {
              action: 'AUTHZ_FORBIDDEN',
              actorUserId: precheckPrincipal.homeUserId,
              actorOrgId: precheckPrincipal.homeOrgId,
              effectiveOrgId: ctx.effectiveActingOrgId,
              resourceType: 'assistant_oauth_grant',
              resourceId: ctx.grantId ?? 0,
              details: { via: 'assistant_bearer', reason: 'write_not_permitted', gate },
              ipAddress: ctx.remoteAddress,
              requestPath: write.path.split('?')[0] ?? write.path,
              requestMethod: write.method,
            })
          },
        }
      : undefined

  let composed: ComposedGetResult | null = null
  try {
    composed = await composedWrite({
      handle: ctx.handle,
      method: write.method,
      path: write.path,
      ...(bodyStr != null ? { body: bodyStr } : {}),
      mcpCallId,
      actingOrgId: write.omitOrgContext === true ? null : ctx.actingOrgId,
      ...(write.omitOrgContext !== true && ctx.xOrgContext != null
        ? { xOrgContext: ctx.xOrgContext }
        : {}),
      ...(write.confirmed != null ? { confirmed: write.confirmed } : {}),
      ...(precheck != null ? { precheck } : {}),
      authorization: ctx.authorization,
      remoteAddress: ctx.remoteAddress,
      ...(ctx.timeoutMs != null ? { timeoutMs: ctx.timeoutMs } : {}),
    })
  } catch {
    composed = null
  }

  if (
    composed != null &&
    (isActiveOrgUnavailable(composed.status, composed.body) ||
      isCrossOrgDenied(composed.status, composed.body))
  ) {
    await audit({ ...fields, phase: 'result', outcome: 'denied', status: composed.status }).catch(
      () => undefined,
    )
    await idempotency?.release()
    const readableSlug = isCrossOrgDenied(composed.status, composed.body)
      ? readableDenialSlug(composed.body)
      : null
    return {
      outcome: {
        kind: 'result',
        body: isActiveOrgUnavailable(composed.status, composed.body)
          ? ACTIVE_ORG_UNAVAILABLE_TOOL_BODY
          : readableSlug != null
            ? orgNotMemberReadOnlyToolBody(readableSlug, ORG_NOT_MEMBER_RECORD_DETAIL)
            : CROSS_ORG_DENIED_TOOL_BODY,
        isError: true,
      },
      status: composed.status,
    }
  }

  const status = composed?.status ?? null
  const out = writeOutcome(status)
  let result: IwmsWriteResult
  if (composed == null || out === 'unknown') {
    result = { body: IWMS_WRITE_OUTCOME_UNKNOWN, isError: true }
  } else if (out === 'ok') {
    const projected =
      write.projectSuccess != null
        ? write.projectSuccess(composed.body, composed.status)
        : composed.body
    result = { body: projected, isError: false }
  } else {
    result = { body: projectAdminWriteProblem(composed.status, composed.body), isError: true }
  }

  await audit({
    ...fields,
    phase: 'result',
    outcome: out,
    ...(status != null ? { status } : {}),
  }).catch(() => undefined)

  if (idempotency != null) {
    try {
      if (out === 'ok' || out === 'unknown') await idempotency.store(result)
      else await idempotency.release()
    } catch {
      // keep result
    }
  }

  if (status === 401) return { outcome: { kind: 'unauthorized' }, status: 401 }
  const gate =
    isRecord(composed?.body) && typeof composed.body.gate === 'string'
      ? composed.body.gate
      : undefined
  return {
    outcome: { kind: 'result', ...result },
    ...(status != null ? { status } : {}),
    ...(composed != null ? { rawBody: composed.body } : {}),
    ...(gate != null ? { gate } : {}),
  }
}
