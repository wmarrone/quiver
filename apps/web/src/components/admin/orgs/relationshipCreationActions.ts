import type { OrgTypeKey } from '@quiver/types'
import {
  ORG_TYPE_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
  RELATIONSHIP_TYPE_RULES,
} from '@quiver/types'
import { relationshipActionTitle } from './relationshipActionLabels'

export type RelationshipCreationPreset = {
  id: string
  title: string
  contextCode: number
  direction: 'outgoing' | 'incoming'
}

/**
 * Allowed “add relationship” actions for the org detail UI, derived from {@link RELATIONSHIP_TYPE_RULES}.
 */
export function deriveRelationshipCreationActions(
  orgTypeCode: number,
): RelationshipCreationPreset[] {
  const def = ORG_TYPE_BY_CODE.get(orgTypeCode)
  if (def == null) {
    return []
  }
  const orgKey = def.key as OrgTypeKey
  const seen = new Set<string>()
  const out: RelationshipCreationPreset[] = []

  for (const rule of RELATIONSHIP_TYPE_RULES) {
    const ctx = RELATIONSHIP_CONTEXT_BY_KEY.get(rule.contextKey)
    if (ctx == null) {
      continue
    }

    if (rule.sourceOrgTypeKey === orgKey) {
      const id = `out:${rule.contextKey}`
      if (!seen.has(id)) {
        seen.add(id)
        out.push({
          id,
          title: relationshipActionTitle(rule.contextKey, 'outgoing'),
          contextCode: ctx.code,
          direction: 'outgoing',
        })
      }
    }

    if (rule.targetOrgTypeKeys.includes(orgKey)) {
      const id = `in:${rule.contextKey}`
      if (!seen.has(id)) {
        seen.add(id)
        out.push({
          id,
          title: relationshipActionTitle(rule.contextKey, 'incoming'),
          contextCode: ctx.code,
          direction: 'incoming',
        })
      }
    }
  }

  return out
}
