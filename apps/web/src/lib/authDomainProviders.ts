import { AUTH_DOMAIN_PROVIDER_TYPES, type AuthDomainProviderTypeValue } from '@quiver/types'

const PROVIDER_LABELS: Record<AuthDomainProviderTypeValue, string> = {
  cognito_native: 'Cognito-native',
  oidc_generic: 'OIDC (generic)',
  google_workspace: 'Google Workspace',
  microsoft_entra: 'Microsoft Entra',
  saml_generic: 'SAML (generic)',
}

export const PROVIDER_OPTIONS: ReadonlyArray<{
  code: AuthDomainProviderTypeValue
  label: string
}> = AUTH_DOMAIN_PROVIDER_TYPES.map((code) => ({
  code,
  label: PROVIDER_LABELS[code],
}))

export function isOidcProvider(p: string): boolean {
  return p === 'oidc_generic' || p === 'google_workspace' || p === 'microsoft_entra'
}

export function isSamlProvider(p: string): boolean {
  return p === 'saml_generic'
}

export function isCognitoNative(p: string): boolean {
  return p === 'cognito_native'
}
