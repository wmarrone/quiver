import { ORG_TYPE_BY_CODE, type OrgTypeKey } from './orgTypes.js'
import {
  RELATIONSHIP_CONTEXT_BY_CODE,
  RELATIONSHIP_CONTEXT_BY_KEY,
} from './relationshipContexts.js'

/** One allowed (context, source org type, target org type) triple. */
export interface RelationshipTypeRule {
  readonly contextKey: string
  readonly sourceOrgTypeKey: OrgTypeKey
  readonly targetOrgTypeKeys: readonly OrgTypeKey[]
  /** When true, `isHipaaBa` must be false for this context. */
  readonly forbidsHipaaBa?: boolean
}

/**
 * Allowed org-type pairings per relationship context.
 * Used by API validation and admin UI filtering.
 */
export const RELATIONSHIP_TYPE_RULES: readonly RelationshipTypeRule[] = [
  {
    contextKey: 'portfolio',
    sourceOrgTypeKey: 'network',
    targetOrgTypeKeys: ['aud_practice', 'ent_practice'],
  },
  {
    contextKey: 'franchise',
    sourceOrgTypeKey: 'franchisor',
    targetOrgTypeKeys: ['network'],
  },
  {
    contextKey: 'support_service',
    sourceOrgTypeKey: 'support_service',
    targetOrgTypeKeys: ['network', 'aud_practice', 'ent_practice'],
  },
  {
    contextKey: 'buying_group',
    sourceOrgTypeKey: 'buying_group',
    targetOrgTypeKeys: ['network'],
  },
  {
    contextKey: 'stakeholder',
    sourceOrgTypeKey: 'investor',
    targetOrgTypeKeys: ['network', 'aud_practice', 'ent_practice'],
    forbidsHipaaBa: true,
  },
  {
    contextKey: 'holding',
    sourceOrgTypeKey: 'network',
    targetOrgTypeKeys: ['network'],
  },
] as const

const STAKEHOLDER_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')?.code

export function isStakeholderContextCode(contextCode: number): boolean {
  return STAKEHOLDER_CODE != null && contextCode === STAKEHOLDER_CODE
}

function humanContextName(contextKey: string): string {
  return RELATIONSHIP_CONTEXT_BY_KEY.get(contextKey)?.name ?? contextKey
}

function humanOrgType(typeCode: number): string {
  return ORG_TYPE_BY_CODE.get(typeCode)?.name ?? `type ${typeCode}`
}

/**
 * Returns every relationship context code allowed for the given source and target org types.
 */
export function allowedContextCodesForOrgTypes(
  sourceOrgTypeCode: number,
  targetOrgTypeCode: number,
): number[] {
  const src = ORG_TYPE_BY_CODE.get(sourceOrgTypeCode)
  const tgt = ORG_TYPE_BY_CODE.get(targetOrgTypeCode)
  if (src == null || tgt == null) {
    return []
  }
  const out: number[] = []
  for (const rule of RELATIONSHIP_TYPE_RULES) {
    if (rule.sourceOrgTypeKey !== src.key) {
      continue
    }
    if (!rule.targetOrgTypeKeys.includes(tgt.key as OrgTypeKey)) {
      continue
    }
    const ctx = RELATIONSHIP_CONTEXT_BY_KEY.get(rule.contextKey)
    if (ctx != null) {
      out.push(ctx.code)
    }
  }
  return out
}

/**
 * Returns every context code in which the given org type can plausibly appear as `role`
 * for some target/source org type (used by the SPA to filter the dropdown before a counterpart
 * has been chosen).
 */
export function allowedContextCodesForOrgTypeRole(
  orgTypeCode: number,
  role: 'source' | 'target',
): number[] {
  const t = ORG_TYPE_BY_CODE.get(orgTypeCode)
  if (t == null) {
    return []
  }
  const out: number[] = []
  for (const rule of RELATIONSHIP_TYPE_RULES) {
    const matches =
      role === 'source'
        ? rule.sourceOrgTypeKey === t.key
        : rule.targetOrgTypeKeys.includes(t.key as OrgTypeKey)
    if (!matches) {
      continue
    }
    const ctx = RELATIONSHIP_CONTEXT_BY_KEY.get(rule.contextKey)
    if (ctx != null) {
      out.push(ctx.code)
    }
  }
  return out
}

export type ValidatePairingResult =
  | { ok: true; forbidsHipaaBa?: boolean }
  | { ok: false; message: string }

/**
 * Validates (source org type, relationship context, target org type) against {@link RELATIONSHIP_TYPE_RULES}.
 */
export function validatePairing(
  sourceOrgTypeCode: number,
  contextCode: number,
  targetOrgTypeCode: number,
): ValidatePairingResult {
  const src = ORG_TYPE_BY_CODE.get(sourceOrgTypeCode)
  const tgt = ORG_TYPE_BY_CODE.get(targetOrgTypeCode)
  const ctx = RELATIONSHIP_CONTEXT_BY_CODE.get(contextCode)

  if (src == null) {
    return { ok: false, message: 'source organization has an invalid organization type.' }
  }
  if (tgt == null) {
    return { ok: false, message: 'target organization has an invalid organization type.' }
  }
  if (ctx == null) {
    return { ok: false, message: 'relationship context is not valid.' }
  }

  for (const rule of RELATIONSHIP_TYPE_RULES) {
    if (rule.contextKey !== ctx.key) {
      continue
    }
    if (rule.sourceOrgTypeKey !== src.key) {
      continue
    }
    if (!rule.targetOrgTypeKeys.includes(tgt.key as OrgTypeKey)) {
      continue
    }
    return rule.forbidsHipaaBa === true ? { ok: true, forbidsHipaaBa: true } : { ok: true }
  }

  const ctxName = humanContextName(ctx.key)
  const srcName = humanOrgType(sourceOrgTypeCode)
  const tgtName = humanOrgType(targetOrgTypeCode)

  const messages: Partial<Record<string, string>> = {
    portfolio: `Portfolio relationships must go from a Network organization to an Audiology or ENT practice (selected: ${srcName} → ${tgtName}).`,
    franchise: `Franchise relationships must go from a Franchisor organization to a Network (selected: ${srcName} → ${tgtName}).`,
    support_service: `Support service relationships must go from a Support Service organization to a Network, Audiology, or ENT organization (selected: ${srcName} → ${tgtName}).`,
    buying_group: `Buying group relationships must go from a Buying Group organization to a Network (selected: ${srcName} → ${tgtName}).`,
    stakeholder: `Stakeholder (investor) relationships must go from an Investor organization to a Network, Audiology, or ENT organization (selected: ${srcName} → ${tgtName}).`,
  }

  return {
    ok: false,
    message:
      messages[ctx.key] ??
      `This combination is not allowed for ${ctxName} (${srcName} → ${tgtName}).`,
  }
}
