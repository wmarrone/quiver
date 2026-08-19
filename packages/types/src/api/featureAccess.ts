import type { FeatureKey } from '../featureCatalog.js'
import type { FeatureDecision } from '../featureAccessDecisions.js'

/** `GET /api/me/feature-access` — enabled feature keys for the current principal + org context. */
export type FeatureAccessResponse = {
  /** Guard-enforced granted keys (`decision.granted === true`). */
  features: string[]
  /** Per-key capability + visibility. Absent on older payloads. */
  decisions?: Record<FeatureKey, FeatureDecision>
}

export type FeatureAccessDefaultsPayload = {
  featureDefaults: readonly {
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }[]
}

export type OrgFeatureAccessOverridesPayload = {
  featureOverrides: readonly { roleKey: string; featureKey: string; enabled: boolean }[]
}

/** Request body for `PUT /api/internal/feature-access/defaults` (same shape as GET response). */
export type PutFeatureAccessDefaultsRequest = FeatureAccessDefaultsPayload

/** Request body for `PUT /api/orgs/:slug/feature-access/overrides` (same shape as GET response). */
export type PutOrgFeatureAccessOverridesRequest = OrgFeatureAccessOverridesPayload

export type FeatureTemplateDiffRow = {
  roleKey: string
  featureKey: string
  current: boolean
  next: boolean
}

export type FeatureTemplateDiff = {
  orgSlug: string
  orgName: string
  changes: FeatureTemplateDiffRow[]
}

export type ApplyFeatureTemplateRequest = {
  orgSlugs: string[]
}

export type ApplyFeatureTemplateResponse = {
  diffs: FeatureTemplateDiff[]
}
