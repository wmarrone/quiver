import type { EntityManager } from 'typeorm'
import { composedGet, isActiveOrgUnavailable, isCrossOrgDenied } from './composedGet'
import { capIwmsSingle } from './iwmsListCap'
import { PREVIEW_IWMS_DEACTIVATION_DESCRIPTION } from './iwmsDeactivateCopy'
import {
  assignedLocationCount,
  contactDeactivateDependents,
  vendorDeactivateDependents,
} from './iwmsDeactivateDependents'
import { iwmsGetPath } from './iwmsReadTool'
import { argumentRejectionDetail, type DeactivateIwmsResource } from './iwmsWriteCatalog'
import { isRecord, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export { PREVIEW_IWMS_DEACTIVATION_DESCRIPTION }

const REJECTED = 'The preview arguments were rejected.'

export function rejectPreviewIwmsDeactivation(
  error: Parameters<typeof argumentRejectionDetail>[0],
): string {
  return argumentRejectionDetail(error, REJECTED)
}

function recordId(body: unknown): number | null {
  if (!isRecord(body) || typeof body.id !== 'number' || !Number.isInteger(body.id)) return null
  return body.id > 0 ? body.id : null
}

async function sideCounts(
  manager: EntityManager,
  resource: DeactivateIwmsResource,
  body: unknown,
): Promise<Record<string, number> | null> {
  if (resource === 'location_tag') {
    const id = recordId(body)
    return { assignedLocationCount: id == null ? 0 : await assignedLocationCount(manager, id) }
  }
  if (resource !== 'vendor' && resource !== 'contact') return null
  const id = recordId(body)
  if (id == null)
    return resource === 'vendor'
      ? { activeVendorContractCount: 0 }
      : {
          activeOpsLicenseCount: 0,
          activeOrgProfileCount: 0,
          activeVendorCount: 0,
          activeVendorContractCount: 0,
        }
  if (resource === 'vendor') return vendorDeactivateDependents(manager, id)
  return contactDeactivateDependents(manager, id)
}

export async function executePreviewIwmsDeactivation(ctx: McpToolContext): Promise<McpToolOutcome> {
  const { resource, slug } = ctx.input as { resource: DeactivateIwmsResource; slug: string }
  const result = await composedGet({
    handle: ctx.handle,
    path: iwmsGetPath(resource, slug, false),
    authorization: ctx.authorization,
    remoteAddress: ctx.remoteAddress,
    actingOrgId: ctx.actingOrgId,
    ...(ctx.xOrgContext != null ? { xOrgContext: ctx.xOrgContext } : {}),
    ...(ctx.timeoutMs != null ? { timeoutMs: ctx.timeoutMs } : {}),
  })
  if (result.status === 401) return { kind: 'unauthorized' }
  if (
    isCrossOrgDenied(result.status, result.body) ||
    isActiveOrgUnavailable(result.status, result.body)
  ) {
    return {
      kind: 'denied',
      principal: result.principal,
      ...(isActiveOrgUnavailable(result.status, result.body) ? { unavailable: true } : {}),
    }
  }
  if (result.status !== 200) {
    return {
      kind: 'result',
      body: { status: result.status, problem: result.body },
      isError: true,
    }
  }
  const capped = capIwmsSingle(result.body)
  const record = capped.body
  const needsCount = resource === 'location_tag' || resource === 'vendor' || resource === 'contact'
  if (needsCount && ctx.dataSource == null) return { kind: 'internal' }
  const counts =
    ctx.dataSource == null ? null : await sideCounts(ctx.dataSource.manager, resource, record)
  const blocking = resource === 'vendor' || resource === 'contact' ? counts : null
  const clear = blocking == null || Object.values(blocking).every((n) => n === 0)
  const active = isRecord(record) && record.deactivatedAt === null
  const updatedAt =
    isRecord(record) && typeof record.updatedAt === 'string' ? record.updatedAt : null
  let confirmToken: string | undefined
  if (
    !capped.truncated &&
    active &&
    clear &&
    updatedAt != null &&
    ctx.deactivateTokens != null &&
    ctx.homeUserId != null
  ) {
    const issued = await ctx.deactivateTokens.issue({
      userId: ctx.homeUserId,
      grantId: ctx.grantId ?? 0,
      resource,
      slug,
      recordUpdatedAt: updatedAt,
      actingOrgId: ctx.effectiveActingOrgId,
    })
    if (issued.kind === 'issued') confirmToken = issued.token
  }
  return {
    kind: 'result',
    isError: false,
    body: {
      record,
      truncated: capped.truncated,
      hint: capped.hint,
      ...(resource === 'location_tag' && counts != null
        ? { assignedLocationCount: counts.assignedLocationCount }
        : {}),
      ...(resource === 'vendor' || resource === 'contact' ? { dependents: counts } : {}),
      ...(confirmToken != null ? { confirmToken } : {}),
    },
  }
}
