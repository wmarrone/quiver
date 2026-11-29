import { z } from 'zod'
import { emailDomainField, recordUnknown, slugField } from './_fields.js'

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

/** Default OIDC authorize scopes for federated auth domains. */
export const DEFAULT_OIDC_AUTHORIZE_SCOPES = 'openid email profile'

/**
 * Ceiling for an IdP OIDC client secret.
 *
 * Measured 2026-08-22 from live Secrets Manager entries (length only): Entra /
 * generic OIDC secrets in test and prod are 41 characters / 41 bytes. Cap at
 * 256 (~6×) so a longer IdP secret still fits, while staying well under the
 * `EncryptedFieldService` 3072-byte plaintext guard. Oversized values are
 * rejected at the edge with a 400 rather than failing inside KMS.
 */
export const OIDC_CLIENT_SECRET_MAX_LENGTH = 256

/**
 * UTF-8 byte ceiling. Kept equal to the character cap so a multibyte string that
 * still fits the character limit cannot sail past Zod and fail inside KMS
 * (`EncryptedFieldService.MAX_PLAINTEXT_BYTES` is the hard backstop at 3072).
 */
export const OIDC_CLIENT_SECRET_MAX_BYTES = 256

const utf8ByteLength = (value: string): number => new TextEncoder().encode(value).length

const clientSecretField = z
  .string()
  .max(
    OIDC_CLIENT_SECRET_MAX_LENGTH,
    `Client secret must be at most ${OIDC_CLIENT_SECRET_MAX_LENGTH} characters`,
  )
  .refine((v) => utf8ByteLength(v) <= OIDC_CLIENT_SECRET_MAX_BYTES, {
    message: `Client secret must be at most ${OIDC_CLIENT_SECRET_MAX_BYTES} UTF-8 bytes`,
  })

/** Microsoft Entra v2.0 issuer URL pattern (tenant GUID or well-known alias). */
const MICROSOFT_ENTRA_ISSUER_RE =
  /^https:\/\/login\.microsoftonline\.com\/(?:[0-9a-f-]+|common|organizations|consumers)\/v2\.0\/?$/i

function validateMicrosoftEntraIssuer(issuer: string, ctx: z.RefinementCtx, path: string): void {
  if (issuer.length === 0) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: 'Microsoft Entra requires an oidc_issuer URL',
    })
    return
  }
  if (!MICROSOFT_ENTRA_ISSUER_RE.test(issuer)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [path],
      message: 'Must end with /v2.0 (e.g. https://login.microsoftonline.com/{tenant-id}/v2.0)',
    })
  }
}

const domainField = emailDomainField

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
    slug: z.union([slugField, z.literal('')]).optional(),
    clientId: z.string().optional(),
    clientSecret: clientSecretField.optional(),
    oidcIssuer: z.string().optional(),
    authorizeScopes: z.string().optional(),
    metadataUrl: z.string().optional(),
    metadataXml: z.string().optional(),
    idpSignout: z.boolean().optional(),
    allowJitProvisioning: z.boolean().optional(),
    emailOtpLoginEnabled: z.boolean().optional(),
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
        validateMicrosoftEntraIssuer(v.oidcIssuer?.trim() ?? '', ctx, 'oidcIssuer')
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
    if (v.allowJitProvisioning === true && v.providerType === 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allowJitProvisioning'],
        message: 'JIT provisioning is not supported for cognito_native providers',
      })
    }
    if (v.emailOtpLoginEnabled === true && v.providerType !== 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['emailOtpLoginEnabled'],
        message: 'Email OTP sign-in is only supported for cognito_native auth domains',
      })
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
    clientSecret: clientSecretField.optional(),
    oidcIssuer: z.string().optional(),
    authorizeScopes: z.string().optional(),
    metadataUrl: z.string().optional(),
    metadataXml: z.string().optional(),
    idpSignout: z.boolean().optional(),
    allowJitProvisioning: z.boolean().optional(),
    emailOtpLoginEnabled: z.boolean().optional(),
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
      if (v.providerType === 'microsoft_entra') {
        const issuer = v.oidcIssuer?.trim() ?? ''
        if (issuer.length > 0) {
          validateMicrosoftEntraIssuer(issuer, ctx, 'oidcIssuer')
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
    if (v.allowJitProvisioning === true && v.providerType === 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allowJitProvisioning'],
        message: 'JIT provisioning is not supported for cognito_native providers',
      })
    }
    if (v.emailOtpLoginEnabled === true && v.providerType !== 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['emailOtpLoginEnabled'],
        message: 'Email OTP sign-in is only supported for cognito_native auth domains',
      })
    }
  })

