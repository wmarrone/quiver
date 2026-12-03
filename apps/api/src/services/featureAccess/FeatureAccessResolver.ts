import {
  FEATURE_KEYS,
  ORG_TYPE_BY_KEY,
  orgUsesAssignmentPracticePortfolio,
  personAssignmentScope,
  type FeatureKey,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import type { Principal } from '../../types/principal'
import { isNetworkAssignedCatalogFeature } from './networkAssignedCatalog'
import {
  loadActiveFeatureAssignments,
  resolveNetworkActivePracticeIds,
  type ActiveFeatureAssignmentEntry,
} from './resolveAssignedPractices'

const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

export type FeatureGrantEvaluation =
  | { granted: true }
  | { granted: false; reason: 'not-granted' | 'not-assigned' | 'practice-not-assigned' }

export type NetworkAssignmentEvaluation =
  | { granted: true }
  | { granted: false; reason: 'not-assigned' | 'practice-not-assigned' }

/**
 * Resolves enabled features for a principal from the acting user's own org checklist,
 * plus per-person Network feature assignments for `networkAssigned` catalog keys on
 * regular Networks (`orgType = network`, `orgIsPracticeGroup = false`).
 *
 * Cross-org target rows do not constrain a visitor's org checklist, except that a
 * selected-practices assignment requires any cross-org target (`effectiveOrgId !== orgId`)
 * to belong to the assignment's active practice set. Guests do not use this class.
 */
export class FeatureAccessResolver {
  private readonly roleCache = new Map<string, boolean>()
  private activeAssignmentsPromise: Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>> | null =
    null
  private activeNetworkPracticesPromise: Promise<Set<number>> | null = null

  constructor(
    private readonly dataSource: DataSource,
    private readonly principal: Principal,
  ) {}

  private isRegularNetwork(): boolean {
    return this.principal.orgType === NETWORK_ORG_TYPE && this.principal.orgIsPracticeGroup !== true
  }

  private getActiveAssignments(): Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>> {
    if (this.activeAssignmentsPromise == null) {
      this.activeAssignmentsPromise = loadActiveFeatureAssignments(
        this.dataSource,
        this.principal.userId,
        this.principal.orgId,
      )
    }
    return this.activeAssignmentsPromise
  }

  private getActiveNetworkPracticeIds(): Promise<Set<number>> {
    if (this.activeNetworkPracticesPromise == null) {
      this.activeNetworkPracticesPromise = resolveNetworkActivePracticeIds(
        this.dataSource,
        this.principal.orgId,
      )
    }
    return this.activeNetworkPracticesPromise
  }

  async getAccess(): Promise<{ features: string[] }> {
    const features: string[] = []
    for (const k of FEATURE_KEYS) {
      if (await this.isFeatureEnabled(k)) {
        features.push(k)
      }
    }
    return { features }
  }

  /** Checks org + role grant eligibility (the ceiling), before Network per-person assignment. */
  async isRoleEligible(featureKey: FeatureKey): Promise<boolean> {
    const key = `role:${featureKey}`
    const hit = this.roleCache.get(key)
    if (hit != null) {
      return hit
    }
    const v = await this.computeRoleGrant(featureKey)
    this.roleCache.set(key, v)
    return v
  }

  /**
   * Evaluates the per-person assignment rule for `featureKey`.
   * IWMS keys (`personAssignment` omitted) require a row only on a regular Network.
   * Financial and VCP keys require a row on every home org type.
   * A selected-practices row on a Network or practice group must cover the cross-org target.
   * Other hats assign the whole organization (`allPractices`).
   */
  async evaluateNetworkAssignment(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<NetworkAssignmentEvaluation> {
    const scope = personAssignmentScope(featureKey)
    const regularNetworkAssigned =
      this.isRegularNetwork() && isNetworkAssignedCatalogFeature(featureKey)
    if (scope !== 'all-orgs' && !regularNetworkAssigned) {
      return { granted: true }
    }

    const activeAssignments = await this.getActiveAssignments()
    const entry = activeAssignments.get(featureKey)
    if (entry == null) {
      return { granted: false, reason: 'not-assigned' }
    }

    const portfolio = orgUsesAssignmentPracticePortfolio(this.principal.orgType)
    if (!portfolio || entry.assignment.allPractices) {
      return { granted: true }
    }

    const activeNetworkPracticeIds = await this.getActiveNetworkPracticeIds()
    const covered = [...entry.practiceOrgIds].filter((id) => activeNetworkPracticeIds.has(id))
    if (covered.length === 0) {
      return { granted: false, reason: 'not-assigned' }
    }

    const targetOrgId =
      opts?.practiceOrgId ??
      (this.principal.effectiveOrgId !== this.principal.orgId
        ? this.principal.effectiveOrgId
        : undefined)

    if (targetOrgId != null && !covered.includes(targetOrgId)) {
      return { granted: false, reason: 'practice-not-assigned' }
    }

    return { granted: true }
  }

  /** Evaluates both org+role ceiling and (when applicable) regular-Network assignment. */
  async evaluateFeatureGrant(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<FeatureGrantEvaluation> {
    const roleOk = await this.isRoleEligible(featureKey)
    if (!roleOk) {
      return { granted: false, reason: 'not-granted' }
    }
    return this.evaluateNetworkAssignment(featureKey, opts)
  }

  async isFeatureEnabled(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<boolean> {
    const res = await this.evaluateFeatureGrant(featureKey, opts)
    return res.granted
  }

  private async computeRoleGrant(featureKey: FeatureKey): Promise<boolean> {
    const orgId = this.principal.orgId
    const rows = await this.dataSource.getRepository(OrgFeatureGrant).find({
      where: {
        orgId,
        featureKey,
        roleKey: In([...this.principal.roleKeys]),
        enabled: true,
      },
    })
    return rows.length > 0
  }
}
