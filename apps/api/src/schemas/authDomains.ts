import type {
  CreateAuthDomainRequest,
  AuthDomainProviderType,
  PatchAuthDomainRequest,
} from '@quiver/types'

const SLUG_MAX = 24
const SLUG_RE = /^[a-z0-9]+$/i
const PROV: ReadonlySet<string> = new Set<AuthDomainProviderType>([
  'cognito_native',
  'oidc_generic',
  'google_workspace',
  'microsoft_entra',
  'saml_generic',
])

function isPlainObject(x: unknown): x is Record<string, unknown> {
  return x !== null && typeof x === 'object' && !Array.isArray(x)
}

function validDomain(s: string): boolean {
  const t = s.trim().toLowerCase()
  if (t.length < 3 || t.length > 255) {
    return false
  }
  if (t.includes(' ') || t.startsWith('.')) {
    return false
  }
  if (!t.includes('.')) {
    return false
  }
  return true
}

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

/**
 * Strips non-persisted sensitive keys for API JSON (DB still stores ARN references).
 */
export function sanitizeProviderConfigForResponse(
  input: Record<string, unknown>,
): Record<string, unknown> {
  const { client_secret: _a, ...rest } = input
  return { ...rest }
}

export function parseCreateAuthDomainBody(
  body: unknown,
): { ok: true; value: CreateAuthDomainRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if (typeof body.domain !== 'string' || !validDomain(body.domain)) {
    return { ok: false, message: 'domain must be a valid email domain' }
  }
  if (typeof body.providerType !== 'string' || !PROV.has(body.providerType)) {
    return { ok: false, message: 'providerType is invalid' }
  }
  if (body.providerConfig == null || !isPlainObject(body.providerConfig)) {
    return { ok: false, message: 'providerConfig must be an object' }
  }
  const errors: string[] = []
  const providerType = body.providerType
  const rawPc = { ...body.providerConfig } as Record<string, unknown>
  if (['oidc_generic', 'google_workspace', 'microsoft_entra'].includes(providerType)) {
    oidcConfigOk(providerType, rawPc, true, errors)
  } else if (providerType === 'saml_generic') {
    samlConfigOk(rawPc, errors)
  } else if (providerType === 'cognito_native') {
    if (Object.keys(rawPc).length > 0) {
      errors.push('cognito_native provider_config must be an empty object')
    }
  }
  if (body.slug != null) {
    if (typeof body.slug !== 'string') {
      return { ok: false, message: 'slug must be a string' }
    }
    if (body.slug.length > SLUG_MAX || !SLUG_RE.test(body.slug)) {
      return { ok: false, message: 'slug must be 1–24 alphanumeric characters' }
    }
  }
  if (errors.length > 0) {
    return { ok: false, message: errors[0]! }
  }
  const out: CreateAuthDomainRequest = {
    domain: body.domain.trim().toLowerCase(),
    providerType: body.providerType as CreateAuthDomainRequest['providerType'],
    providerConfig: rawPc,
    ...(body.slug != null ? { slug: body.slug } : {}),
  }
  return { ok: true, value: out }
}

/**
 * Merges patch into a copy of `base` and validates (full shape after merge).
 */
export function parsePatchAuthDomainBody(
  body: unknown,
  currentProviderType: string,
): { ok: true; value: PatchAuthDomainRequest } | { ok: false; message: string } {
  if (!isPlainObject(body)) {
    return { ok: false, message: 'Request body must be a JSON object' }
  }
  if (body.providerConfig == null || !isPlainObject(body.providerConfig)) {
    return { ok: false, message: 'providerConfig must be an object' }
  }
  const errors: string[] = []
  const rawPc = { ...body.providerConfig } as Record<string, unknown>
  if (['oidc_generic', 'google_workspace', 'microsoft_entra'].includes(currentProviderType)) {
    oidcConfigOk(currentProviderType, rawPc, false, errors)
  } else if (currentProviderType === 'saml_generic') {
    samlConfigOk(rawPc, errors)
  }
  if (errors.length > 0) {
    return { ok: false, message: errors[0]! }
  }
  return { ok: true, value: { providerConfig: rawPc } }
}
