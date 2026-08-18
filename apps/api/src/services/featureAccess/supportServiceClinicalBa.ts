import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  RELATIONSHIP_CONTEXT_BY_KEY,
  productFamilyForFeature,
  type FeatureKey,
} from '@quiver/types'
import { IsNull, type DataSource } from 'typeorm'
import { FeatureDefault } from '../../entities/FeatureDefault'
import { OrgFeatureOverride } from '../../entities/OrgFeatureOverride'
import { OrgRelationship } from '../../entities/OrgRelationship'

export const SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE =
  'HIPAA BA is required when a Support Service org is granted clinical access.'

export const SUPPORT_SERVICE_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('support_service')!.code
export const SUPPORT_SERVICE_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code

type RepoSource = Pick<DataSource, 'getRepository'>

export type SupportServiceClinicalBaEdge = {
  id?: number
  isHipaaBa: boolean
}

function isKnownFeatureKey(key: string): key is FeatureKey {
  return (FEATURE_KEYS as readonly string[]).includes(key)
}

export function isClinicalFeatureEnabledRow(row: {
  featureKey: string
  enabled: boolean
}): boolean {
  if (!row.enabled || !isKnownFeatureKey(row.featureKey)) {
    return false
  }
  return productFamilyForFeature(row.featureKey) === 'clinical'
}

/** True when the write is allowed under the Support Service clinical / all-BA invariant. */
export function supportServiceClinicalRequiresAllOutgoingBa(args: {
  orgType: number
  clinicalEnabled: boolean
  activeOutgoingSupportServiceEdges: readonly SupportServiceClinicalBaEdge[]
}): boolean {
  if (args.orgType !== SUPPORT_SERVICE_ORG_TYPE_CODE) {
    return true
  }
  if (!args.clinicalEnabled) {
    return true
  }
  const edges = args.activeOutgoingSupportServiceEdges
  return edges.length > 0 && edges.every((e) => e.isHipaaBa === true)
}

export async function loadActiveOutgoingSupportServiceEdges(
  ds: RepoSource,
  sourceOrgId: number,
): Promise<SupportServiceClinicalBaEdge[]> {
  const rows = await ds.getRepository(OrgRelationship).find({
    where: {
      sourceOrgId,
      context: SUPPORT_SERVICE_CONTEXT_CODE,
      deactivatedAt: IsNull(),
    },
    select: ['id', 'isHipaaBa'],
  })
  return rows.map((r) => ({ id: r.id, isHipaaBa: r.isHipaaBa }))
}

/**
 * Effective clinical grant for invariant checks. An enabled override wins.
 * An org-wide (`*`) disable hides the matching type default, matching
 * FeatureAccessResolver merge semantics for the `*` role.
 */
export async function orgHasEnabledClinicalFeatures(
  ds: RepoSource,
  orgId: number,
  orgType: number,
): Promise<boolean> {
  const overrides = await ds.getRepository(OrgFeatureOverride).find({
    where: { orgId },
  })
  if (overrides.some(isClinicalFeatureEnabledRow)) {
    return true
  }
  const disabledByOrgWide = new Set(
    overrides
      .filter(
        (r) =>
          r.roleKey === '*' &&
          !r.enabled &&
          isKnownFeatureKey(r.featureKey) &&
          productFamilyForFeature(r.featureKey) === 'clinical',
      )
      .map((r) => r.featureKey),
  )
  const defaults = await ds.getRepository(FeatureDefault).find({
    where: { orgType, enabled: true },
  })
  return defaults.some(
    (r) => isClinicalFeatureEnabledRow(r) && !disabledByOrgWide.has(r.featureKey),
  )
}

export async function checkSupportServiceClinicalBa(
  ds: RepoSource,
  orgId: number,
  orgType: number,
  opts?: {
    removingEdgeId?: number
    overrideEdges?: SupportServiceClinicalBaEdge[]
    clinicalEnabled?: boolean
  },
): Promise<{ ok: true } | { ok: false; message: string }> {
  if (orgType !== SUPPORT_SERVICE_ORG_TYPE_CODE) {
    return { ok: true }
  }
  const clinicalEnabled =
    opts?.clinicalEnabled ?? (await orgHasEnabledClinicalFeatures(ds, orgId, orgType))
  if (!clinicalEnabled) {
    return { ok: true }
  }
  let edges =
    opts?.overrideEdges ?? (await loadActiveOutgoingSupportServiceEdges(ds, orgId))
  if (opts?.removingEdgeId != null) {
    edges = edges.filter((e) => e.id !== opts.removingEdgeId)
  }
  if (
    supportServiceClinicalRequiresAllOutgoingBa({
      orgType,
      clinicalEnabled: true,
      activeOutgoingSupportServiceEdges: edges,
    })
  ) {
    return { ok: true }
  }
  return { ok: false, message: SUPPORT_SERVICE_CLINICAL_REQUIRES_BA_MESSAGE }
}
