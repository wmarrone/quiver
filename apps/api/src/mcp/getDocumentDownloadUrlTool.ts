import { orgSlugField } from '@quiver/types'
import { z } from 'zod'
import { composedGet, isActiveOrgUnavailable, isCrossOrgDenied } from './composedGet'
import { projectToolProblem } from './mcpToolProblem'
import { type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export const GET_DOCUMENT_DOWNLOAD_URL_DESCRIPTION =
  'Get a short-lived download link for one stored operational document the signed-in user can already see. The link is an attachment for the confirmed version. Fetch the bytes from that link. File bytes are not returned by this tool.'

const SLUG = z.string().regex(/^[A-Za-z0-9]{1,24}$/, 'slug must be 1-24 alphanumeric characters')

export const getDocumentDownloadUrlInputSchema = z
  .object({
    orgSlug: orgSlugField.optional(),
    slug: SLUG,
  })
  .strict()

export async function executeGetDocumentDownloadUrl(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = getDocumentDownloadUrlInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) return { kind: 'invalid', detail: 'The download arguments were rejected.' }
  const result = await composedGet({
    handle: ctx.handle,
    path: `/api/documents/${parsed.data.slug}/download-url`,
    authorization: ctx.authorization,
    remoteAddress: ctx.remoteAddress,
    actingOrgId: ctx.actingOrgId,
    ...(ctx.xOrgContext != null ? { xOrgContext: ctx.xOrgContext } : {}),
    timeoutMs: ctx.timeoutMs,
  })
  if (result.status === 401) return { kind: 'unauthorized' }
  if (
    isActiveOrgUnavailable(result.status, result.body) ||
    isCrossOrgDenied(result.status, result.body)
  ) {
    return {
      kind: 'denied',
      principal: result.principal,
      ...(isActiveOrgUnavailable(result.status, result.body) ? { unavailable: true } : {}),
    }
  }
  if (result.principal == null) return { kind: 'internal' }
  if (result.status !== 200) {
    return {
      kind: 'failed',
      principal: result.principal,
      body: projectToolProblem(result.status, result.body),
    }
  }
  return { kind: 'ok', principal: result.principal, body: result.body }
}
