/** Auth domain sync states (DB `auth_domain.sync_status`). @see docs/identity-and-auth-architecture.md §3.5 */
export type AuthDomainSyncStatus =
  | 'unverified'
  | 'verifying'
  | 'verified'
  | 'provisioning'
  | 'active'
  | 'deprovisioning'
  | 'inactive'

export type AuthDomainProviderType =
  | 'cognito_native'
  | 'oidc_generic'
  | 'google_workspace'
  | 'microsoft_entra'
  | 'saml_generic'

export type CreateAuthDomainRequest = {
  domain: string
  providerType: AuthDomainProviderType
  providerConfig: Record<string, unknown>
  /** Optional; default is generated. */
  slug?: string
  /** When true, users from this domain get a local account on their first SSO login. Not allowed for cognito_native. */
  allowJitProvisioning?: boolean
  /** Cognito-native only: allow email OTP custom-auth sign-in. */
  emailOtpLoginEnabled?: boolean
}

export type PatchAuthDomainRequest = {
  providerConfig: Record<string, unknown>
  /** When present, updates the JIT provisioning flag. Not allowed for cognito_native. */
  allowJitProvisioning?: boolean
  /** Cognito-native only: toggles email OTP sign-in. */
  emailOtpLoginEnabled?: boolean
}

export type AuthDomainVerificationRecord = {
  host: string
  value: string
}

export type AuthDomainResponse = {
  id: number
  slug: string
  orgId: number
  domain: string
  providerType: string
  providerConfig: Record<string, unknown>
  cognitoIdpName: string | null
  syncStatus: string
  verifiedAt: string | null
  /** Present while DNS verification is still required. */
  verificationRecord: AuthDomainVerificationRecord | null
  allowJitProvisioning: boolean
  emailOtpLoginEnabled: boolean
  deactivatedAt: string | null
  /** Derived from domain — impersonation-only `*.example.com` subdomains in dev/test. */
  impersonationOnly: boolean
  createdAt: string
  updatedAt: string
}

export type AuthDomainReconcileResponse = {
  drift: Array<{
    authDomainId: number
    slug: string
    syncStatus: string
    cognitoIdpName: string | null
    issue: string
  }>
  repaired: Array<{
    slug: string
    cognitoIdpName: string
  }>
  errors: Array<{
    slug: string
    cognitoIdpName: string
    message: string
  }>
}

/** Operator hints for configuring federated OIDC identity providers (Entra, Google, etc.). */
export type AuthDomainSetupHintsResponse = {
  /** Redirect URI to register on the external IdP — Cognito's OIDC callback, not Quiver's API. */
  cognitoIdpRedirectUri: string
}

export type PostVerifyResponse = {
  status: 'active' | 'verified_pending_provision' | 'already_active'
  authDomain: AuthDomainResponse
}
