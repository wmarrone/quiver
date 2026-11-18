import {
  AUTO_SYNC_INTERVAL_MAX_MINUTES,
  AUTO_SYNC_INTERVAL_MIN_MINUTES,
  bullseyeDefaultChartSchema,
  type BullseyeDefaultChart,
} from '@quiver/types'
import type { ZodType } from 'zod'
import { resolveNoahEsTarget, type NoahEsTargetBundle } from '../services/noahEs/noahEsTargets'

/**
 * Injected at container startup (ECS + Secrets Manager) — never hardcode in image.
 * @see docs/identity-and-auth-architecture.md §10.1, §10.4
 */
export function getAwsRegion(): string {
  return process.env.AWS_REGION ?? process.env.AWS_DEFAULT_REGION ?? 'us-east-2'
}

/**
 * Per-environment app-fields CMK for direct KMS Encrypt/Decrypt of org-scoped DB columns.
 * Fail-closed — inject via APP_FIELDS_KMS_KEY_ARN (test/scratch key locally; never prod).
 * @see docs/adr/0005-application-field-encryption.md
 */
export function getAppFieldsKmsKeyArn(): string {
  const arn = process.env.APP_FIELDS_KMS_KEY_ARN
  if (arn == null || arn.length === 0) {
    throw new Error('APP_FIELDS_KMS_KEY_ARN is required for application field encryption')
  }
  return arn
}

export function getCognitoUserPoolId(): string {
  const id = process.env.COGNITO_USER_POOL_ID
  if (id == null || id.length === 0) {
    throw new Error('COGNITO_USER_POOL_ID is required for Cognito and JWT verification')
  }
  return id
}

export function getCognitoAppClientId(): string {
  const id = process.env.COGNITO_APP_CLIENT_ID
  if (id == null || id.length === 0) {
    throw new Error('COGNITO_APP_CLIENT_ID is required for JWT verification')
  }
  return id
}

/** Assistant app client id. Unset locally until Terraform is applied. */
export function getCognitoAssistantAppClientId(): string | null {
  const id = process.env.COGNITO_ASSISTANT_APP_CLIENT_ID
  if (id == null || id.trim().length === 0) return null
  return id.trim()
}

/**
 * `PLATFORM_ASSISTANT_MCP` wins only when it is exactly `true` or `false`.
 * Empty or any other value is not an override.
 */
export function readPlatformAssistantMcpOverride(): boolean | undefined {
  return readExactBooleanEnv('PLATFORM_ASSISTANT_MCP')
}

/** `PLATFORM_ASSISTANT_MCP_WRITE` wins only when it is exactly `true` or `false`. */
export function readPlatformAssistantMcpWriteOverride(): boolean | undefined {
  return readExactBooleanEnv('PLATFORM_ASSISTANT_MCP_WRITE')
}

function readExactBooleanEnv(name: string): boolean | undefined {
  const raw = process.env[name]
  if (raw == null || raw.length === 0) return undefined
  if (raw === 'true') return true
  if (raw === 'false') return false
  return undefined
}

/**
 * An integer env value, including 0 and negatives. Unset is not an override.
 * Anything else is invalid and the limiter refuses the call.
 */
export function readAssistantLimitEnv(name: string): number | 'invalid' | undefined {
  const raw = process.env[name]
  if (raw == null || raw.length === 0) return undefined
  if (!/^-?\d+$/.test(raw)) return 'invalid'
  const value = Number(raw)
  return Number.isSafeInteger(value) ? value : 'invalid'
}

export type AssistantRedirectEntry = { uri: string; displayName: string }

/**
 * Exact https redirect URIs for the assistant connector.
 * Entries are `https://host/path|Display Name`, comma-separated. The display name is the
 * label on the consent page. Empty allows no connector. Read at boot, so an invalid
 * entry stops the API from starting.
 * Loopback (`http://localhost`) callbacks are rejected, so Claude Code and Grok Bot
 * desktop cannot connect. Known callbacks: `services/assistant/assistantConnectors.ts`.
 */
