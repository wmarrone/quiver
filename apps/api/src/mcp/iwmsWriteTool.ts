import { randomBytes } from 'node:crypto'
import type { ComposedConfirmedMeta } from './composeRequest'
import { composedWrite } from './composedWrite'
import { isActiveOrgUnavailable, isCrossOrgDenied, type ComposedGetResult } from './composedGet'
import { IWMS_WRITE_DATA_CAP_BYTES } from './iwmsWriteCatalog'
import { isIwmsUpdateResource, redactIwmsBody, WRITE_RESPONSE_RESOURCE } from './iwmsRedaction'
import {
  ACTIVE_ORG_UNAVAILABLE_TOOL_BODY,
  CROSS_ORG_DENIED_TOOL_BODY,
  INTERNAL_TOOL_BODY,
  isRecord,
  ORG_NOT_MEMBER_RECORD_DETAIL,
  orgNotMemberReadOnlyToolBody,
  readableDenialSlug,
  type McpToolContext,
  type McpToolOutcome,
} from './mcpToolContract'

export type IwmsWriteOp = 'create' | 'update' | 'deactivate' | 'confirm'

/** A write whose input the tool has already capped and parsed with the route schema. */
export type PreparedIwmsWrite = {
  tool: string
  resource: string
  writeOp: IwmsWriteOp
  method: 'POST' | 'PATCH' | 'PUT' | 'DELETE'
  path: string
  body?: string
  targetSlug?: string
  targetPracticeSlug?: string
  confirmed?: ComposedConfirmedMeta
}

export type IwmsWriteResult = { body: unknown; isError: boolean }

export type IwmsWriteOutcome = 'ok' | 'denied' | 'invalid' | 'unknown'

export const WRITE_REFUSED = {
  error: 'This connection cannot make changes.',
} as const

/** Shared by create and update. Refuses a read-only caller and a data payload over 16 KB. */
export function guardIwmsWriteInput(ctx: McpToolContext): McpToolOutcome | null {
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  if (dataOverCap(ctx.input)) {
    return { kind: 'invalid', detail: 'data is larger than 16 KB' }
  }
  return null
}

function dataOverCap(input: unknown): boolean {
  if (!isRecord(input) || !('data' in input)) return false
  try {
    const text = JSON.stringify(input.data)
    if (typeof text !== 'string') return false
    return Buffer.byteLength(text) > IWMS_WRITE_DATA_CAP_BYTES
  } catch {
    return true
  }
}

/**
 * The idempotency key a create claimed. `refused` carries the in-progress or
 * mismatch result. Every call that reaches compose ends in `store` or `release`.
 */
export type IwmsWriteIdempotency = {
  claim: () => Promise<
    | { kind: 'claimed' }
    | { kind: 'replay'; result: IwmsWriteResult }
    | { kind: 'refused'; result: IwmsWriteResult }
  >
  store: (result: IwmsWriteResult) => Promise<void>
  release: () => Promise<void>
}

/** A 5xx, timeout or throw. The write may have committed, so no route body is returned. */
export const IWMS_WRITE_OUTCOME_UNKNOWN = {
  error: 'The change may or may not have been saved. Read the record before trying again.',
} as const

export function newMcpCallId(): string {
  return randomBytes(8).toString('hex')
}

export function writeOutcome(status: number | null): IwmsWriteOutcome {
  if (status == null) return 'unknown'
  if (status >= 200 && status < 300) return 'ok'
  if (status === 401 || status === 403) return 'denied'
  if (status >= 400 && status < 500) return 'invalid'
  return 'unknown'
}

/** Fixed route instructions the agent may see. Any other detail, including one that adds a slug or other value, stays off the result. */
const OWNER_PRACTICE_DETAILS = new Set<string>([
  'Location tags must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
  'Locations must be owned by a practice (set ownerPracticeSlug when operating as a Network)',
  'Operating units must be owned by a practice, or by a practice-group Network (omit ownerPracticeSlug)',
  'location and practice scope require a practice owner (set ownerPracticeSlug when operating as a Network)',
  'ownerPracticeSlug must refer to a practice organization',
  'ownerPracticeSlug is required when operating as a Network that is not a practice group',
])

