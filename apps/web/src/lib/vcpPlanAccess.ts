import { canAccessFeature } from '@/lib/featureAccess'
import type { FeatureAccessResponse, NonclinicalScopeKind } from '@quiver/types'

/** Plan CRUD requires unrestricted nonclinical scope. Omitted (older payloads) is unrestricted. */
export function canPersistVcpPlans(
  features: FeatureAccessResponse | null | undefined,
  nonclinicalScopeKind: NonclinicalScopeKind | undefined,
): boolean {
  const hasFeature =
    canAccessFeature(features, 'vcp.calculator') || canAccessFeature(features, 'vcp.planner')
  if (!hasFeature) return false
  return nonclinicalScopeKind == null || nonclinicalScopeKind === 'unrestricted'
}

export function canCreateVcpPlanFromActuals(opts: {
  features: FeatureAccessResponse | null | undefined
  nonclinicalScopeKind: NonclinicalScopeKind | undefined
  operationalScopeOrgCount: number | undefined
  opsScopeReady: boolean
}): boolean {
  if (!opts.opsScopeReady) return false
  if ((opts.operationalScopeOrgCount ?? 0) <= 0) return false
  if (!canAccessFeature(opts.features, 'vcp.planner')) return false
  return canPersistVcpPlans(opts.features, opts.nonclinicalScopeKind)
}
