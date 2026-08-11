import { type SecretsManagerClient, GetSecretValueCommand } from '@aws-sdk/client-secrets-manager'

type CacheEntry = { value: string; deadline: number }

/**
 * In-memory cache with TTL (default 5m). Forced refresh bypasses TTL.
 * Rotation-safe: call with `forceRefresh: true` after secret rotation.
 * @see docs/identity-and-auth-architecture.md §10.2
 */
export class SecretsLoader {
  private readonly cache = new Map<string, CacheEntry>()
  private readonly defaultTtlMs: number
  private readonly maxEntries: number
  private accessOrder: string[] = []

  constructor(
    private readonly client: SecretsManagerClient,
    options?: { defaultTtlMs?: number; maxEntries?: number },
  ) {
    this.defaultTtlMs = options?.defaultTtlMs ?? 5 * 60 * 1000
    this.maxEntries = options?.maxEntries ?? 200
  }

  static secretNameDbCredentials(env: string): string {
    return `quiver/${env}/db-credentials`
  }

  static secretNameSessionSecret(env: string): string {
    return `quiver/${env}/session-secret`
  }

  static secretNameCognitoAppClient(env: string): string {
    return `quiver/${env}/cognito-app-client`
  }

  /** Per-IdP client secret (see docs/identity-and-auth-architecture.md §10.2). */
  static secretNameAuthDomainClientSecret(env: string, authDomainSlug: string): string {
    return `quiver/${env}/auth-domain/${authDomainSlug}/client_secret`
  }

  /** Per-org EHR API bearer token (see docs/cdr-ingest-and-clinical-review-operations.md). */
  static secretNameOrgEhrBearerToken(env: string, orgSlug: string, ehrKey: string): string {
    return `quiver/${env}/org/${orgSlug}/ehr/${ehrKey}/bearer_token`
  }

  /** Per-org IWMS external credential (username/password JSON). */
  static secretNameOrgExternalCredential(
    env: string,
    orgSlug: string,
    credentialSlug: string,
  ): string {
    return `quiver/${env}/org/${orgSlug}/external-credential/${credentialSlug}`
  }

  async getSecretString(
    secretId: string,
    options?: { forceRefresh?: boolean; ttlMs?: number },
  ): Promise<string> {
    if (options?.forceRefresh) {
      this.cache.delete(secretId)
    } else {
      const hit = this.cache.get(secretId)
      if (hit && Date.now() < hit.deadline) {
        this.touchLru(secretId)
        return hit.value
      }
    }

    const out = await this.client.send(new GetSecretValueCommand({ SecretId: secretId }))
    if (out.SecretString == null) {
      throw new Error(`Secret ${secretId} has no SecretString (binary secret not supported here)`)
    }
    this.put(secretId, out.SecretString, options?.ttlMs ?? this.defaultTtlMs)
    return out.SecretString
  }

  async getJson<T = Record<string, unknown>>(
    secretId: string,
    options?: { forceRefresh?: boolean; ttlMs?: number },
  ): Promise<T> {
    const raw = await this.getSecretString(secretId, options)
    return JSON.parse(raw) as T
  }

  /** Test hook / emergency cache bust. */
  clearCache(): void {
    this.cache.clear()
    this.accessOrder = []
  }

  private put(secretId: string, value: string, ttlMs: number): void {
    if (this.cache.size >= this.maxEntries && !this.cache.has(secretId)) {
      const evict = this.accessOrder.shift()
      if (evict != null) {
        this.cache.delete(evict)
      }
    }
    this.cache.set(secretId, { value, deadline: Date.now() + ttlMs })
    this.touchLru(secretId)
  }

  private touchLru(secretId: string): void {
    this.accessOrder = this.accessOrder.filter((k) => k !== secretId)
    this.accessOrder.push(secretId)
  }
}
