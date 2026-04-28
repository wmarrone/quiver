import {
  CognitoIdentityProviderClient,
  CreateIdentityProviderCommand,
  type CreateIdentityProviderCommandOutput,
  DeleteIdentityProviderCommand,
  DescribeIdentityProviderCommand,
  type DescribeIdentityProviderCommandOutput,
  ListIdentityProvidersCommand,
  type ListIdentityProvidersCommandOutput,
  UpdateIdentityProviderCommand,
} from '@aws-sdk/client-cognito-identity-provider'
import { CognitoSyncError, type AuthDomainCognitoInput } from './types'
import { SecretsLoader } from '../secrets/SecretsLoader'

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

function toProviderName(auth: AuthDomainCognitoInput): string {
  if (auth.cognitoIdpName != null && auth.cognitoIdpName.length > 0) {
    return auth.cognitoIdpName
  }
  const s = `idp-${auth.slug}`.replace(/[^a-zA-Z0-9._-]/g, '-')
  if (s.length > 20) {
    return s.slice(0, 20)
  }
  if (s.length < 1) {
    return 'idp'
  }
  return s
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
    private readonly secrets: SecretsLoader,
    private readonly env: string,
  ) {}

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
      const details = await this.buildOidcProviderDetails(auth)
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

  private async buildOidcProviderDetails(
    auth: AuthDomainCognitoInput,
  ): Promise<Record<string, string>> {
    const c = auth.providerConfig
    const clientId = str(c, 'client_id')
    const oidcIssuer = this.resolveOidcIssuer(auth)
    if (clientId.length === 0 || oidcIssuer.length === 0) {
      throw new CognitoSyncError(
        'OIDC provider_config must include client_id and oidc_issuer (or use google_workspace / microsoft_entra defaults)',
        'MISSING_OIDC_CONFIG',
      )
    }
    const secret = await this.secrets.getSecretString(
      SecretsLoader.secretNameAuthDomainClientSecret(this.env, auth.slug),
    )
    const scopes = str(c, 'authorize_scopes') || 'openid email profile'
    return {
      client_id: clientId,
      client_secret: secret,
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
    const details = await this.buildOidcProviderDetails(auth)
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
  secrets: SecretsLoader,
  env: string,
  client?: CognitoIdentityProviderClient,
): CognitoProvisioningService {
  return new CognitoProvisioningService(
    client ?? new CognitoIdentityProviderClient({ region }),
    userPoolId,
    secrets,
    env,
  )
}
