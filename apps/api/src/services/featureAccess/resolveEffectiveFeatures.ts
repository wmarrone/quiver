import { canPrincipalAccessPhi } from '../authz/withinOrg'
import {
  FEATURE_KEYS,
  PHI_FEATURE_KEYS,
  isPracticeOrgTypeCode,
  productFamilyForFeature,
  type FeatureAccessResponse,
  type FeatureDecision,
  type FeatureDenyReason,
  type FeatureKey,
} from '@quiver/types'
import type { DataSource } from 'typeorm'
import type { Principal } from '../../types/principal'
import { readableOpsScope } from '../operational/readableOpsScope'
import { FeatureAccessResolver } from './FeatureAccessResolver'

function decision(granted: boolean, visible: boolean, reason?: FeatureDenyReason): FeatureDecision {
  return reason != null ? { granted, visible, reason } : { granted, visible }
}

export type ResolveEffectiveFeaturesOptions = {
  /**
   * Optional practice org id to evaluate per-practice assignment coverage against.
   * When omitted on a regular-Network principal with a cross-org switch (`effectiveOrgId !== orgId`),
   * defaults to `principal.effectiveOrgId`.
   */
  practiceOrgId?: number
}

/**
 * Single authoritative answer for `/api/me/feature-access` and route guards.
 * `granted` is the only field a guard may read. Advisory reasons hide nav only.
 *
 * Org-type inputs read the acting user's own org (`principal.orgType`), never B.
 */
export async function resolveEffectiveFeatures(
  dataSource: DataSource,
  principal: Principal,
  opts?: ResolveEffectiveFeaturesOptions,
): Promise<FeatureAccessResponse> {
  const resolver = new FeatureAccessResolver(dataSource, principal)
  const opsScope = await readableOpsScope(dataSource, principal)
  const operationalScopeOrgCount = opsScope?.operationalScopeOrgCount ?? 0
  const scopeKind = principal.nonclinicalScope.kind
  const homeIsPractice = isPracticeOrgTypeCode(principal.orgType)
  const homeIsPortfolio =
    !homeIsPractice && principal.orgType !== 0 /* platform is neither dashboard */

  const decisions = {} as Record<FeatureKey, FeatureDecision>
  const features: string[] = []

  for (const key of FEATURE_KEYS) {
    const roleEligible = await resolver.isRoleEligible(key)
    if (!roleEligible) {
      decisions[key] = decision(false, false, 'not-granted')
      continue
    }

    if (
      (PHI_FEATURE_KEYS as readonly string[]).includes(key) &&
      !canPrincipalAccessPhi(principal)
    ) {
      decisions[key] = decision(false, false, 'phi-restricted')
      continue
    }

    if (key === 'financial.dashboard.practice' && !homeIsPractice) {
      decisions[key] = decision(false, false, 'org-type-not-applicable')
      continue
    }
    if (key === 'financial.dashboard.portfolio' && !homeIsPortfolio) {
      decisions[key] = decision(false, false, 'org-type-not-applicable')
      continue
    }

    const netAssignment = await resolver.evaluateNetworkAssignment(key, {
      practiceOrgId: opts?.practiceOrgId,
    })
    if (!netAssignment.granted) {
      decisions[key] = decision(false, false, netAssignment.reason)
      continue
    }

    let visible = true
    let reason: FeatureDenyReason | undefined
    if (
      scopeKind === 'none' &&
      key !== 'vcp.calculator' &&
      productFamilyForFeature(key) === 'business'
    ) {
      visible = false
      reason = 'scope-none'
    } else if (
      (key === 'operational.facilities.manage' || key === 'operational.equipment.manage') &&
      operationalScopeOrgCount === 0
    ) {
      visible = false
      reason = 'no-operational-scope'
    }

    decisions[key] = decision(true, visible, reason)
    features.push(key)
  }

  return { features, decisions }
}

export function isGrantedInAccess(access: FeatureAccessResponse, featureKey: FeatureKey): boolean {
  return access.decisions?.[featureKey]?.granted === true || access.features.includes(featureKey)
}