/** Fixed rent-step sentences. They name no amount, date, or slug. */
const RENT_STEP_DETAILS = new Set<string>([
  "Remove the rent steps before changing this contract's type",
  "Remove the rent steps before changing this contract's billing frequency or amount",
  'Set the billing frequency to Monthly, Quarterly or Annual and enter a base rent greater than 0 before adding rent steps.',
  'Two active rent steps cannot share an effective date.',
  'slug is not allowed when creating a rent step',
  'That rent step does not belong to this contract.',
])

function problemFields(body: unknown, status: number) {
  if (!isRecord(body)) return { status }
  const visibleDetail =
    typeof body.detail === 'string' &&
    (OWNER_PRACTICE_DETAILS.has(body.detail) || RENT_STEP_DETAILS.has(body.detail))
      ? body.detail
      : undefined
  return {
    ...(typeof body.type === 'string' ? { type: body.type } : {}),
    ...(typeof body.title === 'string' ? { title: body.title } : {}),
    status: typeof body.status === 'number' ? body.status : status,
    ...(visibleDetail != null ? { detail: visibleDetail } : {}),
  }
}

function toolResultFor(
  outcome: IwmsWriteOutcome,
  composed: ComposedGetResult | null,
): IwmsWriteResult {
  if (composed == null || outcome === 'unknown') {
    return { body: IWMS_WRITE_OUTCOME_UNKNOWN, isError: true }
  }
  if (outcome === 'ok') return { body: { body: composed.body }, isError: false }
  return {
    body: { status: composed.status, problem: problemFields(composed.body, composed.status) },
    isError: true,
  }
}

function logLeg(event: string, mcpCallId: string): void {
  console.error(JSON.stringify({ event, mcpCallId }))
}

function isOutcomeUnknown(result: IwmsWriteResult): boolean {
  return (
    result.isError &&
    isRecord(result.body) &&
    result.body.error === IWMS_WRITE_OUTCOME_UNKNOWN.error &&
    Object.keys(result.body).length === 1
  )
}

function revealWriteBody(
  write: PreparedIwmsWrite,
  composed: ComposedGetResult | null,
  outcome: string,
): ComposedGetResult | null {
  if (composed == null || outcome !== 'ok' || !isIwmsUpdateResource(write.resource)) return composed
  if (write.resource === 'document' && write.writeOp === 'create' && isRecord(composed.body)) {
    return {
      ...composed,
      body: {
        document: redactIwmsBody(composed.body.document, 'document'),
        upload: composed.body.upload,
      },
    }
  }
  return {
    ...composed,
    body: redactIwmsBody(composed.body, WRITE_RESPONSE_RESOURCE[write.resource]),
  }
}

function omitStoredUpload(result: IwmsWriteResult): IwmsWriteResult {
  if (!isRecord(result.body) || !isRecord(result.body.body)) return result
  if (!('upload' in result.body.body)) return result
  const inner = { ...result.body.body }
  delete inner.upload
  return { ...result, body: { ...result.body, body: inner } }
}

/** Replay redacts the inner route record only. Refusals never reach this function. */
export function redactReplayResult(resource: string, result: IwmsWriteResult): IwmsWriteResult {
  if (isOutcomeUnknown(result)) return { body: IWMS_WRITE_OUTCOME_UNKNOWN, isError: true }
  if (result.isError || !isIwmsUpdateResource(resource) || !isRecord(result.body)) return result
  if (!('body' in result.body)) return result
  if (resource === 'document' && isRecord(result.body.body) && 'document' in result.body.body) {
    return result
  }
  const redacted = redactIwmsBody(result.body.body, WRITE_RESPONSE_RESOURCE[resource])
  const envelope: { body: unknown; created?: unknown } = { body: redacted }
  if ('created' in result.body) envelope.created = result.body.created
  return { body: envelope, isError: false }
}

