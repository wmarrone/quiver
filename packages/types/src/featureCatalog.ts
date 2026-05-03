/**
 * Product apps (top-level UI) and features (capabilities within an app).
 * Keys are stable API identifiers; labels are for admin UI and docs.
 */

/** Canonical app key for Platform admin operator tools (API + UI). */
export const PLATFORM_ADMIN_APP_KEY = 'platform-admin' as const

export const APP_KEYS = ['acquisitions', 'org-admin', PLATFORM_ADMIN_APP_KEY] as const
export type AppKey = (typeof APP_KEYS)[number]

/** Prefix for feature keys that belong to {@link PLATFORM_ADMIN_APP_KEY}. */
export const PLATFORM_ADMIN_FEATURE_KEY_PREFIX = `${PLATFORM_ADMIN_APP_KEY}.` as const

export const FEATURE_KEYS = [
  'acquisitions.summary',
  'acquisitions.pnl-summary',
  'acquisitions.parameters',
  'org-admin.users.manage',
  'org-admin.locations.manage',
  `${PLATFORM_ADMIN_APP_KEY}.orgs.manage`,
  `${PLATFORM_ADMIN_APP_KEY}.auth-domains.manage`,
  `${PLATFORM_ADMIN_APP_KEY}.relationships.manage`,
  `${PLATFORM_ADMIN_APP_KEY}.feature-access.manage`,
] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]

export function isPlatformAdminFeatureKey(featureKey: FeatureKey): boolean {
  return (featureKey as string).startsWith(PLATFORM_ADMIN_FEATURE_KEY_PREFIX)
}

export type AppDefinition = {
  readonly key: AppKey
  readonly label: string
  readonly description: string
}

export type FeatureDefinition = {
  readonly key: FeatureKey
  readonly appKey: AppKey
  readonly label: string
  readonly description: string
}

export const APPS: readonly AppDefinition[] = [
  {
    key: 'acquisitions',
    label: 'Acquisitions',
    description: 'Valuation and P&L workflows.',
  },
  {
    key: 'org-admin',
    label: 'Organization admin',
    description: 'Manage users and locations for the current organization.',
  },
  {
    key: PLATFORM_ADMIN_APP_KEY,
    label: 'Platform admin',
    description: 'Operator tools: orgs, auth domains, relationships, feature access.',
  },
]

export const FEATURES: readonly FeatureDefinition[] = [
  {
    key: 'acquisitions.summary',
    appKey: 'acquisitions',
    label: 'Acquisition summary',
    description: 'Acquisition summary dashboard.',
  },
  {
    key: 'acquisitions.pnl-summary',
    appKey: 'acquisitions',
    label: 'P&L summary',
    description: 'P&L summary view.',
  },
  {
    key: 'acquisitions.parameters',
    appKey: 'acquisitions',
    label: 'P&L parameters',
    description: 'P&L parameters / detail.',
  },
  {
    key: 'org-admin.users.manage',
    appKey: 'org-admin',
    label: 'Manage users',
    description: 'Invite and manage users in the organization.',
  },
  {
    key: 'org-admin.locations.manage',
    appKey: 'org-admin',
    label: 'Manage locations',
    description: 'Manage clinic locations (practices by default).',
  },
  {
    key: `${PLATFORM_ADMIN_APP_KEY}.orgs.manage`,
    appKey: PLATFORM_ADMIN_APP_KEY,
    label: 'Manage organizations',
    description: 'Create and edit customer organizations.',
  },
  {
    key: `${PLATFORM_ADMIN_APP_KEY}.auth-domains.manage`,
    appKey: PLATFORM_ADMIN_APP_KEY,
    label: 'Manage auth domains',
    description: 'Configure SSO / auth domains.',
  },
  {
    key: `${PLATFORM_ADMIN_APP_KEY}.relationships.manage`,
    appKey: PLATFORM_ADMIN_APP_KEY,
    label: 'Manage org relationships',
    description: 'Portfolio, franchise, stakeholder, and other org graph edges.',
  },
  {
    key: `${PLATFORM_ADMIN_APP_KEY}.feature-access.manage`,
    appKey: PLATFORM_ADMIN_APP_KEY,
    label: 'Manage feature access',
    description: 'Edit default and per-organization app/feature access.',
  },
]

const FEATURE_APP = new Map<FeatureKey, AppKey>(FEATURES.map((f) => [f.key, f.appKey] as const))

export function appKeyForFeature(featureKey: FeatureKey): AppKey {
  const a = FEATURE_APP.get(featureKey)
  if (a == null) {
    throw new Error(`Unknown feature key: ${featureKey}`)
  }
  return a
}

export const FEATURES_BY_APP: ReadonlyMap<AppKey, readonly FeatureDefinition[]> = (() => {
  const m = new Map<AppKey, FeatureDefinition[]>()
  for (const k of APP_KEYS) {
    m.set(k, [])
  }
  for (const f of FEATURES) {
    m.get(f.appKey)!.push(f)
  }
  for (const arr of m.values()) {
    arr.sort((a, b) => a.key.localeCompare(b.key))
  }
  return m
})()
