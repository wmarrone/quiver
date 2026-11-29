import { formatMembershipRoleLabel, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { z } from 'zod'
import { composedGet, isActiveOrgUnavailable, isCrossOrgDenied } from './composedGet'
import { IWMS_LIST_CHAR_CAP } from './iwmsListCap'
import { isRecord, type McpToolContext, type McpToolOutcome } from './mcpToolContract'
import { projectToolProblem } from './mcpToolProblem'
import { serializedToolResultLength } from './mcpToolResult'

export const LIST_MY_ORGS_DESCRIPTION =
  'List the organizations you can act as. Pass one slug as orgSlug on any other tool to act as that organization, the same as switching organizations in Quiver. Leave orgSlug out to use your default organization. Organizations reached only through your network are read-only.'

export const LIST_MY_ORGS_REJECTED = 'list_my_orgs does not accept arguments'

const inputSchema = z.object({}).strict()

type ListedOrg = {
  slug: string
  name: string
  roleLabel: string
  isDefault: boolean
}

function projectOrgs(
  body: unknown,
  defaultOrgId: number,
  includePlatform: boolean,
): ListedOrg[] | null {
  if (!isRecord(body) || !Array.isArray(body.orgs)) return null
  const orgs: ListedOrg[] = []
  for (const row of body.orgs) {
    if (!isRecord(row)) return null
    const { orgSlug, orgName } = row
    const orgId = typeof row.orgId === 'number' ? row.orgId : Number(row.orgId)
    const orgType = typeof row.orgType === 'number' ? row.orgType : Number(row.orgType)
    const isPracticeGroup = row.isPracticeGroup === true || row.isPracticeGroup === 1
    const isAdmin = row.isAdmin === true || row.isAdmin === 1
    const isProvider = row.isProvider === true || row.isProvider === 1
    if (
      !Number.isInteger(orgId) ||
      !Number.isInteger(orgType) ||
      typeof orgSlug !== 'string' ||
      typeof orgName !== 'string'
    ) {
      return null
    }
    if (orgType === PLATFORM_ORG_TYPE_CODE && !includePlatform) {
      continue
    }
    orgs.push({
      slug: orgSlug,
      name: orgName,
      roleLabel: formatMembershipRoleLabel(orgType, isPracticeGroup, isAdmin, isProvider),
      isDefault: orgId === defaultOrgId,
    })
  }
  return orgs
}

function withoutIndex(rows: ListedOrg[], index: number): ListedOrg[] {
  return rows.filter((_, row) => row !== index)
}

function capOrgs(orgs: ListedOrg[]): ListedOrg[] {
  let rows = orgs
  while (rows.length > 1 && serializedToolResultLength({ orgs: rows }) > IWMS_LIST_CHAR_CAP) {
    let drop = -1
    for (let index = rows.length - 1; index >= 0; index -= 1) {
      if (!rows[index]!.isDefault) {
        drop = index
        break
      }
    }
    if (drop === -1) break
    rows = withoutIndex(rows, drop)
  }
  while (rows.length > 0 && serializedToolResultLength({ orgs: rows }) > IWMS_LIST_CHAR_CAP) {
    rows = rows.slice(0, -1)
  }
  return rows
}

/** Composed `GET /api/me/orgs`. Direct Bearer calls stay off the allowlist. */
export async function executeListMyOrgs(ctx: McpToolContext): Promise<McpToolOutcome> {
  if (ctx.defaultOrgId == null || !Number.isInteger(ctx.defaultOrgId) || ctx.defaultOrgId <= 0) {
    return { kind: 'internal' }
  }
  const defaultOrgId = ctx.defaultOrgId
  const listed = await composedGet({
    handle: ctx.handle,
    path: '/api/me/orgs',
    authorization: ctx.authorization,
    remoteAddress: ctx.remoteAddress,
    actingOrgId: ctx.actingOrgId,
    timeoutMs: ctx.timeoutMs,
  })
  if (listed.status === 401) return { kind: 'unauthorized' }
  if (
    isCrossOrgDenied(listed.status, listed.body) ||
    isActiveOrgUnavailable(listed.status, listed.body)
  ) {
    return {
      kind: 'denied',
      principal: listed.principal,
      ...(isActiveOrgUnavailable(listed.status, listed.body) ? { unavailable: true } : {}),
    }
  }
  if (listed.principal == null || listed.principal.effectiveOrgSlug.length === 0) {
    return { kind: 'internal' }
  }
  if (listed.status !== 200) {
    return {
      kind: 'failed',
      principal: listed.principal,
      body: projectToolProblem(listed.status, listed.body),
    }
  }
  const includePlatform = listed.principal.homeOrgType === PLATFORM_ORG_TYPE_CODE
  const projected = projectOrgs(listed.body, defaultOrgId, includePlatform)
  if (projected == null) {
    return { kind: 'invalid', detail: 'The organization list could not be read.' }
  }
  const orgs = capOrgs(projected)
  const trimmed = orgs.length < projected.length
  return {
    kind: 'ok',
    body: {
      orgs,
      truncated: trimmed,
      ...(trimmed
        ? {
            hint: 'The organization list was shortened to fit. Name one of these slugs as orgSlug.',
          }
        : {}),
    },
    principal: listed.principal,
  }
}

export const listMyOrgsInputSchema = inputSchema
