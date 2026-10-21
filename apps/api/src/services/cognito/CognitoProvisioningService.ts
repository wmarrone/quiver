import {
  CognitoIdentityProviderClient,
  CreateIdentityProviderCommand,
  type CreateIdentityProviderCommandOutput,
  DeleteIdentityProviderCommand,
  DescribeIdentityProviderCommand,
  type DescribeIdentityProviderCommandOutput,
  DescribeUserPoolClientCommand,
  ListIdentityProvidersCommand,
  type ListIdentityProvidersCommandOutput,
  UpdateIdentityProviderCommand,
  UpdateUserPoolClientCommand,
  type UpdateUserPoolClientRequest,
  type UserPoolClientType,
} from '@aws-sdk/client-cognito-identity-provider'
import { CognitoSyncError, type AuthDomainCognitoInput } from './types'

function isNative(auth: AuthDomainCognitoInput): boolean {
  return auth.providerType === 'cognito_native'
}

function isOidcLike(providerType: string): boolean {
  return (
    providerType === 'oidc_generic' ||
    providerType === 'google_workspace' ||
    providerType === 'microsoft_entra'
  )
}

function isSamlLike(providerType: string): boolean {
  return providerType === 'saml_generic'
}

/**
 * Cognito reserved provider-name keywords. A user-pool IdP `ProviderName` may not start with any of
 * these (they are reserved for the native/social providers). Compared case-insensitively for safety.
 */
const RESERVED_PROVIDER_NAME_PREFIXES = [
  'Cognito',
  'Google',
  'Facebook',
  'LoginWithAmazon',
  'SignInWithApple',
] as const

/**
 * Derives the Cognito IdP `ProviderName`. This value is what the hosted / Managed Login UI renders as
 * "Continue with <name>", so we base it on the email domain (e.g. `dev.arwaud.com`) to be
 * human-readable rather than an opaque slug. Cognito constraints: 1-32 chars, first char not `_`,
 * and must not start with a reserved provider keyword. Falls back to `idp-<slug>` when no usable
 * domain is available.
 */
function toProviderName(auth: AuthDomainCognitoInput): string {
  // Preserve an already-provisioned name so updates target the existing IdP.
  if (auth.cognitoIdpName != null && auth.cognitoIdpName.length > 0) {
    return auth.cognitoIdpName
  }
  const fromDomain = auth.domain
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9.-]/g, '-')
    .replace(/^[-_]+/, '')
  const base =
    fromDomain.length > 0 ? fromDomain : `idp-${auth.slug}`.replace(/[^a-zA-Z0-9._-]/g, '-')
  const startsWithReserved = RESERVED_PROVIDER_NAME_PREFIXES.some((p) =>
    base.toLowerCase().startsWith(p.toLowerCase()),
  )
  const safe = startsWithReserved ? `idp-${base}` : base
  const trimmed = safe.slice(0, 32)
  return trimmed.length > 0 ? trimmed : 'idp'
}

function str(env: Readonly<Record<string, unknown>>, key: string): string {
  const v = env[key]
  return typeof v === 'string' ? v : ''
}

/**
 * Provisions Cognito user pool IdPs. Uses default credential provider chain (ECS task role in prod).
 * @see docs/identity-and-auth-architecture.md §7.3, §10.2
 */
export class CognitoProvisioningService {
  constructor(
    private readonly client: CognitoIdentityProviderClient,
    private readonly userPoolId: string,
    private readonly appClientId: string,
    private readonly assistantClientId: string | null = null,
  ) {}

  private clientIds(): string[] {
    if (this.assistantClientId != null && this.assistantClientId.length > 0) {
      return [this.appClientId, this.assistantClientId]
    }
    return [this.appClientId]
  }

  /** OIDC claim → Cognito user pool attribute mapping (ensures email/name reach the ID token). */
  private static readonly OIDC_ATTRIBUTE_MAPPING: Record<string, string> = {
    email: 'email',
    given_name: 'given_name',
    family_name: 'family_name',
  }

  /**
   * SAML assertion attribute → Cognito user pool attribute mapping.
   * These XML claim URIs are used by most enterprise IdPs (AD FS, Okta, Azure AD in SAML mode).
   */
  private static readonly SAML_ATTRIBUTE_MAPPING: Record<string, string> = {
    email: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/emailaddress',
    given_name: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/givenname',
    family_name: 'http://schemas.xmlsoap.org/ws/2005/05/identity/claims/surname',
  }

