/**
 * Customer-facing feature keys and presentation-only feature sets (admin UI grouping).
 * Keys are stable API identifiers; labels are for admin UI and docs.
 * Operator tools (platform admin UI) are not feature-flagged — see operator authz in the API.
 */

export const FEATURE_KEYS = [
  'acquisitions.summary',
  'acquisitions.pnl-summary',
  'acquisitions.parameters',
  'org-admin.users.manage',
  'org-admin.locations.manage',
  'cdr.clinical-review.read',
  'vcp.calculator',
  'bullseye.viewer',
  'bullseye.simulator',
] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]

export type FeatureSetKey = 'acquisitions' | 'org-admin' | 'clinical-data' | 'vcp' | 'bullseye'

export type FeatureSetDefinition = {
  readonly key: FeatureSetKey
  readonly label: string
  readonly description: string
  readonly features: readonly FeatureKey[]
}

/** Non-persisted grouping for Feature Access admin UI. */
export const FEATURE_SETS: readonly FeatureSetDefinition[] = [
  {
    key: 'acquisitions',
    label: 'Acquisitions',
    description: 'Valuation and P&L workflows.',
    features: ['acquisitions.summary', 'acquisitions.pnl-summary', 'acquisitions.parameters'],
  },
  {
    key: 'org-admin',
    label: 'Organization admin',
    description: 'Manage users and locations for the current organization.',
    features: ['org-admin.users.manage', 'org-admin.locations.manage'],
  },
  {
    key: 'clinical-data',
    label: 'Clinical data',
    description: 'Review clinical data synced from connected EHR systems.',
    features: ['cdr.clinical-review.read'],
  },
  {
    key: 'vcp',
    label: 'VCP',
    description: 'Value Creation Plan calculator.',
    features: ['vcp.calculator'],
  },
  {
    key: 'bullseye',
    label: 'Bullseye',
    description: 'REM fitting bullseye visualization.',
    features: ['bullseye.viewer', 'bullseye.simulator'],
  },
]

export type FeatureDefinition = {
  readonly key: FeatureKey
  readonly label: string
  readonly description: string
  /**
   * When true, the feature may resolve for non-impersonating platform home users and
   * appear in the operator-shell nav (no org-scoped customer infrastructure required).
   */
  readonly platformStandalone?: boolean
}

export const FEATURES: readonly FeatureDefinition[] = [
  {
    key: 'acquisitions.summary',
    label: 'Acquisition summary',
    description: 'Acquisition summary dashboard.',
    platformStandalone: true,
  },
  {
    key: 'acquisitions.pnl-summary',
    label: 'P&L summary',
    description: 'P&L summary view.',
    platformStandalone: true,
  },
  {
    key: 'acquisitions.parameters',
    label: 'P&L parameters',
    description: 'P&L parameters / detail.',
    platformStandalone: true,
  },
  {
    key: 'org-admin.users.manage',
    label: 'Manage users',
    description: 'Invite and manage users in the organization.',
  },
  {
    key: 'org-admin.locations.manage',
    label: 'Manage locations',
    description: 'Manage clinic locations (practices by default).',
  },
  {
    key: 'cdr.clinical-review.read',
    label: 'Clinical Data Review',
    description: 'Search and review patients synced from the connected EHR.',
  },
  {
    key: 'vcp.calculator',
    label: 'VCP Calculator',
    description: 'Value Creation Plan calculator dashboard.',
    platformStandalone: true,
  },
  {
    key: 'bullseye.viewer',
    label: 'Bullseye Viewer',
    description: 'Visualize REM fitting accuracy with the bullseye chart.',
  },
  {
    key: 'bullseye.simulator',
    label: 'Bullseye Simulator',
    description: 'Interactive REM fitting simulator with manual measurement inputs.',
    platformStandalone: true,
  },
]

/** Features that may appear in platform operator nav when enabled in Feature Access. */
export const PLATFORM_STANDALONE_FEATURE_KEYS: readonly FeatureKey[] = FEATURES.filter(
  (f) => f.platformStandalone === true,
).map((f) => f.key)

export function isPlatformStandaloneFeature(featureKey: FeatureKey): boolean {
  return PLATFORM_STANDALONE_FEATURE_KEYS.includes(featureKey)
}

const FEATURE_BY_SET = new Map<FeatureKey, FeatureSetKey>()
for (const s of FEATURE_SETS) {
  for (const k of s.features) {
    FEATURE_BY_SET.set(k, s.key)
  }
}

export function featureSetKeyForFeature(featureKey: FeatureKey): FeatureSetKey {
  const s = FEATURE_BY_SET.get(featureKey)
  if (s == null) {
    throw new Error(`Unknown feature key: ${featureKey}`)
  }
  return s
}

export const FEATURES_BY_SET: ReadonlyMap<FeatureSetKey, readonly FeatureDefinition[]> = (() => {
  const m = new Map<FeatureSetKey, FeatureDefinition[]>()
  for (const s of FEATURE_SETS) {
    m.set(s.key, s.features.map((k) => FEATURES.find((f) => f.key === k)!).filter(Boolean))
  }
  for (const arr of m.values()) {
    arr.sort((a, b) => a.key.localeCompare(b.key))
  }
  return m
})()
