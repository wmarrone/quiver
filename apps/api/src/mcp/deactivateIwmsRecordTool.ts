import {
  CONFIRMATION_REFUSAL_BODY,
  DEACTIVATE_IWMS_RECORD_DESCRIPTION,
  DEPENDENTS_BLOCK_BODY,
} from './iwmsDeactivateCopy'
import {
  contactDeactivateDependents,
  dependentsBlock,
  recordIdBySlug,
  vendorDeactivateDependents,
} from './iwmsDeactivateDependents'
import { chargeDeactivateHour, chargeMcpWrite } from './mcpRateCharge'
import {
  argumentRejectionDetail,
  deactivateIwmsRecordInputSchema,
  IWMS_WRITES,
  type DeactivateIwmsResource,
} from './iwmsWriteCatalog'
import { canonicalSha256 } from '../services/assistant/assistantConfirmToken'
import { runIwmsWrite, WRITE_REFUSED } from './iwmsWriteTool'
import type { McpToolContext, McpToolOutcome } from './mcpToolContract'

export { DEACTIVATE_IWMS_RECORD_DESCRIPTION }

const REJECTED = 'The deactivation arguments were rejected.'

export function rejectDeactivateIwmsRecord(
  error: Parameters<typeof argumentRejectionDetail>[0],
): string {
  return argumentRejectionDetail(error, REJECTED)
}

async function chargeHour(ctx: McpToolContext): Promise<boolean> {
  if (ctx.limiter == null || ctx.homeUserId == null || ctx.deactivateHourMax == null) return false
  return chargeDeactivateHour(ctx.limiter, ctx.homeUserId, ctx.deactivateHourMax)
}

async function blockedAfterClaim(
  ctx: McpToolContext,
  resource: DeactivateIwmsResource,
  slug: string,
): Promise<boolean> {
  if (resource !== 'vendor' && resource !== 'contact') return false
  if (ctx.dataSource == null) return true
  const id = await recordIdBySlug(ctx.dataSource.manager, resource, slug)
  if (id == null) return false
  const counts =
    resource === 'vendor'
      ? await vendorDeactivateDependents(ctx.dataSource.manager, id)
      : await contactDeactivateDependents(ctx.dataSource.manager, id)
  return dependentsBlock(counts)
}

export async function executeDeactivateIwmsRecord(ctx: McpToolContext): Promise<McpToolOutcome> {
  const parsed = deactivateIwmsRecordInputSchema.safeParse(ctx.input ?? {})
  if (!parsed.success) {
    return { kind: 'invalid', detail: rejectDeactivateIwmsRecord(parsed.error) }
  }
  if (ctx.writeAllowed !== true) {
    return { kind: 'result', body: WRITE_REFUSED, isError: true }
  }
  if (ctx.deactivateTokens == null || ctx.homeUserId == null) {
    return { kind: 'internal' }
  }
  const { resource, slug, confirmToken } = parsed.data
  const claim = await ctx.deactivateTokens.claim({
    userId: ctx.homeUserId,
    grantId: ctx.grantId ?? 0,
    token: confirmToken,
    resource,
    slug,
    actingOrgId: ctx.effectiveActingOrgId,
  })
  if (claim.kind !== 'claimed') {
    if (!(await chargeHour(ctx))) return { kind: 'rate_limited' }
    return { kind: 'result', body: CONFIRMATION_REFUSAL_BODY, isError: true }
  }
  if (await blockedAfterClaim(ctx, resource, slug)) {
    if (!(await chargeHour(ctx))) return { kind: 'rate_limited' }
    return { kind: 'result', body: DEPENDENTS_BLOCK_BODY, isError: true }
  }
  if (!(await chargeHour(ctx))) return { kind: 'rate_limited' }
  const wrote = await chargeMcpWrite(
    ctx.limiter!,
    ctx.homeUserId!,
    ctx.writePerMinute ?? -1,
    ctx.writePerDay ?? -1,
  )
  if (!wrote) return { kind: 'rate_limited' }
  const binding = IWMS_WRITES[resource].deactivate
  if (binding == null) return { kind: 'internal' }
  return runIwmsWrite(ctx, {
    tool: 'deactivate_iwms_record',
    resource,
    writeOp: 'deactivate',
    method: 'DELETE',
    path: binding.path(slug),
    targetSlug: slug,
    confirmed: {
      payloadHash: canonicalSha256({ resource, slug }),
    },
  })
}
