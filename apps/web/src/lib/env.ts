import { resolvePeerOrigin } from '@quiver/care-presenter'

export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL
  if (raw == null || raw === '') {
    return ''
  }
  return raw.replace(/\/+$/, '')
}

/**
 * Build version baked in by Vite at deploy time (set in the workflow from
 * `git describe --tags --always --dirty`). Falls back to `dev` for local
 * `pnpm dev` runs where the env var is unset.
 */
export function getAppVersion(): string {
  const v = import.meta.env.VITE_APP_VERSION
  if (v == null || v === '') {
    return 'dev'
  }
  return v
}

/**
 * Build-time env name (test / production). Falls back to `dev` for local
 * runs. Used purely for display — the API is the source of truth for the
 * runtime env name (via the X-Quiver-Env response header and /healthz body).
 */
export function getAppEnv(): string {
  const e = import.meta.env.VITE_APP_ENV
  if (e == null || e === '') {
    return 'dev'
  }
  return e
}

/**
 * Exact origin of the Care app (`care.<zone>`), where the presenter wall window runs. Local
 * development defaults to the Care dev server; every other build must set `VITE_CARE_APP_ORIGIN`.
 */
export function getCareAppOrigin(): string {
  return resolvePeerOrigin({
    configured: import.meta.env.VITE_CARE_APP_ORIGIN,
    devDefault: 'http://localhost:3002',
    isDev: import.meta.env.DEV,
    name: 'VITE_CARE_APP_ORIGIN',
  })
}
