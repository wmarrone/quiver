import { z } from 'zod'

export const AUTH_DOMAIN_PROVIDER_TYPES = [
  'cognito_native',
  'oidc_generic',
  'google_workspace',
  'microsoft_entra',
  'saml_generic',
] as const

export type AuthDomainProviderTypeValue = (typeof AUTH_DOMAIN_PROVIDER_TYPES)[number]

export const AUTH_DOMAIN_SYNC_STATUSES = [
  'unverified',
  'verifying',
  'verified',
  'provisioning',
  'active',
  'deprovisioning',
  'inactive',
] as const

export type AuthDomainSyncStatusValue = (typeof AUTH_DOMAIN_SYNC_STATUSES)[number]

const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i

const slugField = z
  .string()
  .min(1, 'slug must be 1–24 alphanumeric characters')
  .max(SLUG_MAX, 'slug must be 1–24 alphanumeric characters')
  .regex(SLUG_RE, 'slug must be 1–24 alphanumeric characters')

const domainField = z
  .string()
  .trim()
  .min(3, 'domain must be a valid email domain')
  .max(255, 'domain is too long')
  .refine((s) => s.includes('.') && !s.startsWith('.') && !s.includes(' '), {
    message: 'domain must be a valid email domain',
  })

const providerTypeField = z.enum(AUTH_DOMAIN_PROVIDER_TYPES)

/**
 * Mirrors the wizard fields shown to the admin. The Zod shape is intentionally flat
 * because the form uses a single react-hook-form instance; provider-type-conditional
 * validation is handled by `superRefine`.
 */
export const createAuthDomainFormSchema = z
  .object({
    domain: domainField,
    providerType: providerTypeField,
    slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
    clientId: z.string().optional(),
    clientSecret: z.string().optional(),
    oidcIssuer: z.string().optional(),
    authorizeScopes: z.string().optional(),
    metadataUrl: z.string().optional(),
    metadataXml: z.string().optional(),
    idpSignout: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const isOidc =
      v.providerType === 'oidc_generic' ||
      v.providerType === 'google_workspace' ||
      v.providerType === 'microsoft_entra'
    if (isOidc) {
      if (v.clientId == null || v.clientId.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['clientId'],
          message: 'Client ID is required for OIDC providers',
        })
      }
      if (v.clientSecret == null || v.clientSecret.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['clientSecret'],
          message: 'Client secret is required when creating an OIDC provider',
        })
      }
      if (v.providerType === 'microsoft_entra') {
        const issuer = v.oidcIssuer?.trim() ?? ''
        if (issuer.length === 0) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['oidcIssuer'],
            message: 'Microsoft Entra requires an oidc_issuer URL',
          })
        }
      }
    }
    if (v.providerType === 'saml_generic') {
      const url = v.metadataUrl?.trim() ?? ''
      const xml = v.metadataXml?.trim() ?? ''
      if (url.length === 0 && xml.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['metadataUrl'],
          message: 'SAML providers require metadata_url or metadata_xml',
        })
      }
    }
  })

export type CreateAuthDomainFormValues = z.infer<typeof createAuthDomainFormSchema>

/**
 * Edit form: only fields that map to provider_config patch are present. The form
 * does not allow changing domain / providerType (matches PATCH endpoint).
 */
export const editAuthDomainFormSchema = z
  .object({
    providerType: providerTypeField,
    clientId: z.string().optional(),
    clientSecret: z.string().optional(),
    oidcIssuer: z.string().optional(),
    authorizeScopes: z.string().optional(),
    metadataUrl: z.string().optional(),
    metadataXml: z.string().optional(),
    idpSignout: z.boolean().optional(),
  })
  .superRefine((v, ctx) => {
    const isOidc =
      v.providerType === 'oidc_generic' ||
      v.providerType === 'google_workspace' ||
      v.providerType === 'microsoft_entra'
    if (isOidc) {
      if (v.clientId == null || v.clientId.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['clientId'],
          message: 'Client ID is required for OIDC providers',
        })
      }
    }
    if (v.providerType === 'saml_generic') {
      const url = v.metadataUrl?.trim() ?? ''
      const xml = v.metadataXml?.trim() ?? ''
      if (url.length === 0 && xml.length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['metadataUrl'],
          message: 'SAML providers require metadata_url or metadata_xml',
        })
      }
    }
  })

export type EditAuthDomainFormValues = z.infer<typeof editAuthDomainFormSchema>

/**
 * Translate flat form values into the API `providerConfig` payload.
 * Returns an empty object for `cognito_native`.
 */
export function buildProviderConfig(
  values:
    | Pick<
        CreateAuthDomainFormValues,
        | 'providerType'
        | 'clientId'
        | 'clientSecret'
        | 'oidcIssuer'
        | 'authorizeScopes'
        | 'metadataUrl'
        | 'metadataXml'
        | 'idpSignout'
      >
    | Pick<
        EditAuthDomainFormValues,
        | 'providerType'
        | 'clientId'
        | 'clientSecret'
        | 'oidcIssuer'
        | 'authorizeScopes'
        | 'metadataUrl'
        | 'metadataXml'
        | 'idpSignout'
      >,
): Record<string, unknown> {
  const isOidc =
    values.providerType === 'oidc_generic' ||
    values.providerType === 'google_workspace' ||
    values.providerType === 'microsoft_entra'
  if (isOidc) {
    const config: Record<string, unknown> = {}
    if (values.clientId != null && values.clientId.trim().length > 0) {
      config.client_id = values.clientId.trim()
    }
    if (values.clientSecret != null && values.clientSecret.length > 0) {
      config.client_secret = values.clientSecret
    }
    if (values.oidcIssuer != null && values.oidcIssuer.trim().length > 0) {
      config.oidc_issuer = values.oidcIssuer.trim()
    }
    if (values.authorizeScopes != null && values.authorizeScopes.trim().length > 0) {
      config.authorize_scopes = values.authorizeScopes.trim()
    }
    return config
  }
  if (values.providerType === 'saml_generic') {
    const config: Record<string, unknown> = {}
    if (values.metadataUrl != null && values.metadataUrl.trim().length > 0) {
      config.metadata_url = values.metadataUrl.trim()
    }
    if (values.metadataXml != null && values.metadataXml.trim().length > 0) {
      config.metadata_xml = values.metadataXml.trim()
    }
    if (values.idpSignout === true) {
      config.idp_signout = true
    }
    return config
  }
  return {}
}
