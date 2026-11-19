import { orgSlugField } from '@quiver/types'
import { z, type ZodError } from 'zod'
import {
  bindWriteIdempotency,
  hashIdempotencyData,
} from '../services/assistant/assistantWriteIdempotency'
import { IDEMPOTENCY_KEY_RULE } from './iwmsWriteCopy'
import { guardIwmsWriteInput, runIwmsWrite } from './iwmsWriteTool'
import { INTERNAL_TOOL_BODY, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export const CONFIRM_DOCUMENT_DESCRIPTION =
  'Confirm a document upload after the file has been posted to the upload credential. One credential is issued per create. A failed upload needs a new document. A replay does not mint another credential.'

const SLUG = z.string().regex(/^[A-Za-z0-9]{1,24}$/, 'slug must be 1-24 alphanumeric characters')

export const confirmDocumentInputSchema = z
  .object({
    orgSlug: orgSlugField.optional(),
    slug: SLUG,
    idempotencyKey: z
      .string()
      .regex(/^[A-Za-z0-9]{1,64}$/, 'idempotencyKey must be 1-64 alphanumeric characters')
      .optional(),
  })
  .strict()

export function rejectConfirmDocument(error: ZodError): string {
  if (error.issues.some((issue) => issue.path[0] === 'idempotencyKey')) return IDEMPOTENCY_KEY_RULE
  return 'The confirm arguments were rejected.'
}

export async function executeConfirmDocument(ctx: McpToolContext): Promise<McpToolOutcome> {
  const guarded = guardIwmsWriteInput(ctx)
  if (guarded != null) return guarded
  const parsed = confirmDocumentInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: rejectConfirmDocument(parsed.error) }
  const key = parsed.data.idempotencyKey
  if (key != null && (ctx.writeIdempotency == null || ctx.homeUserId == null)) {
    return { kind: 'result', body: INTERNAL_TOOL_BODY, isError: true }
  }
  const idempotency =
    key != null && ctx.writeIdempotency != null && ctx.homeUserId != null
      ? bindWriteIdempotency(ctx.writeIdempotency, {
          userId: ctx.homeUserId,
          key,
          resource: 'document',
          dataHash: hashIdempotencyData(
            { slug: parsed.data.slug },
            {
              actingOrgId: ctx.effectiveActingOrgId,
              userId: ctx.homeUserId,
              grantId: ctx.grantId ?? 0,
              resource: 'document-confirm',
            },
          ),
        })
      : undefined
  return runIwmsWrite(
    ctx,
    {
      tool: 'confirm_document',
      resource: 'document',
      writeOp: 'confirm',
      method: 'POST',
      path: `/api/documents/${parsed.data.slug}/confirm`,
      body: '{}',
    },
    idempotency,
  )
}