  async createIdentityProvider(
    auth: AuthDomainCognitoInput,
  ): Promise<CreateIdentityProviderCommandOutput | { skipped: true; reason: 'cognito_native' }> {
    if (isNative(auth)) {
      return { skipped: true, reason: 'cognito_native' }
    }
    const name = toProviderName(auth)
    if (isOidcLike(auth.providerType)) {
      return await this.createOidc(name, auth)
    }
    if (isSamlLike(auth.providerType)) {
      return await this.createSaml(name, auth)
    }
    throw new CognitoSyncError(
      `Unsupported provider_type: ${auth.providerType}`,
      'INVALID_PROVIDER',
    )
  }

  async updateIdentityProvider(
    auth: AuthDomainCognitoInput,
  ): Promise<void | { skipped: true; reason: 'cognito_native' }> {
    if (isNative(auth)) {
      return { skipped: true, reason: 'cognito_native' }
    }
    if (auth.cognitoIdpName == null || auth.cognitoIdpName.length === 0) {
      throw new CognitoSyncError(
        'cognitoIdpName is required to update an existing IdP',
        'SDK_ERROR',
      )
    }
    if (isOidcLike(auth.providerType)) {
      const details = this.buildOidcProviderDetails(auth)
      try {
        await this.client.send(
          new UpdateIdentityProviderCommand({
            UserPoolId: this.userPoolId,
            ProviderName: auth.cognitoIdpName,
            ProviderDetails: details,
            AttributeMapping: CognitoProvisioningService.OIDC_ATTRIBUTE_MAPPING,
          }),
        )
      } catch (e) {
        throw this.wrap(e, 'SDK_ERROR')
      }
      return
    }
    if (isSamlLike(auth.providerType)) {
      const details = this.buildSamlProviderDetails(auth)
      try {
        await this.client.send(
          new UpdateIdentityProviderCommand({
            UserPoolId: this.userPoolId,
            ProviderName: auth.cognitoIdpName,
            ProviderDetails: details,
            AttributeMapping: CognitoProvisioningService.SAML_ATTRIBUTE_MAPPING,
          }),
        )
      } catch (e) {
        throw this.wrap(e, 'SDK_ERROR')
      }
      return
    }
    throw new CognitoSyncError(
      `Unsupported provider_type: ${auth.providerType}`,
      'INVALID_PROVIDER',
    )
  }