export function getAssistantOauthRedirectAllowlist(): AssistantRedirectEntry[] {
  const raw = process.env.ASSISTANT_OAUTH_REDIRECT_URIS ?? ''
  if (raw.trim().length === 0) return []
  const entries: AssistantRedirectEntry[] = []
  for (const part of raw.split(',')) {
    const trimmed = part.trim()
    if (trimmed.length === 0) continue
    const pipe = trimmed.indexOf('|')
    if (pipe <= 0 || pipe === trimmed.length - 1) {
      throw new Error(
        'ASSISTANT_OAUTH_REDIRECT_URIS entries must be https://host/path|Display Name',
      )
    }
    const uri = trimmed.slice(0, pipe).trim()
    const displayName = trimmed.slice(pipe + 1).trim()
    if (displayName.length === 0 || displayName.includes('|') || displayName.includes(',')) {
      throw new Error('Assistant redirect display name cannot contain a comma or pipe')
    }
    assertAssistantRedirectUri(uri)
    entries.push({ uri, displayName })
  }
  return entries
}

function assertAssistantRedirectUri(uri: string): void {
  if (uri.includes('*')) {
    throw new Error('Assistant redirect URIs cannot contain a wildcard')
  }
  let parsed: URL
  try {
    parsed = new URL(uri)
  } catch {
    throw new Error('Assistant redirect URI is not a URL')
  }
  if (parsed.protocol !== 'https:') {
    throw new Error('Assistant redirect URIs must be https')
  }
  if (parsed.username.length > 0 || parsed.password.length > 0) {
    throw new Error('Assistant redirect URIs cannot include userinfo')
  }
  if (parsed.search.length > 0 || parsed.hash.length > 0) {
    throw new Error('Assistant redirect URIs cannot include a query or fragment')
  }
}

/** Deployment stage, e.g. `prod` / `staging` — used in Secrets Manager secret name prefixes. */
export function getEnvName(): string {
  const n = process.env.QUIVER_ENV ?? process.env.ENV_NAME
  if (n == null || n.length === 0) {
    return 'dev'
  }
  return n
}

/** Dev/test only: `*.example.com` auth domains skip DNS/Cognito and block login routing. */
export function isImpersonationAuthDomainsEnabled(): boolean {
  const env = getEnvName()
  return env === 'dev' || env === 'test'
}

/**
 * Human-readable build version surfaced in the `X-Quiver-Version` response
 * header and the `/healthz` body. Set by the deploy workflow from
 * `git describe --tags --always --dirty` and threaded through Terraform's
 * `api_version` variable into the ECS task definition. Defaults to `dev`
 * for local runs where the env var is unset.
 */
/**
 * Git commit of the running image. The deploy workflow sets `QUIVER_COMMIT_SHA`
 * from `GITHUB_SHA`. This is not parsed out of the calver image tag.
 */
export function getCommitSha(): string | null {
  const sha = process.env.QUIVER_COMMIT_SHA
  if (sha == null || sha.trim().length === 0) return null
  return sha.trim()
}

export function getAppVersion(): string {
  const v = process.env.QUIVER_VERSION
  if (v == null || v.length === 0) {
    return 'dev'
  }
  return v
}

/** e.g. `https://your-domain.auth.region.amazoncognito.com` or `https://auth.brand.com` (no path). */
export function getCognitoOAuthBaseUrl(): string {
  const u = process.env.COGNITO_OAUTH_BASE_URL
  if (u == null || u.length === 0) {
    throw new Error(
      'COGNITO_OAUTH_BASE_URL is required (Cognito managed login / OAuth2 base URL, no path)',
    )
  }
  return u.replace(/\/$/, '')
}

