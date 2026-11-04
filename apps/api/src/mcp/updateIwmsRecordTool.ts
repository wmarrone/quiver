import { UPDATE_IWMS_RECORD_DESCRIPTION } from './iwmsWriteCopy'
import {
  IWMS_WRITES,
  parseRouteData,
  targetPracticeSlug,
  updateIwmsRecordInputSchema,
} from './iwmsWriteCatalog'
import { guardIwmsWriteInput, runIwmsWrite } from './iwmsWriteTool'
import type { McpToolContext, McpToolOutcome } from './mcpToolContract'

export { UPDATE_IWMS_RECORD_DESCRIPTION }

const REJECTED = 'The update arguments were rejected.'

export async function executeUpdateIwmsRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const guarded = guardIwmsWriteInput(ctx)
  if (guarded != null) return guarded
  const parsed = updateIwmsRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: REJECTED }
  const entry = IWMS_WRITES[parsed.data.resource]
  const update = entry.update
  const slug = parsed.data.slug
  if (update.slug === 'forbidden' ? slug != null : slug == null) {
    return { kind: 'invalid', detail: REJECTED }
  }
  const data = parseRouteData(update.schema, parsed.data.data)
  if (data == null) return { kind: 'invalid', detail: REJECTED }
  const practice = targetPracticeSlug(data)
  return runIwmsWrite(ctx, {
    tool: 'update_iwms_record',
    resource: entry.resource,
    writeOp: 'update',
    method: update.method,
    path: update.path(slug),
    body: JSON.stringify(data),
    ...(slug != null ? { targetSlug: slug } : {}),
    ...(practice != null ? { targetPracticeSlug: practice } : {}),
  })
}