  async deleteIdentityProvider(providerName: string): Promise<void> {
    try {
      await this.client.send(
        new DeleteIdentityProviderCommand({
          UserPoolId: this.userPoolId,
          ProviderName: providerName,
        }),
      )
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  async describeIdentityProvider(
    providerName: string,
  ): Promise<DescribeIdentityProviderCommandOutput> {
    try {
      return await this.client.send(
        new DescribeIdentityProviderCommand({
          UserPoolId: this.userPoolId,
          ProviderName: providerName,
        }),
      )
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  async listIdentityProviders(): Promise<ListIdentityProvidersCommandOutput> {
    try {
      const providers: NonNullable<ListIdentityProvidersCommandOutput['Providers']> = []
      let nextToken: string | undefined
      let last: ListIdentityProvidersCommandOutput | undefined
      do {
        const out = await this.client.send(
          new ListIdentityProvidersCommand({
            UserPoolId: this.userPoolId,
            MaxResults: 60,
            NextToken: nextToken,
          }),
        )
        last = out
        if (out.Providers?.length) {
          providers.push(...out.Providers)
        }
        nextToken = out.NextToken
      } while (nextToken != null && nextToken.length > 0)
      return { ...last, Providers: providers, NextToken: undefined }
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  /**
   * Identity providers enabled for the central app client (Managed Login).
   * Used for drift detection vs pool-level IdP list.
   */
  async listAppClientSupportedIdentityProviders(): Promise<string[]> {
    const uc = await this.describeUserPoolClientForApp()
    return uc.SupportedIdentityProviders ?? []
  }

  /**
   * Identity providers enabled on the assistant app client.
   * `null` when no assistant client is configured.
   */
  async listAssistantClientSupportedIdentityProviders(): Promise<string[] | null> {
    if (this.assistantClientId == null || this.assistantClientId.length === 0) return null
    const uc = await this.describeClient(this.assistantClientId)
    return uc.SupportedIdentityProviders ?? []
  }

  /**
   * Adds a federated IdP name to {@link SupportedIdentityProviders} for the staff app client.
   * Describe-then-update so omitted fields are not reset to Cognito defaults.
   */
  async attachIdpToAppClient(providerName: string): Promise<{ attached: boolean }> {
    const attached = await this.appendSupportedIdentityProvider(this.appClientId, providerName)
    return { attached }
  }

  /**
   * Adds a federated IdP name to the assistant app client's SupportedIdentityProviders.
   * `null` when no assistant client is configured.
   */
  async attachIdpToAssistantClient(providerName: string): Promise<{ attached: boolean } | null> {
    if (this.assistantClientId == null || this.assistantClientId.length === 0) return null
    const attached = await this.appendSupportedIdentityProvider(
      this.assistantClientId,
      providerName,
    )
    return { attached }
  }

  /**
   * Describe-then-update of one client's SupportedIdentityProviders.
   * Read-then-write can lose a concurrent attach; the next boot or Reconcile repairs it (R0 register).
   */
  private async appendSupportedIdentityProvider(
    clientId: string,
    providerName: string,
  ): Promise<boolean> {
    const uc = await this.describeClient(clientId)
    const current = uc.SupportedIdentityProviders ?? []
    if (current.includes(providerName)) return false
    const next = [...current, providerName]
    try {
      await this.client.send(
        new UpdateUserPoolClientCommand({
          ...this.appClientUpdateBaseFromDescribe(uc),
          ClientId: clientId,
          SupportedIdentityProviders: next,
        }),
      )
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
    return true
  }

  /**
   * Removes an IdP name from the app client's {@link SupportedIdentityProviders} list.
   */
  async detachIdpFromAppClient(providerName: string): Promise<{ detached: boolean }> {
    let detached = false
    for (const clientId of this.clientIds()) {
      const uc = await this.describeClient(clientId)
      const current = uc.SupportedIdentityProviders ?? []
      if (!current.includes(providerName)) continue
      const next = current.filter((p) => p !== providerName)
      try {
        await this.client.send(
          new UpdateUserPoolClientCommand({
            ...this.appClientUpdateBaseFromDescribe(uc),
            ClientId: clientId,
            SupportedIdentityProviders: next,
          }),
        )
      } catch (e) {
        throw this.wrap(e, 'SDK_ERROR')
      }
      if (clientId === this.appClientId) detached = true
    }
    return { detached }
  }

  private async describeUserPoolClientForApp(): Promise<UserPoolClientType> {
    return this.describeClient(this.appClientId)
  }

  private async describeClient(clientId: string): Promise<UserPoolClientType> {
    try {
      const out = await this.client.send(
        new DescribeUserPoolClientCommand({
          UserPoolId: this.userPoolId,
          ClientId: clientId,
        }),
      )
      if (out.UserPoolClient == null) {
        throw new CognitoSyncError('DescribeUserPoolClient returned no UserPoolClient', 'SDK_ERROR')
      }
      return out.UserPoolClient
    } catch (e) {
      if (e instanceof CognitoSyncError) {
        throw e
      }
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  /**
   * Maps `DescribeUserPoolClient` output → `UpdateUserPoolClient` input by echoing every
   * mutable field on the descriptor. Required because `UpdateUserPoolClient` is destructive
   * on omitted fields — anything we don't pass back is reset to Cognito defaults.
   *
   * NOTE: review on every `@aws-sdk/client-cognito-identity-provider` bump. If AWS adds a
   * new mutable field to `UpdateUserPoolClientRequest`, attach/detach will silently drop it
   * (resetting it to default) on every auth-domain provision. Add new fields here when that
   * happens.
   */
  private appClientUpdateBaseFromDescribe(uc: UserPoolClientType): UpdateUserPoolClientRequest {
    return {
      UserPoolId: this.userPoolId,
      ClientId: uc.ClientId ?? this.appClientId,
      ClientName: uc.ClientName,
      RefreshTokenValidity: uc.RefreshTokenValidity,
      AccessTokenValidity: uc.AccessTokenValidity,
      IdTokenValidity: uc.IdTokenValidity,
      TokenValidityUnits: uc.TokenValidityUnits,
      ReadAttributes: uc.ReadAttributes,
      WriteAttributes: uc.WriteAttributes,
      ExplicitAuthFlows: uc.ExplicitAuthFlows,
      CallbackURLs: uc.CallbackURLs,
      LogoutURLs: uc.LogoutURLs,
      DefaultRedirectURI: uc.DefaultRedirectURI,
      AllowedOAuthFlows: uc.AllowedOAuthFlows,
      AllowedOAuthScopes: uc.AllowedOAuthScopes,
      AllowedOAuthFlowsUserPoolClient: uc.AllowedOAuthFlowsUserPoolClient,
      AnalyticsConfiguration: uc.AnalyticsConfiguration,
      PreventUserExistenceErrors: uc.PreventUserExistenceErrors,
      EnableTokenRevocation: uc.EnableTokenRevocation,
      EnablePropagateAdditionalUserContextData: uc.EnablePropagateAdditionalUserContextData,
      AuthSessionValidity: uc.AuthSessionValidity,
      RefreshTokenRotation: uc.RefreshTokenRotation,
    }
  }

  private buildOidcProviderDetails(auth: AuthDomainCognitoInput): Record<string, string> {
    const c = auth.providerConfig
    const clientId = str(c, 'client_id')
    const oidcIssuer = this.resolveOidcIssuer(auth)
    if (clientId.length === 0 || oidcIssuer.length === 0) {
      throw new CognitoSyncError(
        'OIDC provider_config must include client_id and oidc_issuer (or use google_workspace / microsoft_entra defaults)',
        'MISSING_OIDC_CONFIG',
      )
    }
    if (auth.oidcClientSecret == null || auth.oidcClientSecret.length === 0) {
      throw new CognitoSyncError(
        'OIDC provisioning requires the decrypted client secret from the caller',
        'MISSING_OIDC_CONFIG',
      )
    }
    const scopes = str(c, 'authorize_scopes') || 'openid email profile'
    return {
      client_id: clientId,
      client_secret: auth.oidcClientSecret,
      oidc_issuer: oidcIssuer,
      authorize_scopes: scopes,
      attributes_request_method: str(c, 'attributes_request_method') || 'GET',
    }
  }

  private resolveOidcIssuer(auth: AuthDomainCognitoInput): string {
    const c = auth.providerConfig
    const fromConfig = str(c, 'oidc_issuer')
    if (fromConfig.length > 0) {
      return fromConfig
    }
    if (auth.providerType === 'google_workspace') {
      return 'https://accounts.google.com'
    }
    if (auth.providerType === 'microsoft_entra') {
      const tid = str(c, 'tenant_id') || str(c, 'tenantId')
      if (tid.length > 0) {
        return `https://login.microsoftonline.com/${tid}/v2.0`
      }
    }
    return ''
  }

  private buildSamlProviderDetails(auth: AuthDomainCognitoInput): Record<string, string> {
    const c = auth.providerConfig
    const url = str(c, 'metadata_url')
    const file = str(c, 'metadata_file')
    if (url.length > 0) {
      return { MetadataURL: url, IDPSignout: str(c, 'idp_signout') || 'true' }
    }
    if (file.length > 0) {
      return { MetadataFile: file, IDPSignout: str(c, 'idp_signout') || 'true' }
    }
    throw new CognitoSyncError(
      'SAML provider_config must include metadata_url or metadata_file',
      'MISSING_SAML_CONFIG',
    )
  }

  private async createOidc(
    providerName: string,
    auth: AuthDomainCognitoInput,
  ): Promise<CreateIdentityProviderCommandOutput> {
    const details = this.buildOidcProviderDetails(auth)
    try {
      return await this.client.send(
        new CreateIdentityProviderCommand({
          UserPoolId: this.userPoolId,
          ProviderName: providerName,
          ProviderType: 'OIDC',
          ProviderDetails: details,
          AttributeMapping: CognitoProvisioningService.OIDC_ATTRIBUTE_MAPPING,
        }),
      )
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  private async createSaml(
    providerName: string,
    auth: AuthDomainCognitoInput,
  ): Promise<CreateIdentityProviderCommandOutput> {
    const details = this.buildSamlProviderDetails(auth)
    try {
      return await this.client.send(
        new CreateIdentityProviderCommand({
          UserPoolId: this.userPoolId,
          ProviderName: providerName,
          ProviderType: 'SAML',
          ProviderDetails: details,
          AttributeMapping: CognitoProvisioningService.SAML_ATTRIBUTE_MAPPING,
        }),
      )
    } catch (e) {
      throw this.wrap(e, 'SDK_ERROR')
    }
  }

  private wrap(e: unknown, code: CognitoSyncError['code']): CognitoSyncError {
    if (e instanceof CognitoSyncError) {
      return e
    }
    const m = e instanceof Error ? e.message : String(e)
    return new CognitoSyncError(m, code, { cause: e })
  }
}

/**
 * Default factory: constructs SDK client in the given region (interface endpoint in HIPAA VPC in prod).
 */
export function createCognitoProvisioningService(
  region: string,
  userPoolId: string,
  appClientId: string,
  client?: CognitoIdentityProviderClient,
  assistantClientId?: string | null,
): CognitoProvisioningService {
  return new CognitoProvisioningService(
    client ?? new CognitoIdentityProviderClient({ region }),
    userPoolId,
    appClientId,
    assistantClientId ?? null,
  )
}
