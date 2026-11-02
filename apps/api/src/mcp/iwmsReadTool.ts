import type { IwmsListResource, ListIwmsRecordsInput } from '@quiver/types'
import type { Principal } from '../types/principal'
import { composedGet } from './composedGet'
import { capIwmsList, capIwmsSingle } from './iwmsListCap'
import { IWMS_RECORDS } from './iwmsRecordCatalog'
import type { McpToolContext, McpToolOutcome } from './mcpToolContract'

export const IWMS_INPUT_REJECTED = 'The IWMS arguments were rejected.'

function querySuffix(data: ListIwmsRecordsInput): string {
  const keys = new Set(IWMS_RECORDS[data.resource].queryKeys)
  const params = new URLSearchParams()
  if (keys.has('includeDeactivated') && data.includeDeactivated === true) {
    params.set('includeDeactivated', 'true')
  }
  if (keys.has('type') && data.type != null) params.set('type', data.type)
  if (keys.has('category') && data.category != null) params.set('category', data.category)
  if (keys.has('scope') && data.scope != null) params.set('scope', data.scope)
  if (keys.has('hostType') && data.hostType != null) params.set('hostType', data.hostType)
  if (keys.has('hostSlug') && data.hostSlug != null) params.set('hostSlug', data.hostSlug)
  if (keys.has('ownerPracticeSlug') && data.ownerPracticeSlug != null) {
    params.set('ownerPracticeSlug', data.ownerPracticeSlug)
  }
  const query = params.toString()
  return query.length === 0 ? '' : `?${query}`
}

export function iwmsListPath(data: ListIwmsRecordsInput): string {
  return `${IWMS_RECORDS[data.resource].listPath}${querySuffix(data)}`
}

export function iwmsGetPath(
  resource: IwmsListResource,
  slug: string,
  includeDeactivated: boolean,
): string {
  const route = IWMS_RECORDS[resource]
  const path = `${route.listPath}/${encodeURIComponent(slug)}`
  if (!includeDeactivated || !route.queryKeys.includes('includeDeactivated')) return path
  return `${path}?includeDeactivated=true`
}

function usablePrincipal(principal: Principal | null): principal is Principal {
  return principal != null && principal.effectiveOrgSlug.length > 0
}

/**
 * One composed GET. Never sends `X-Org-Context`. The route body is nested
 * unchanged except for the list cap.
 */
export async function readIwmsResource(
  ctx: McpToolContext,
  resource: IwmsListResource,
  path: string,
  shape: 'list' | 'single',
): Promise<McpToolOutcome> {
  const result = await composedGet({
    handle: ctx.handle,
    path,
    authorization: ctx.authorization,
    remoteAddress: ctx.remoteAddress,
    timeoutMs: ctx.timeoutMs,
  })
  if (result.status === 401) return { kind: 'unauthorized' }
  if (!usablePrincipal(result.principal)) return { kind: 'internal' }
  const audit = { iwmsResource: resource }
  if (result.status !== 200) {
    return {
      kind: 'failed',
      principal: result.principal,
      body: { status: result.status, problem: result.body },
      audit,
    }
  }
  return {
    kind: 'ok',
    principal: result.principal,
    body: shape === 'list' ? capIwmsList(result.body) : capIwmsSingle(result.body),
    audit,
  }
}
