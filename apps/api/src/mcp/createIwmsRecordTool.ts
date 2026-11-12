import type { ZodError } from 'zod'
import {
  bindWriteIdempotency,
  hashIdempotencyData,
} from '../services/assistant/assistantWriteIdempotency'
import { CREATE_IWMS_RECORD_DESCRIPTION, IDEMPOTENCY_KEY_RULE } from './iwmsWriteCopy'
import {
  argumentRejectionDetail,
  createIwmsRecordInputSchema,
  IWMS_WRITES,
  readRouteData,
  targetPracticeSlug,
} from './iwmsWriteCatalog'
import { guardIwmsWriteInput, runIwmsWrite } from './iwmsWriteTool'
import { INTERNAL_TOOL_BODY, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export { CREATE_IWMS_RECORD_DESCRIPTION }

const REJECTED = 'The create arguments were rejected.'

export function rejectCreateIwmsRecord(error: ZodError): string {
  if (error.issues.some((issue) => issue.path[0] === 'idempotencyKey')) return IDEMPOTENCY_KEY_RULE
  return argumentRejectionDetail(error, REJECTED)
}

export async function executeCreateIwmsRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const guarded = guardIwmsWriteInput(ctx)
  if (guarded != null) return guarded
  const parsed = createIwmsRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: rejectCreateIwmsRecord(parsed.error) }
  const entry = IWMS_WRITES[parsed.data.resource]
  const route = readRouteData(entry.create.schema, parsed.data.data, REJECTED)
  if (!route.ok) return { kind: 'invalid', detail: route.detail }
  const data = route.data
  const key = parsed.data.idempotencyKey
  if (key != null && (ctx.writeIdempotency == null || ctx.homeUserId == null)) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  const practice = targetPracticeSlug(data)
  const idempotency =
    key != null && ctx.writeIdempotency != null && ctx.homeUserId != null
      ? bindWriteIdempotency(ctx.writeIdempotency, {
          userId: ctx.homeUserId,
          key,
          resource: entry.resource,
          dataHash: hashIdempotencyData(data, {
            actingOrgId: ctx.effectiveActingOrgId,
            userId: ctx.homeUserId,
            grantId: ctx.grantId ?? 0,
            resource: entry.resource,
          }),
        })
      : undefined
  return runIwmsWrite(
    ctx,
    {
      tool: 'create_iwms_record',
      resource: entry.resource,
      writeOp: 'create',
      method: 'POST',
      path: entry.create.path,
      body: JSON.stringify(data),
      ...(practice != null ? { targetPracticeSlug: practice } : {}),
    },
    idempotency,
  )
}
