export type SidecarTarget = 'dev' | 'test' | 'prod'

/** Production Suno origin owned directly here (BH243P2-1; never imported from runtime code). */
export const PROD_SUNO_ORIGIN = 'https://app.suno.tech'

export const PROD_WEB_ORIGIN = 'https://app.arrowaud.io'
export const PROD_API_ORIGIN = 'https://api.arrowaud.io'

export const TEST_WEB_ORIGIN = 'https://app.arwaud.com'
export const TEST_API_ORIGIN = 'https://api.arwaud.com'

export const DEV_WEB_ORIGIN = 'http://localhost:5173'
export const DEV_API_ORIGIN = 'http://localhost:3000'

export const TEST_FIXTURE_PATH_PREFIX = '/bolt/fixture/'

export type SidecarTargetConfig = {
  target: SidecarTarget
  extensionName: string
  sunoOrigin: string
  sunoPathPrefix: string
  apiOrigin: string
  /** Declared channel expectation pinned by tests; runtime derives ARROW_WEB_ORIGIN from signInUrl. */
  webOrigin: string
  signInUrl: string
  updateUrl: string | null
  crxBaseUrl: string | null
  contentScriptMatches: readonly string[]
  hostPermissions: readonly string[]
}

/**
 * Omit any path-scoped fixture host from host_permissions (BH243P3-1): Chrome ignores
 * path prefixes in host_permissions, and the service worker only GETs Quiver API routes.
 */
export function buildHostPermissions(
  sunoOrigin: string,
  sunoPathPrefix: string,
  apiOrigin: string,
): readonly string[] {
  if (sunoPathPrefix.length > 0) {
    return [`${apiOrigin}/*`]
  }
  return [`${sunoOrigin}/*`, `${apiOrigin}/*`]
}

export function buildContentScriptMatches(
  sunoOrigin: string,
  sunoPathPrefix: string,
): readonly string[] {
  const prefix = sunoPathPrefix.length > 0 ? sunoPathPrefix : '/'
  return [`${sunoOrigin}${prefix}*`]
}

export const SIDECAR_TARGETS: Readonly<Record<SidecarTarget, SidecarTargetConfig>> = {
  dev: {
    target: 'dev',
    extensionName: 'Arrow Care Bolt (Dev)',
    sunoOrigin: DEV_WEB_ORIGIN,
    sunoPathPrefix: TEST_FIXTURE_PATH_PREFIX,
    apiOrigin: DEV_API_ORIGIN,
    webOrigin: DEV_WEB_ORIGIN,
    signInUrl: `${DEV_WEB_ORIGIN}/auth/initiate`,
    updateUrl: null,
    crxBaseUrl: null,
    contentScriptMatches: buildContentScriptMatches(DEV_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX),
    hostPermissions: buildHostPermissions(DEV_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX, DEV_API_ORIGIN),
  },
  test: {
    target: 'test',
    extensionName: 'Arrow Care Bolt (Test)',
    sunoOrigin: TEST_WEB_ORIGIN,
    sunoPathPrefix: TEST_FIXTURE_PATH_PREFIX,
    apiOrigin: TEST_API_ORIGIN,
    webOrigin: TEST_WEB_ORIGIN,
    signInUrl: `${TEST_WEB_ORIGIN}/auth/initiate`,
    updateUrl: `${TEST_WEB_ORIGIN}/bolt/updates.xml`,
    crxBaseUrl: `${TEST_WEB_ORIGIN}/bolt`,
    contentScriptMatches: buildContentScriptMatches(TEST_WEB_ORIGIN, TEST_FIXTURE_PATH_PREFIX),
    hostPermissions: buildHostPermissions(
      TEST_WEB_ORIGIN,
      TEST_FIXTURE_PATH_PREFIX,
      TEST_API_ORIGIN,
    ),
  },
  prod: {
    target: 'prod',
    extensionName: 'Arrow Care Bolt',
    sunoOrigin: PROD_SUNO_ORIGIN,
    sunoPathPrefix: '',
    apiOrigin: PROD_API_ORIGIN,
    webOrigin: PROD_WEB_ORIGIN,
    signInUrl: `${PROD_WEB_ORIGIN}/auth/initiate`,
    updateUrl: `${PROD_WEB_ORIGIN}/bolt/updates.xml`,
    crxBaseUrl: `${PROD_WEB_ORIGIN}/bolt`,
    contentScriptMatches: buildContentScriptMatches(PROD_SUNO_ORIGIN, ''),
    hostPermissions: buildHostPermissions(PROD_SUNO_ORIGIN, '', PROD_API_ORIGIN),
  },
}

/**
 * Per-channel forbidden origin/host tokens enforced by verify-bundle.mjs (BH243P-5).
 * test and dev never contain live Suno or prod Quiver; prod never contains test/dev/fixture.
 */
export const FORBIDDEN_ORIGINS_BY_TARGET: Readonly<Record<SidecarTarget, readonly string[]>> = {
  dev: [PROD_SUNO_ORIGIN, PROD_API_ORIGIN, PROD_WEB_ORIGIN, 'arrowaud.io', 'app.suno.tech'],
  test: [
    PROD_SUNO_ORIGIN,
    PROD_API_ORIGIN,
    PROD_WEB_ORIGIN,
    'arrowaud.io',
    'app.suno.tech',
    'localhost',
    '127.0.0.1',
    'http://',
  ],
  prod: [
    TEST_API_ORIGIN,
    TEST_WEB_ORIGIN,
    'arwaud.com',
    'localhost',
    '127.0.0.1',
    'http://',
    TEST_FIXTURE_PATH_PREFIX,
  ],
}

export function isSidecarTarget(value: string): value is SidecarTarget {
  return value === 'dev' || value === 'test' || value === 'prod'
}

export function resolveSidecarTarget(
  env: Readonly<Record<string, string | undefined>>,
): SidecarTarget {
  const raw = env.SIDECAR_TARGET?.trim() ?? ''
  if (raw.length > 0) {
    if (isSidecarTarget(raw)) return raw
    throw new Error(`Invalid SIDECAR_TARGET "${raw}". Expected "dev", "test", or "prod".`)
  }
  if (env.CI === 'true' || env.GITHUB_ACTIONS === 'true') {
    throw new Error('SIDECAR_TARGET is required in CI (expected "dev", "test", or "prod").')
  }
  return 'dev'
}

export function getSidecarTargetConfig(target: SidecarTarget): SidecarTargetConfig {
  return SIDECAR_TARGETS[target]
}

export function allowedOriginsForTarget(config: SidecarTargetConfig): ReadonlySet<string> {
  const origins = new Set<string>([
    config.sunoOrigin,
    config.apiOrigin,
    new URL(config.signInUrl).origin,
  ])
  if (config.updateUrl != null) {
    origins.add(new URL(config.updateUrl).origin)
  }
  return origins
}