/** Public origin of this API, used for `redirect_uri` and cookie defaults, e.g. `https://api.brand.com`. */
export function getApiPublicBaseUrl(): string {
  const u = process.env.API_PUBLIC_BASE_URL
  if (u == null || u.length === 0) {
    return 'http://localhost:3000'
  }
  return u.replace(/\/$/, '')
}

/** Comma-separated hostnames allowed for `next` / post-login redirect (e.g. `app.brand.com,localhost:3001`). */
export function getAuthRedirectAllowlistHosts(): Set<string> {
  const raw = process.env.AUTH_REDIRECT_HOST_ALLOWLIST ?? 'localhost,localhost:3000,localhost:3001'
  const s = new Set<string>()
  for (const p of raw.split(',')) {
    const h = p.trim().toLowerCase()
    if (h.length > 0) s.add(h)
  }
  return s
}

/** Default SPA URL when `next` is omitted, must match allowlist. */
export function getDefaultPostLoginPath(): string {
  return process.env.AUTH_DEFAULT_NEXT_PATH ?? '/'
}

export function getSessionCookieName(): string {
  return process.env.SESSION_COOKIE_NAME ?? 'quiver.sid'
}

/**
 * Whether the session cookie should be `Secure`.
 * Defaults to `true` in production; set `SESSION_COOKIE_SECURE=false` in local dev
 * when running over plain HTTP (no TLS proxy).
 */
export function getSessionCookieSecure(): boolean {
  const v = process.env.SESSION_COOKIE_SECURE
  if (v != null && v.toLowerCase() === 'false') return false
  return true
}

/** `Domain` Set-Cookie attribute; unset in dev. */
export function getSessionCookieDomain(): string | undefined {
  const d = process.env.SESSION_COOKIE_DOMAIN
  if (d == null || d.length === 0) {
    return undefined
  }
  return d
}

/** Suno partner API base URL (no trailing slash). */
export function getSunoApiBaseUrl(): string {
  const u = process.env.SUNO_API_BASE_URL
  if (u == null || u.length === 0) {
    return 'https://prod.suno.tech'
  }
  return u.replace(/\/$/, '')
}

/**
 * Explicit env override for `SUNO_API_BASE_URL`, or `undefined` when unset/empty.
 * Used by PlatformSettingsService so env > DB > default can distinguish "unset"
 * from "set to the catalog default."
 */
export function readSunoApiBaseUrlOverride(): string | undefined {
  const u = process.env.SUNO_API_BASE_URL
  if (u == null || u.length === 0) {
    return undefined
  }
  return u.replace(/\/$/, '')
}

/** Suno web-app origin (no trailing slash). Used to build patient and appointment deep links. */
export function getSunoAppBaseUrl(): string {
  const u = process.env.SUNO_APP_BASE_URL
  if (u == null || u.length === 0) {
    return 'https://app.suno.tech'
  }
  return u.replace(/\/$/, '')
}

/**
 * Explicit env override for `SUNO_APP_BASE_URL`, or `undefined` when unset/empty.
 */
export function readSunoAppBaseUrlOverride(): string | undefined {
  const u = process.env.SUNO_APP_BASE_URL
  if (u == null || u.length === 0) {
    return undefined
  }
  return u.replace(/\/$/, '')
}

/** Pause between successful Suno list pages during harvest (ms). */
export function getSunoApiPageDelayMs(): number {
  const n = parseInt(process.env.SUNO_API_PAGE_DELAY_MS ?? '1000', 10)
  return Number.isFinite(n) && n >= 0 ? n : 1000
}

/** Explicit env override for `SUNO_API_PAGE_DELAY_MS`, or `undefined` when unset/empty. */
export function readSunoApiPageDelayMsOverride(): number | undefined {
  const raw = process.env.SUNO_API_PAGE_DELAY_MS
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 0 ? n : undefined
}

