/** `GET /api/me/feature-access` — enabled app and feature keys for the current principal + org context. */
export type FeatureAccessResponse = {
  apps: string[]
  features: string[]
}

export type FeatureAccessDefaultsPayload = {
  appDefaults: readonly {
    orgType: number
    roleKey: string
    appKey: string
    enabled: boolean
  }[]
  featureDefaults: readonly {
    orgType: number
    roleKey: string
    featureKey: string
    enabled: boolean
  }[]
}

export type OrgFeatureAccessOverridesPayload = {
  appOverrides: readonly { roleKey: string; appKey: string; enabled: boolean }[]
  featureOverrides: readonly { roleKey: string; featureKey: string; enabled: boolean }[]
}

/** Request body for `PUT /api/internal/feature-access/defaults` (same shape as GET response). */
export type PutFeatureAccessDefaultsRequest = FeatureAccessDefaultsPayload

/** Request body for `PUT /api/orgs/:slug/feature-access/overrides` (same shape as GET response). */
export type PutOrgFeatureAccessOverridesRequest = OrgFeatureAccessOverridesPayload
