/** `GET /api/me/feature-access` — enabled feature keys for the current principal + org context. */
export type FeatureAccessResponse = {
  features: string[]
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
