/** Closed names the pin check is allowed to use. Empty configuration means these. */

export const RUN_FAMILY = 'quiver-sanitize'
export const REAPER_FAMILY = 'quiver-sanitize-reaper'
export const SANITIZE_REPOSITORY = 'quiver-sanitize'
export const DEPLOYED_RELEASE_PARAMETER = 'quiver-prod-deployed-release'
export const BOOTSTRAP_TAG = 'bootstrap'
export const SANITIZE_RUN_TAG = 'quiver:sanitize-run'
export const SANITIZE_RUN_ID_TAG = 'quiver:run-id'
export const SENTINEL_DIGEST = `sha256:${'0'.repeat(64)}`

export const IMAGE_MIGRATIONS_PATH = '/opt/sanitize/image-migrations.json'
export const IMAGE_SAFE_COLUMNS_PATH = '/opt/sanitize/image-safe-columns.json'
export const IMAGE_COMMIT_PATH = '/opt/sanitize/image-commit'

export const CLOUD_DOCUMENT_PATHS = [
  IMAGE_MIGRATIONS_PATH,
  IMAGE_SAFE_COLUMNS_PATH,
  IMAGE_COMMIT_PATH,
] as const

/** Start waits this long between full re-checks. Not configurable. */
export const ROLLOUT_INTERVAL_MS = 10_000
/** Start stops waiting after this. Not configurable. */
export const ROLLOUT_CAP_MS = 15 * 60 * 1000
export const PIN_CALL_TIMEOUT_MS = 10_000
export const PIN_PASS_DEADLINE_MS = 60_000
export const PIN_RETRY_LIMIT = 3