export type EditAuthDomainFormValues = z.infer<typeof editAuthDomainFormSchema>

function oidcConfigOk(
  providerType: string,
  pc: Record<string, unknown>,
  requireClientSecret: boolean,
  errors: string[],
): void {
  if (typeof pc.client_id !== 'string' || pc.client_id.trim().length === 0) {
    errors.push('provider_config.client_id is required for OIDC providers')
  }
  if (requireClientSecret) {
    if (typeof pc.client_secret !== 'string' || pc.client_secret.length === 0) {
      errors.push('provider_config.client_secret is required when creating an OIDC provider')
    }
  } else if (pc.client_secret != null && typeof pc.client_secret !== 'string') {
    errors.push('provider_config.client_secret must be a string if present')
  }
  if (
    typeof pc.client_secret === 'string' &&
    pc.client_secret.length > OIDC_CLIENT_SECRET_MAX_LENGTH
  ) {
    errors.push(
      `provider_config.client_secret must be at most ${OIDC_CLIENT_SECRET_MAX_LENGTH} characters`,
    )
  }
  if (
    typeof pc.client_secret === 'string' &&
    utf8ByteLength(pc.client_secret) > OIDC_CLIENT_SECRET_MAX_BYTES
  ) {
    errors.push(
      `provider_config.client_secret must be at most ${OIDC_CLIENT_SECRET_MAX_BYTES} UTF-8 bytes`,
    )
  }
  if (providerType === 'oidc_generic' || providerType === 'google_workspace') {
    if (
      typeof (pc as { oidc_issuer?: unknown }).oidc_issuer === 'string' &&
      (pc as { oidc_issuer: string }).oidc_issuer.length === 0
    ) {
      errors.push('oidc_issuer if present must be non-empty')
    }
  }
  if (providerType === 'microsoft_entra') {
    const hasIssuer =
      typeof (pc as { oidc_issuer?: unknown }).oidc_issuer === 'string' &&
      String((pc as { oidc_issuer: string }).oidc_issuer).length > 0
    if (!hasIssuer) {
      const tid = pc.tenant_id ?? (pc as { tenantId?: unknown }).tenantId
      if (typeof tid !== 'string' || !/^[0-9a-f-]+$/i.test(tid)) {
        errors.push(
          'Microsoft Entra requires tenant_id (or tenantId) or a non-empty oidc_issuer in provider_config',
        )
      }
    }
  }
}

function samlConfigOk(pc: Record<string, unknown>, errors: string[]): void {
  const url = typeof pc.metadata_url === 'string' ? pc.metadata_url : ''
  const file = typeof pc.metadata_file === 'string' ? pc.metadata_file : ''
  if (url.length === 0 && file.length === 0) {
    errors.push('SAML provider_config must include metadata_url or metadata_file')
  }
}

const providerTypeEnum = z.enum([
  'cognito_native',
  'oidc_generic',
  'google_workspace',
  'microsoft_entra',
  'saml_generic',
] as [AuthDomainProviderTypeValue, ...AuthDomainProviderTypeValue[]])

function addFirstProviderError(ctx: z.RefinementCtx, message: string): void {
  ctx.addIssue({
    code: z.ZodIssueCode.custom,
    path: ['providerConfig'],
    message,
  })
}