/**
 * Audit before write. The attempt row must land before compose; if it does
 * not, nothing is composed. The result row is written for every compose,
 * including a throw. Neither row holds field values.
 */
export async function runIwmsWrite(
  ctx: McpToolContext,
  write: PreparedIwmsWrite,
  idempotency?: IwmsWriteIdempotency,
): Promise<McpToolOutcome> {
  const mcpCallId = newMcpCallId()
  const audit = ctx.audit
  if (idempotency != null) {
    const claim = await idempotency.claim()
    if (claim.kind === 'replay') {
      return { kind: 'result', ...redactReplayResult(write.resource, claim.result) }
    }
    if (claim.kind === 'refused') return { kind: 'result', ...claim.result }
  }
  const fields = {
    mcpTool: write.tool,
    iwmsResource: write.resource,
    writeOp: write.writeOp,
    mcpCallId,
  }
  const attempt = {
    ...fields,
    phase: 'attempt',
    ...(write.targetSlug != null ? { targetSlug: write.targetSlug } : {}),
    ...(write.targetPracticeSlug != null ? { targetPracticeSlug: write.targetPracticeSlug } : {}),
  }
  if (
    audit == null ||
    !(await audit(attempt).then(
      () => true,
      () => false,
    ))
  ) {
    await idempotency?.release()
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  let composed: ComposedGetResult | null = null
  try {
    composed = await composedWrite({
      handle: ctx.handle,
      method: write.method,
      path: write.path,
      ...(write.body != null ? { body: write.body } : {}),
      mcpCallId,
      actingOrgId: ctx.actingOrgId,
      ...(ctx.xOrgContext != null ? { xOrgContext: ctx.xOrgContext } : {}),
      ...(write.confirmed != null ? { confirmed: write.confirmed } : {}),
      authorization: ctx.authorization,
      remoteAddress: ctx.remoteAddress,
      ...(ctx.timeoutMs != null ? { timeoutMs: ctx.timeoutMs } : {}),
      ...(ctx.dataSource != null && ctx.outerPrincipal != null
        ? {
            precheck: {
              dataSource: ctx.dataSource,
              principal: ctx.outerPrincipal,
            },
          }
        : {}),
    })
  } catch {
    composed = null
  }
  if (
    composed != null &&
    (isActiveOrgUnavailable(composed.status, composed.body) ||
      isCrossOrgDenied(composed.status, composed.body))
  ) {
    try {
      await audit({ ...fields, phase: 'result', outcome: 'denied', status: composed.status })
    } catch {
      logLeg('assistant_write_result_audit_failed', mcpCallId)
    }
    await idempotency?.release()
    const readableSlug = isCrossOrgDenied(composed.status, composed.body)
      ? readableDenialSlug(composed.body)
      : null
    return {
      kind: 'result',
      body: isActiveOrgUnavailable(composed.status, composed.body)
        ? ACTIVE_ORG_UNAVAILABLE_TOOL_BODY
        : readableSlug != null
          ? orgNotMemberReadOnlyToolBody(readableSlug, ORG_NOT_MEMBER_RECORD_DETAIL)
          : CROSS_ORG_DENIED_TOOL_BODY,
      isError: true,
    }
  }
  const status = composed?.status ?? null
  const outcome = writeOutcome(status)
  const revealed = revealWriteBody(write, composed, outcome)
  const result = toolResultFor(outcome, revealed)
  if (outcome === 'ok' && status === 201 && write.resource === 'org_profile') {
    result.body = { ...(result.body as { body: unknown }), created: true }
  }
  try {
    await audit({ ...fields, phase: 'result', outcome, ...(status != null ? { status } : {}) })
  } catch {
    logLeg('assistant_write_result_audit_failed', mcpCallId)
  }
  if (idempotency != null) {
    try {
      if (outcome === 'ok' || outcome === 'unknown')
        await idempotency.store(omitStoredUpload(result))
      else await idempotency.release()
    } catch {
      logLeg('assistant_write_idempotency_failed', mcpCallId)
    }
  }
  if (status === 401) return { kind: 'unauthorized' }
  return { kind: 'result', ...result }
}
