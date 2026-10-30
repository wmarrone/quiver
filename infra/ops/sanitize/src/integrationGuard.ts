import { isLocalHost } from './localHost.js'

/** Databases an integration run may never open, drop or recreate. */
export const PROTECTED_DATABASES: ReadonlySet<string> = new Set(['quiver', 'quiver_dev'])

/**
 * Integration tests drop and recreate databases. Refuse a run that points them at a named host or
 * at a real application database. An unset value means the test's own loopback default applies.
 */
export function assertIntegrationEnv(env: Readonly<Record<string, string | undefined>>): void {
  const host = env.DB_HOST
  if (host !== undefined && host !== '' && !isLocalHost(host)) {
    throw new Error('integration tests refuse a non-local DB_HOST')
  }
  for (const key of ['DB_NAME', 'SANITIZE_DATABASE'] as const) {
    const value = env[key]
    if (value !== undefined && PROTECTED_DATABASES.has(value)) {
      throw new Error(`integration tests refuse ${key} naming an application database`)
    }
  }
}
