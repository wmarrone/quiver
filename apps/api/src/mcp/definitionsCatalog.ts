import {
  CHANNEL_AXES,
  DEFINITION_KINDS,
  DEFINITION_SURFACES,
  DEFINITION_UNITS,
  REVIEW_STATUSES,
  type DefinitionListItem,
} from '@quiver/types'
import { z } from 'zod'
import type { Principal } from '../types/principal'
import { GET_DEFINITIONS_ROUTE } from './assistantBearerRoutes'
import { composedGet, isActiveOrgUnavailable, isCrossOrgDenied } from './composedGet'
import { bearerRoutePath, type McpToolContext, type McpToolOutcome } from './mcpToolContract'

export const DEFINITIONS_CATALOG_UNREADABLE = 'The definitions list could not be read.'

const DEFINITIONS_PATH = bearerRoutePath(GET_DEFINITIONS_ROUTE)

const definitionListItemSchema = z.object({
  id: z.string(),
  kind: z.enum(DEFINITION_KINDS),
  version: z.number(),
  label: z.string(),
  unit: z.enum(DEFINITION_UNITS),
  axis: z.enum(CHANNEL_AXES),
  plainLanguage: z.string(),
  inputs: z.array(z.string()),
  fields: z.array(z.string()),
  bucketDate: z.string(),
  completionClock: z.string(),
  grain: z.string(),
  effectiveDate: z.string(),
  reviewStatus: z.enum(REVIEW_STATUSES),
  surfaces: z.array(z.enum(DEFINITION_SURFACES)),
})

const definitionsListSchema = z.object({
  definitionVersion: z.number(),
  items: z.array(definitionListItemSchema),
})

export type DefinitionsCatalogRead =
  | {
      kind: 'catalog'
      principal: Principal
      definitionVersion: number
      items: DefinitionListItem[]
    }
  | Exclude<McpToolOutcome, { kind: 'ok' }>

/**
 * One composed `GET /api/definitions`. Never sends `X-Org-Context`.
 * The catalog is static reference text, the same for every organization.
 */
export async function readDefinitionsCatalog(
  options: Pick<
    McpToolContext,
    'handle' | 'authorization' | 'remoteAddress' | 'timeoutMs' | 'actingOrgId'
  >,
): Promise<DefinitionsCatalogRead> {
  const listed = await composedGet({
    handle: options.handle,
    path: DEFINITIONS_PATH,
    authorization: options.authorization,
    remoteAddress: options.remoteAddress,
    actingOrgId: options.actingOrgId,
    timeoutMs: options.timeoutMs,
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
      body: { status: listed.status, problem: listed.body },
    }
  }
  const parsed = definitionsListSchema.safeParse(listed.body)
  if (!parsed.success) return { kind: 'invalid', detail: DEFINITIONS_CATALOG_UNREADABLE }
  return {
    kind: 'catalog',
    principal: listed.principal,
    definitionVersion: parsed.data.definitionVersion,
    items: parsed.data.items,
  }
}
