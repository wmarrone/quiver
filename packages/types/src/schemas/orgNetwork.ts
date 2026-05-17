import { z } from 'zod'
import { RELATIONSHIP_CONTEXT_BY_KEY } from '../relationshipContexts.js'

function parseContextsParam(v: unknown): string[] | undefined {
  if (v == null || v === '') {
    return undefined
  }
  if (typeof v !== 'string') {
    return undefined
  }
  const keys = v
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  return keys.length > 0 ? keys : undefined
}

function contextsToCodes(keys: string[]): number[] {
  return keys.map((k) => RELATIONSHIP_CONTEXT_BY_KEY.get(k)!.code)
}

export const orgNetworkQuerySchema = z
  .object({
    depth: z.coerce.number().int().min(1).max(5).optional(),
    contexts: z.string().optional(),
    perspective: z.string().min(1).optional(),
    includeDeactivated: z.union([z.boolean(), z.string()]).optional(),
    hipaaBaOnly: z.union([z.boolean(), z.string()]).optional(),
  })
  .superRefine((q, ctx) => {
    const keys = parseContextsParam(q.contexts)
    if (keys == null) {
      return
    }
    for (const k of keys) {
      if (!RELATIONSHIP_CONTEXT_BY_KEY.has(k)) {
        ctx.addIssue({
          code: 'custom',
          message: `Unknown relationship context: ${k}`,
          path: ['contexts'],
        })
      }
    }
  })
  .transform((q) => {
    const includeDeactivated =
      q.includeDeactivated === true ||
      q.includeDeactivated === 'true' ||
      q.includeDeactivated === '1'
    const hipaaBaOnly = q.hipaaBaOnly === true || q.hipaaBaOnly === 'true' || q.hipaaBaOnly === '1'
    let contextCodes: number[] | undefined
    const contextKeys = parseContextsParam(q.contexts)
    if (contextKeys != null) {
      contextCodes = contextsToCodes(contextKeys)
    }
    return {
      depth: q.depth ?? 5,
      contextCodes,
      contextKeys,
      perspectiveSlug: q.perspective,
      includeDeactivated,
      hipaaBaOnly,
    }
  })

export type OrgNetworkQuery = z.output<typeof orgNetworkQuerySchema>

/** Validates comma-separated context keys without coercing depth defaults (for tests). */
export const orgNetworkContextKeysSchema = z.string().transform((s) => {
  const keys = s
    .split(',')
    .map((x) => x.trim())
    .filter(Boolean)
  for (const k of keys) {
    if (!RELATIONSHIP_CONTEXT_BY_KEY.has(k)) {
      throw new Error(`Unknown relationship context: ${k}`)
    }
  }
  return keys
})
