import type { ZodError } from 'zod'
import {
  bindWriteIdempotency,
  hashIdempotencyData,
} from '../services/assistant/assistantWriteIdempotency'
import { CREATE_IWMS_RECORD_DESCRIPTION, IDEMPOTENCY_KEY_RULE } from './iwmsWriteCopy'
import {
  createIwmsRecordInputSchema,
  IWMS_WRITES,
  parseRouteData,
  targetPracticeSlug,
} from './iwmsWriteCatalog'
import { guardIwmsWriteInput, runIwmsWrite } from './iwmsWriteTool'
import { INTERNAL_TOOL_BODY, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export { CREATE_IWMS_RECORD_DESCRIPTION }

const REJECTED = 'The create arguments were rejected.'

function createRejectionDetail(error: ZodError): string {
  if (error.issues.some((issue) => issue.path[0] === 'idempotencyKey')) return IDEMPOTENCY_KEY_RULE
  return REJECTED
}

export async function executeCreateIwmsRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const guarded = guardIwmsWriteInput(ctx)
  if (guarded != null) return guarded
  const parsed = createIwmsRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: createRejectionDetail(parsed.error) }
  const entry = IWMS_WRITES[parsed.data.resource]
  const data = parseRouteData(entry.create.schema, parsed.data.data)
  if (data == null) return { kind: 'invalid', detail: REJECTED }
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
          dataHash: hashIdempotencyData(data),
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
