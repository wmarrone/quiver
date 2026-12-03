import {
  FEATURE_KEYS,
  personAssignmentMode,
  type FeatureKey,
  type PersonAssignmentDecision,
} from '@quiver/types'
import { In, type DataSource } from 'typeorm'
import { OrgFeatureGrant } from '../../entities/OrgFeatureGrant'
import type { Principal } from '../../types/principal'
import { personAssignmentDecision } from './networkAssignedCatalog'
import {
  loadActiveFeatureAssignmentsForPrincipal,
  resolveNetworkActivePracticeIds,
  type ActiveFeatureAssignmentEntry,
} from './resolveAssignedPractices'

export type FeatureGrantEvaluation =
  | { granted: true }
  | { granted: false; reason: 'not-granted' | 'not-assigned' | 'practice-not-assigned' }

export type PersonAssignmentEvaluation =
  | { granted: true }
  | { granted: false; reason: 'not-assigned' | 'practice-not-assigned' }

/** @deprecated Use `PersonAssignmentEvaluation`. */
export type NetworkAssignmentEvaluation = PersonAssignmentEvaluation

/**
 * Resolves enabled features for a principal from the acting user's own org checklist,
 * then the person-assignment rule from `personAssignmentFor`.
 *
 * A key whose catalog mode is `all-orgs` still needs a row when it does not apply on
 * this hat, so a role grant alone cannot turn it on. `resolveEffectiveFeatures` reports
 * `org-type-not-applicable` before that row is consulted.
 *
 * A selected-practices row on a Network or practice group must cover the cross-org
 * target. Other hats assign the whole organization. Guests do not use this class.
 * Assignment rows are loaded once per principal and reused by practice scope on the
 * same request.
 */
export class FeatureAccessResolver {
  private readonly roleCache = new Map<string, boolean>()
  private activeNetworkPracticesPromise: Promise<Set<number>> | null = null

  constructor(
    private readonly dataSource: DataSource,
    private readonly principal: Principal,
  ) {}

  private decisionFor(featureKey: FeatureKey): PersonAssignmentDecision {
    return personAssignmentDecision(
      featureKey,
      this.principal.orgType,
      this.principal.orgIsPracticeGroup === true,
    )
  }

  private needsPersonRow(featureKey: FeatureKey): boolean {
    const decision = this.decisionFor(featureKey)
    if (decision.required) return true
    return personAssignmentMode(featureKey) === 'all-orgs' && !decision.applies
  }

  private getActiveAssignments(): Promise<Map<FeatureKey, ActiveFeatureAssignmentEntry>> {
    return loadActiveFeatureAssignmentsForPrincipal(this.dataSource, this.principal)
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

  /** Checks org + role grant eligibility (the ceiling), before the person-assignment row. */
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
   * Person-row rule for `featureKey`. A hat that does not require a row returns granted.
   * A selected-practices row must cover the cross-org target. A whole-organization row does not.
   */
  async evaluatePersonAssignment(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<PersonAssignmentEvaluation> {
    if (!this.needsPersonRow(featureKey)) {
      return { granted: true }
    }

    const activeAssignments = await this.getActiveAssignments()
    const entry = activeAssignments.get(featureKey)
    if (entry == null) {
      return { granted: false, reason: 'not-assigned' }
    }

    const decision = this.decisionFor(featureKey)
    if (decision.scope !== 'practice-list' || entry.assignment.allPractices) {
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

  /** @deprecated Use `evaluatePersonAssignment`. */
  evaluateNetworkAssignment(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<PersonAssignmentEvaluation> {
    return this.evaluatePersonAssignment(featureKey, opts)
  }

  /** Evaluates the role ceiling and, when the catalog requires it, the person row. */
  async evaluateFeatureGrant(
    featureKey: FeatureKey,
    opts?: { practiceOrgId?: number },
  ): Promise<FeatureGrantEvaluation> {
    const roleOk = await this.isRoleEligible(featureKey)
    if (!roleOk) {
      return { granted: false, reason: 'not-granted' }
    }
    return this.evaluatePersonAssignment(featureKey, opts)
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
