/** Shape needed to drive Cognito IdP create/update; mirrors AuthDomain (see docs/identity-and-auth-architecture.md §2.5) without ORM. */
export type AuthDomainCognitoInput = {
  readonly slug: string
  readonly domain: string
  /**
   * DB column `provider_type`: `google_workspace` | `microsoft_entra` | `cognito_native` | `saml_generic` | `oidc_generic`
   * @see docs/identity-and-auth-architecture.md §3.4
   */
  readonly providerType: string
  /** Cognito IdP `ProviderName` when already provisioned. */
  readonly cognitoIdpName: string | null
  /** Non-secret config only. The client secret is never a `provider_config` key. */
  readonly providerConfig: Record<string, unknown>
  /**
   * Decrypted OIDC client secret, supplied by the caller. Null for SAML and
   * cognito_native. The provisioning service does not reach into storage for it
   * (see docs/adr/0005-application-field-encryption.md).
   */
  readonly oidcClientSecret: string | null
}

export class CognitoSyncError extends Error {
  override readonly name = 'CognitoSyncError'

  constructor(
    message: string,
    public readonly code:
      | 'NATIVE_NO_IDP'
      | 'INVALID_PROVIDER'
      | 'MISSING_OIDC_CONFIG'
      | 'MISSING_SAML_CONFIG'
      | 'SDK_ERROR',
    options?: { cause?: unknown },
  ) {
    super(message, { cause: options?.cause })
  }
}

export class TokenUseError extends Error {
  override readonly name = 'TokenUseError'
  constructor(message = 'id token must have token_use: id') {
    super(message)
  }
}

export class TokenExpiredError extends Error {
  override readonly name = 'TokenExpiredError'
  constructor(message = 'id token is expired or not yet valid') {
    super(message)
  }
}

export class TokenAudienceError extends Error {
  override readonly name = 'TokenAudienceError'
  constructor(message = 'id token aud claim is invalid') {
    super(message)
  }
}

export class MissingSubError extends Error {
  override readonly name = 'MissingSubError'
  constructor(message = 'id token is missing `sub` (cognito_sub)') {
    super(message)
  }
}

export type VerifiedCognitoIdToken = {
  /** `sub` claim — canonical Cognito user id. */
  cognitoSub: string
  email?: string
  email_verified?: boolean
  /** Full JWT claims for the OAuth callback (see docs/identity-and-auth-architecture.md §5.2). */
  claims: Readonly<Record<string, unknown>>
}
