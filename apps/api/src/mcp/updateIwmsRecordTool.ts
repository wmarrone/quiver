import { UPDATE_IWMS_RECORD_DESCRIPTION } from './iwmsWriteCopy'
import {
  argumentRejectionDetail,
  IWMS_WRITES,
  readRouteData,
  targetPracticeSlug,
  updateIwmsRecordInputSchema,
} from './iwmsWriteCatalog'
import { guardIwmsWriteInput, runIwmsWrite } from './iwmsWriteTool'
import type { McpToolContext, McpToolOutcome } from './mcpToolContract'

export { UPDATE_IWMS_RECORD_DESCRIPTION }

const REJECTED = 'The update arguments were rejected.'

export function rejectUpdateIwmsRecord(
  error: Parameters<typeof argumentRejectionDetail>[0],
): string {
  return argumentRejectionDetail(error, REJECTED)
}

export async function executeUpdateIwmsRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const guarded = guardIwmsWriteInput(ctx)
  if (guarded != null) return guarded
  const parsed = updateIwmsRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: rejectUpdateIwmsRecord(parsed.error) }
  const entry = IWMS_WRITES[parsed.data.resource]
  const update = entry.update
  const slug = parsed.data.slug
  if (update.slug === 'forbidden' && slug != null) {
    return {
      kind: 'invalid',
      detail:
        'Do not send slug for an org_profile update. The profile slug is not an update argument. Read the profile with list_iwms_records.',
    }
  }
  if (update.slug === 'required' && slug == null) {
    return { kind: 'invalid', detail: `${entry.resource} requires a slug.` }
  }
  const route = readRouteData(update.schema, parsed.data.data, REJECTED)
  if (!route.ok) return { kind: 'invalid', detail: route.detail }
  const data = route.data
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