/** Max retries per request for 5xx / network errors. */
export function getSunoApiMaxRetries(): number {
  const n = parseInt(process.env.SUNO_API_MAX_RETRIES ?? '5', 10)
  return Number.isFinite(n) && n > 0 ? n : 5
}

/** Explicit env override for `SUNO_API_MAX_RETRIES`, or `undefined` when unset/empty. */
export function readSunoApiMaxRetriesOverride(): number | undefined {
  const raw = process.env.SUNO_API_MAX_RETRIES
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/** Max retries per request when Suno returns 429 (each page can wait up to ~60s). */
export function getSunoApiRateLimitMaxRetries(): number {
  const n = parseInt(process.env.SUNO_API_RATE_LIMIT_MAX_RETRIES ?? '12', 10)
  return Number.isFinite(n) && n > 0 ? n : 12
}

/** Explicit env override for `SUNO_API_RATE_LIMIT_MAX_RETRIES`, or `undefined` when unset/empty. */
export function readSunoApiRateLimitMaxRetriesOverride(): number | undefined {
  const raw = process.env.SUNO_API_RATE_LIMIT_MAX_RETRIES
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n > 0 ? n : undefined
}

/**
 * Explicit env override for `SUNO_AUTO_SYNC_INTERVAL_MINUTES`, or `undefined` when
 * unset/empty. The effective value is read through `PlatformSettingsService`
 * (catalog key `suno.autoSyncIntervalMinutes`), never from this module directly.
 */
export function readSunoAutoSyncIntervalMinutesOverride(): number | undefined {
  const raw = process.env.SUNO_AUTO_SYNC_INTERVAL_MINUTES
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) &&
    n >= AUTO_SYNC_INTERVAL_MIN_MINUTES &&
    n <= AUTO_SYNC_INTERVAL_MAX_MINUTES
    ? n
    : undefined
}

/**
 * Explicit env override for `SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT`, or
 * `undefined` when unset/empty. Effective value is read through
 * `PlatformSettingsService`.
 */
export function readSunoScheduledHarvestMaxConcurrentOverride(): number | undefined {
  const raw = process.env.SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 1 && n <= 16 ? n : undefined
}

/**
 * Explicit env override for `SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT_HEAVY`, or
 * `undefined` when unset/empty. Effective value is read through
 * `PlatformSettingsService`.
 */
export function readSunoScheduledHarvestMaxConcurrentHeavyOverride(): number | undefined {
  const raw = process.env.SUNO_SCHEDULED_HARVEST_MAX_CONCURRENT_HEAVY
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 1 && n <= 16 ? n : undefined
}

export function readWorkQueueMaxConcurrentHeavyOverride(): number | undefined {
  const raw = process.env.WORK_QUEUE_MAX_CONCURRENT_HEAVY
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 1 && n <= 16 ? n : undefined
}

export function readSunoFileFeedMissingTypeGraceHoursOverride(): number | undefined {
  const raw = process.env.SUNO_FILE_FEED_MISSING_TYPE_GRACE_HOURS
  if (raw == null || raw.length === 0) {
    return undefined
  }
  const n = parseInt(raw, 10)
  return Number.isFinite(n) && n >= 1 && n <= 72 ? n : undefined
}

/** Unset is valid on the API — inbox returns “file relay not configured.” */
export function tryGetFileRelayBucket(): string | null {
  const name = process.env.FILE_RELAY_BUCKET
  if (name == null || name.length === 0) {
    return null
  }
  return name
}

export function getFileRelayBucket(): string {
  const name = tryGetFileRelayBucket()
  if (name == null) {
    throw new Error('FILE_RELAY_BUCKET is required for the Suno split job')
  }
  return name
}

export function getFileRelayBackend(): 's3' | 'fs' {
  const raw = process.env.FILE_RELAY_BACKEND
  if (raw == null || raw.length === 0) {
    return 's3'
  }
  if (raw === 's3' || raw === 'fs') {
    return raw
  }
  throw new Error('FILE_RELAY_BACKEND must be s3 or fs')
}