function validateProviderConfigCreate(
  providerType: AuthDomainProviderTypeValue,
  rawPc: Record<string, unknown>,
  ctx: z.RefinementCtx,
): void {
  const errors: string[] = []
  if (['oidc_generic', 'google_workspace', 'microsoft_entra'].includes(providerType)) {
    oidcConfigOk(providerType, rawPc, true, errors)
  } else if (providerType === 'saml_generic') {
    samlConfigOk(rawPc, errors)
  } else if (providerType === 'cognito_native') {
    if (Object.keys(rawPc).length > 0) {
      errors.push('cognito_native provider_config must be an empty object')
    }
  }
  if (errors.length > 0) {
    addFirstProviderError(ctx, errors[0]!)
  }
}

function validateProviderConfigPatch(
  currentProviderType: string,
  rawPc: Record<string, unknown>,
  ctx: z.RefinementCtx,
): void {
  const errors: string[] = []
  if (['oidc_generic', 'google_workspace', 'microsoft_entra'].includes(currentProviderType)) {
    oidcConfigOk(currentProviderType, rawPc, false, errors)
  } else if (currentProviderType === 'saml_generic') {
    samlConfigOk(rawPc, errors)
  }
  if (errors.length > 0) {
    addFirstProviderError(ctx, errors[0]!)
  }
}

/**
 * POST /api/auth-domains (platform admin) — JSON body, strict. Domain normalized to lowercase in output.
 */
export const createAuthDomainRequestSchema = z
  .object({
    domain: emailDomainField,
    providerType: providerTypeEnum,
    providerConfig: recordUnknown,
    slug: z.preprocess((v) => (v === '' || v == null ? undefined : v), slugField.optional()),
    allowJitProvisioning: z.boolean().optional(),
    emailOtpLoginEnabled: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    const rawPc = { ...data.providerConfig } as Record<string, unknown>
    validateProviderConfigCreate(data.providerType, rawPc, ctx)
    if (data.allowJitProvisioning === true && data.providerType === 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['allowJitProvisioning'],
        message: 'JIT provisioning is not supported for cognito_native providers',
      })
    }
    if (data.emailOtpLoginEnabled === true && data.providerType !== 'cognito_native') {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['emailOtpLoginEnabled'],
        message: 'email_otp_login_enabled is only valid for cognito_native provider_type',
      })
    }
  })

/**
 * PATCH /api/auth-domains body — `providerType` is taken from the stored record.
 * `providerConfig` may be omitted when toggling `allowJitProvisioning` or `emailOtpLoginEnabled`
 * so callers never accidentally overwrite existing IdP config or client secrets.
 */
export function patchAuthDomainRequestSchema(currentProviderType: string) {
  return z
    .object({
      providerConfig: recordUnknown.optional(),
      allowJitProvisioning: z.boolean().optional(),
      emailOtpLoginEnabled: z.boolean().optional(),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (
        data.providerConfig === undefined &&
        data.allowJitProvisioning === undefined &&
        data.emailOtpLoginEnabled === undefined
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message:
            'At least one of providerConfig, allowJitProvisioning, or emailOtpLoginEnabled is required',
        })
        return
      }
      if (data.providerConfig !== undefined) {
        const rawPc = { ...data.providerConfig } as Record<string, unknown>
        validateProviderConfigPatch(currentProviderType, rawPc, ctx)
      }
      if (data.allowJitProvisioning === true && currentProviderType === 'cognito_native') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['allowJitProvisioning'],
          message: 'JIT provisioning is not supported for cognito_native providers',
        })
      }
      if (data.emailOtpLoginEnabled === true && currentProviderType !== 'cognito_native') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['emailOtpLoginEnabled'],
          message: 'email_otp_login_enabled is only valid for cognito_native provider_type',
        })
      }
    })
}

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