/** Absolute bucket-root path when `FILE_RELAY_BACKEND=fs`. Empty/unset is undefined. */
export function getFileRelayRoot(): string | undefined {
  const raw = process.env.FILE_RELAY_ROOT
  if (raw == null || raw.length === 0) {
    return undefined
  }
  return raw
}

/**
 * Optional override of the inbound stability window in milliseconds.
 * `0` is valid (local replay). Invalid or negative values fail loud.
 */
export function readSunoInboundStabilityMsOverride(): number | undefined {
  const raw = process.env.SUNO_INBOUND_STABILITY_MS
  if (raw == null || raw.length === 0) {
    return undefined
  }
  if (!/^\d+$/.test(raw)) {
    throw new Error('SUNO_INBOUND_STABILITY_MS must be an integer >= 0')
  }
  return parseInt(raw, 10)
}

/** SPA origin for default `next` and relative `next` paths. */
export function getSpaBaseUrl(): string {
  const u = process.env.SPA_BASE_URL
  if (u == null || u.length === 0) {
    return 'http://localhost:3001'
  }
  return u.replace(/\/$/, '')
}

/** Guest delivery app origins allowed for `/guest/*` CORS (comma-separated). */
export function getGuestAppOrigins(): string[] {
  const raw =
    process.env.GUEST_APP_ORIGINS ??
    'http://localhost:3002,http://localhost:3003,https://care.arwaud.com,https://apex.arwaud.com,https://care.arrowaud.io,https://apex.arrowaud.io'
  return raw
    .split(',')
    .map((s) => s.trim().replace(/\/$/, ''))
    .filter((s) => s.length > 0)
}

const GUEST_CARE_LOCAL_BASE_URL = 'http://localhost:3002'
const GUEST_APEX_LOCAL_BASE_URL = 'http://localhost:3003'

export function getGuestCareBaseUrl(): string {
  const u = process.env.GUEST_CARE_BASE_URL
  if (u != null && u.length > 0) return u.replace(/\/$/, '')
  const env = getEnvName()
  if (env === 'dev') {
    return GUEST_CARE_LOCAL_BASE_URL
  }
  const origins = getGuestAppOrigins()
  const care = origins.find((o) => o.includes('care.'))
  return care ?? GUEST_CARE_LOCAL_BASE_URL
}

export function getGuestApexBaseUrl(): string {
  const u = process.env.GUEST_APEX_BASE_URL
  if (u != null && u.length > 0) return u.replace(/\/$/, '')
  const env = getEnvName()
  if (env === 'dev') {
    return GUEST_APEX_LOCAL_BASE_URL
  }
  const origins = getGuestAppOrigins()
  const apex = origins.find((o) => o.includes('apex.'))
  return apex ?? GUEST_APEX_LOCAL_BASE_URL
}

export function getGuestDeliveryOriginForAssignment(assignment: {
  deliveryApp: 'care' | 'apex'
}): string {
  return assignment.deliveryApp === 'care' ? getGuestCareBaseUrl() : getGuestApexBaseUrl()
}

export function buildGuestMagicLinkUrl(
  assignment: { slug: string; deliveryApp: 'care' | 'apex' },
  rawToken: string,
): string {
  const base = getGuestDeliveryOriginForAssignment(assignment)
  return `${base}/g/${assignment.slug}?t=${encodeURIComponent(rawToken)}`
}

export function getGuestSessionCookieName(): string {
  return process.env.GUEST_SESSION_COOKIE_NAME ?? 'quiver.guest.sid'
}

export function getGuestSessionMaxAgeMs(): number {
  const n = parseInt(process.env.GUEST_SESSION_MAX_AGE_MS ?? String(30 * 60 * 1000), 10)
  return Number.isFinite(n) && n > 0 ? n : 30 * 60 * 1000
}

/** Kiosk grant lifetime (ms). Default 4h — see `DEFAULT_KIOSK_GRANT_TTL_MS`. */
export function getGuestKioskGrantTtlMs(): number {
  const fallback = 4 * 60 * 60 * 1000
  const n = parseInt(process.env.GUEST_KIOSK_GRANT_TTL_MS ?? String(fallback), 10)
  return Number.isFinite(n) && n > 0 ? n : fallback
}

/** SES from address for workflow emails. Falls back to noreply@domain from API base. */
export function getSesFromAddress(): string {
  const from = process.env.SES_FROM_ADDRESS
  if (from != null && from.length > 0) return from
  return 'noreply@arrowaud.io'
}

/** Optional SES identity ARN for SendEmail SourceArn scoping. */
export function getSesIdentityArn(): string | null {
  const arn = process.env.SES_IDENTITY_ARN
  if (arn == null || arn.length === 0) return null
  return arn
}

/**
 * Returns true if the request origin is allowed for the given path prefix.
 */
export function isCorsOriginAllowed(origin: string | undefined, path: string): boolean {
  if (origin == null || origin.length === 0) return false
  const normalized = origin.replace(/\/$/, '')
  if (path.startsWith('/guest')) {
    return getGuestAppOrigins().includes(normalized)
  }
  if (path.startsWith('/api') || path.startsWith('/auth')) {
    return normalized === getSpaBaseUrl()
  }
  return normalized === getSpaBaseUrl()
}

/**
 * `audit_log.actor_org_id` is required. Use for pre-login audit rows (e.g. unknown user).
 * Point at a system org in production; dev defaults to 1.
 */
export function getAuthSystemAuditOrgId(): number {
  const raw = process.env.AUTH_SYSTEM_AUDIT_ORG_ID
  if (raw == null || raw.length === 0) {
    return 1
  }
  const n = parseInt(raw, 10)
  if (Number.isNaN(n) || n < 1) {
    return 1
  }
  return n
}

const DEFAULT_BACKFILL_EPOCH = new Date(Date.now() - 5 * 365.25 * 24 * 60 * 60 * 1000)

/** Earliest appointment moment to backfill; override via `SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH`. */
export function getSunoAppointmentBackfillEarliestEpoch(): Date {
  const raw = process.env.SUNO_APPOINTMENT_BACKFILL_EARLIEST_EPOCH
  if (raw == null || raw.length === 0) {
    return DEFAULT_BACKFILL_EPOCH
  }
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return DEFAULT_BACKFILL_EPOCH
  }
  return parsed
}

/** Patients processed per harvest run for NOAH clinical sync (default 10). */
export function getSunoNoahPatientBatchSize(): number {
  const n = parseInt(process.env.SUNO_NOAH_PATIENT_BATCH_SIZE ?? '10', 10)
  return Number.isFinite(n) && n > 0 ? n : 10
}

/** Max milliseconds to spend decoding a single NOAH action (default 5000). */
export function getSunoNoahDecodeTimeoutMs(): number {
  const n = parseInt(process.env.SUNO_NOAH_DECODE_TIMEOUT_MS ?? '5000', 10)
  return Number.isFinite(n) && n > 0 ? n : 5000
}

/**
 * Operational documents S3 bucket name (KMS-encrypted).
 * @see docs/operational-documents-storage.md
 */
export function getDocumentsBucketName(): string {
  const name = process.env.DOCUMENTS_BUCKET_NAME
  if (name == null || name.length === 0) {
    throw new Error('DOCUMENTS_BUCKET_NAME is required for operational document storage')
  }
  return name
}

/** Presigned upload TTL in seconds (default 5 minutes). Above 900 refuses to start. */
export function getDocumentsUrlTtlSeconds(): number {
  const n = parseInt(process.env.DOCUMENTS_URL_TTL_SECONDS ?? '300', 10)
  if (Number.isFinite(n) && n > 900) {
    throw new Error('DOCUMENTS_URL_TTL_SECONDS must be 900 or less')
  }
  return Number.isFinite(n) && n > 0 ? n : 300
}

/** Agent download links never last longer than 300 seconds. */
export function getDocumentsDownloadTtlSeconds(): number {
  return Math.min(getDocumentsUrlTtlSeconds(), 300)
}

/**
 * When true, a planner hours read may write missing hours cells on the request
 * path. When false, the nightly precompute owns hours fills and a missing cell
 * contributes 0. Cohort reads never write, in any environment and for any value
 * of this flag.
 * Default: true outside prod; false in prod once nightly precompute is live.
 * In prod a missing or unparseable value is off. Only `true` and `false` parse.
 *
 * This gates the hours request path only. `precomputeAllOrgs` materializes hours
 * and cohorts unconditionally, so the flag never has to be set on the job.
 */
export function isVcpPlannerLazyMaterialize(): boolean {
  const raw = process.env.VCP_PLANNER_LAZY_MATERIALIZE?.trim() ?? ''
  if (raw.length === 0) {
    return getEnvName() !== 'prod'
  }
  const normalized = raw.toLowerCase()
  if (normalized === 'true') return true
  if (normalized === 'false') return false
  return getEnvName() !== 'prod'
}

/**
 * `qa` or `us`. Empty and unknown names fail closed. Hosts live in noahEsTargets.
 * Client id and secret are not config.
 */
export function getNoahEsHimsaTarget(): NoahEsTargetBundle {
  return resolveNoahEsTarget(process.env.HIMSA_NOAH_ES_TARGET ?? '')
}

/** Reject JSON env overrides longer than this before `JSON.parse`. */
export const JSON_ENV_OVERRIDE_MAX_LENGTH = 1024

export type JsonEnvOverride<T> =
  | { kind: 'unset' }
  | { kind: 'ok'; value: T }
  | { kind: 'rejected'; reason: 'too_long' | 'parse' | 'schema' }

const jsonEnvCache = new Map<string, { raw: string; result: JsonEnvOverride<unknown> }>()

/**
 * Read one JSON environment override. Unset and empty are `unset` (no warning).
 * The parse is memoized on the raw string. Callers warn from a `rejected` result.
 */
export function readJsonEnvOverride<T>(envVar: string, schema: ZodType<T>): JsonEnvOverride<T> {
  const raw = process.env[envVar]
  if (raw == null || raw.length === 0) return { kind: 'unset' }
  const cached = jsonEnvCache.get(envVar)
  if (cached != null && cached.raw === raw) return cached.result as JsonEnvOverride<T>

  let result: JsonEnvOverride<T>
  if (raw.length > JSON_ENV_OVERRIDE_MAX_LENGTH) {
    result = { kind: 'rejected', reason: 'too_long' }
  } else {
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch {
      result = { kind: 'rejected', reason: 'parse' }
      jsonEnvCache.set(envVar, { raw, result })
      return result
    }
    const checked = schema.safeParse(parsed)
    result = checked.success
      ? { kind: 'ok', value: checked.data }
      : { kind: 'rejected', reason: 'schema' }
  }
  jsonEnvCache.set(envVar, { raw, result })
  return result
}

export function resetJsonEnvOverrideForTests(): void {
  jsonEnvCache.clear()
}

export function readBullseyeDefaultChartOverride(): JsonEnvOverride<BullseyeDefaultChart> {
  return readJsonEnvOverride('BULLSEYE_DEFAULT_CHART', bullseyeDefaultChartSchema)
}

/**
 * Optional path to the hash-pinned audiogram SPL-to-HL reference table JSON.
 * Empty or unset keeps SPL-to-HL conversion off.
 */
export function getAudgReferenceTablePath(): string | null {
  const raw = process.env.AUDG_REFERENCE_TABLE_PATH?.trim() ?? ''
  return raw.length > 0 ? raw : null
}
