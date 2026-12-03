import { ORG_TYPE_BY_KEY, PLATFORM_ORG_TYPE_CODE } from './orgTypes.js'
import { isPracticeOrgTypeCode } from './userRoles.js'

/**
 * Customer-facing feature keys and presentation-only feature sets (admin UI grouping).
 * Keys are stable API identifiers; labels are for admin UI and docs.
 * Operator tools (platform admin UI) are not feature-flagged — see operator authz in the API.
 */

export const FEATURE_KEYS = [
  'org-admin.users.manage',
  'org-admin.locations.manage',
  'cdr.clinical-review.read',
  'cdr.noah-deleted.read',
  'vcp.calculator',
  'vcp.planner',
  'bullseye.viewer',
  'bullseye.simulator',
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'operational.facilities.manage',
  'operational.equipment.manage',
  'operational.staff.manage',
  'guest-workflow-access',
  'marketing.support_lists',
] as const
export type FeatureKey = (typeof FEATURE_KEYS)[number]

export type FeatureSetKey =
  | 'org-admin'
  | 'clinical-data'
  | 'vcp'
  | 'bullseye'
  | 'financial-dashboard'
  | 'operational'
  | 'workflows'
  | 'marketing'

/** Web shell keys — used to limit which nav sections appear per shell. */
export type NavShellKey = 'operator' | 'practice' | 'portfolio'

/** Top-level sidebar categories (master groupings). */
export type NavCategoryKey = 'admin' | 'financial' | 'operational' | 'clinical'

export type NavCategoryDefinition = {
  readonly key: NavCategoryKey
  readonly label: string
  readonly sortOrder: number
}

export const NAV_CATEGORIES: readonly NavCategoryDefinition[] = [
  { key: 'clinical', label: 'Clinical', sortOrder: 10 },
  { key: 'operational', label: 'Operational', sortOrder: 20 },
  { key: 'financial', label: 'Financial', sortOrder: 30 },
  { key: 'admin', label: 'Admin', sortOrder: 40 },
] as const

/** Sidebar section keys (product/task domains; not org types). */
export type NavSectionKey =
  | 'organizations'
  | 'identity'
  | 'access-control'
  | 'org-admin'
  | 'clinical-data'
  | 'vcp'
  | 'dashboard'
  | 'facilities'
  | 'equipment'
  | 'staff'
  | 'bullseye'
  | 'workflows'
  | 'docs'
  | 'marketing'

export type NavSectionDefinition = {
  readonly key: NavSectionKey
  readonly category: NavCategoryKey
  readonly label: string
  readonly sortOrder: number
  /** When set, section is only built for these shells. Omit for all shells (feature-gated). */
  readonly shells?: readonly NavShellKey[]
}

/** Presentation-only sidebar grouping (independent of FEATURE_SETS where needed). */
export const NAV_SECTIONS: readonly NavSectionDefinition[] = [
  {
    key: 'organizations',
    category: 'admin',
    label: 'Organizations',
    sortOrder: 10,
    shells: ['operator'],
  },
  { key: 'identity', category: 'admin', label: 'Identity', sortOrder: 20, shells: ['operator'] },
  {
    key: 'access-control',
    category: 'admin',
    label: 'Access',
    sortOrder: 30,
    shells: ['operator'],
  },
  { key: 'org-admin', category: 'admin', label: 'Organization admin', sortOrder: 40 },
  { key: 'vcp', category: 'financial', label: 'VCP', sortOrder: 20 },
  { key: 'dashboard', category: 'financial', label: 'Dashboard', sortOrder: 30 },
  { key: 'facilities', category: 'operational', label: 'Facilities', sortOrder: 10 },
  { key: 'equipment', category: 'operational', label: 'Equipment', sortOrder: 20 },
  { key: 'staff', category: 'operational', label: 'Staff', sortOrder: 25 },
  { key: 'marketing', category: 'operational', label: 'Marketing', sortOrder: 30 },
  { key: 'bullseye', category: 'clinical', label: 'Bullseye', sortOrder: 10 },
  { key: 'clinical-data', category: 'clinical', label: 'Clinical data', sortOrder: 20 },
  { key: 'workflows', category: 'clinical', label: 'Workflows', sortOrder: 30 },
  {
    key: 'docs',
    category: 'admin',
    label: 'Documentation',
    sortOrder: 50,
    shells: ['operator'],
  },
] as const

export type FeatureSetDefinition = {
  readonly key: FeatureSetKey
  readonly label: string
  readonly description: string
  readonly features: readonly FeatureKey[]
}

/** Non-persisted grouping for Feature Access admin UI. */
export const FEATURE_SETS: readonly FeatureSetDefinition[] = [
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
    features: ['cdr.clinical-review.read', 'cdr.noah-deleted.read'],
  },
  {
    key: 'vcp',
    label: 'VCP',
    description: 'Value Creation Plan calculator and org-scoped planner.',
    features: ['vcp.calculator', 'vcp.planner'],
  },
  {
    key: 'bullseye',
    label: 'Bullseye',
    description: 'REM fitting accuracy and speech audibility assessments.',
    features: ['bullseye.viewer', 'bullseye.simulator'],
  },
  {
    key: 'financial-dashboard',
    label: 'Financial dashboard',
    description: 'Practice and portfolio financial performance dashboards.',
    features: ['financial.dashboard.practice', 'financial.dashboard.portfolio'],
  },
  {
    key: 'operational',
    label: 'Operational',
    description: 'Facilities, equipment, and staff licensure tracking for practices.',
    features: [
      'operational.facilities.manage',
      'operational.equipment.manage',
      'operational.staff.manage',
    ],
  },
  {
    key: 'workflows',
    label: 'Guest workflows',
    description: 'Assign and manage guest questionnaire / intake packets.',
    features: ['guest-workflow-access'],
  },
  {
    key: 'marketing',
    label: 'Marketing',
    description: 'Patient support lists for outreach campaigns.',
    features: ['marketing.support_lists'],
  },
]

export type FeatureDefinition = {
  readonly key: FeatureKey
  readonly label: string
  readonly description: string
  readonly navSection: NavSectionKey
  /**
   * When true, the feature may resolve for non-impersonating platform home users and
   * appear in the operator-shell nav (no org-scoped customer infrastructure required).
   */
  readonly platformStandalone?: boolean
  /**
   * Whether a person row is required, and on which hats.
   * Omitted or `none`: the role ceiling is enough.
   * `regular-network`: a row is required only on a regular Network (IWMS).
   * `all-orgs`: a row is required on every hat where the key applies (financial and VCP).
   * Only business-family keys may carry a mode other than `none`, and never `org-admin.*`.
   */
  readonly personAssignment?: PersonAssignmentMode
}

/**
 * `none`: the role ceiling is enough.
 * `regular-network`: a row is required only on a regular Network (IWMS).
 * `all-orgs`: a row is required on every hat where the key applies.
 */
export type PersonAssignmentMode = 'none' | 'regular-network' | 'all-orgs'

/** @deprecated Use `PersonAssignmentMode`. `none` is the omitted catalog value. */
export type PersonAssignmentScope = Exclude<PersonAssignmentMode, 'none'>

export const FEATURES: readonly FeatureDefinition[] = [
  {
    key: 'org-admin.users.manage',
    label: 'Manage users',
    description: 'Invite and manage users in the organization.',
    navSection: 'org-admin',
  },
  {
    key: 'org-admin.locations.manage',
    label: 'Manage locations',
    description: 'Manage clinic locations (practices by default).',
    navSection: 'org-admin',
  },
  {
    key: 'cdr.clinical-review.read',
    label: 'Clinical Data Review',
    description: 'Search and review patients and appointments synced from the connected EHR.',
    navSection: 'clinical-data',
  },
  {
    key: 'cdr.noah-deleted.read',
    label: 'Deleted in Noah',
    description: 'Read Noah patients, actions, and measures that Noah has deleted or merged.',
    navSection: 'clinical-data',
  },
  {
    key: 'vcp.calculator',
    label: 'VCP Calculator',
    description: 'Value Creation Plan calculator dashboard.',
    navSection: 'vcp',
    platformStandalone: true,
    personAssignment: 'all-orgs',
  },
  {
    key: 'vcp.planner',
    label: 'VCP Planner',
    description:
      'Create a Value Creation Plan from hydrated clinic actuals (Plans → From clinic actuals).',
    navSection: 'vcp',
    personAssignment: 'all-orgs',
  },
  {
    key: 'bullseye.viewer',
    label: 'Bullseye Viewer',
    description: 'Assess REM fitting accuracy and speech audibility from patient measures.',
    navSection: 'bullseye',
  },
  {
    key: 'bullseye.simulator',
    label: 'Bullseye Simulator',
    description: 'Simulate REM fitting accuracy and speech audibility from manual measurements.',
    navSection: 'bullseye',
    platformStandalone: true,
  },
  {
    key: 'financial.dashboard.practice',
    label: 'Practice dashboard',
    description:
      'Practice month-to-date invoiced, delivered, and collected by location. Also unlocks Operational → Triage worklists when the session may see PHI.',
    navSection: 'dashboard',
    personAssignment: 'all-orgs',
  },
  {
    key: 'financial.dashboard.portfolio',
    label: 'Portfolio dashboard',
    description:
      'Portfolio month-to-date invoiced, delivered, and collected rollup. Also unlocks Operational → Triage worklists when the session may see PHI.',
    navSection: 'dashboard',
    personAssignment: 'all-orgs',
  },
  {
    key: 'operational.facilities.manage',
    label: 'Facilities management',
    description: 'Track and manage ownership, lease, and maintenance for practice locations.',
    navSection: 'facilities',
    personAssignment: 'regular-network',
  },
  {
    key: 'operational.equipment.manage',
    label: 'Equipment management',
    description:
      'Track audiology and related equipment, including financial history, calibration, and certification.',
    navSection: 'equipment',
    personAssignment: 'regular-network',
  },
  {
    key: 'operational.staff.manage',
    label: 'Staff & licensure',
    description: 'Manage provider state licenses, renewals, and NPIs.',
    navSection: 'staff',
    personAssignment: 'regular-network',
  },
  {
    key: 'guest-workflow-access',
    label: 'Guest workflow access',
    description: 'Create assignments, issue magic links, and manage guest questionnaire packets.',
    navSection: 'workflows',
  },
  {
    key: 'marketing.support_lists',
    label: 'Support lists',
    description: 'Build, preview, and export marketing support lists from harvested CDR data.',
    navSection: 'marketing',
  },
]

/** Features that may appear in platform operator nav when enabled in Feature Access. */
export const PLATFORM_STANDALONE_FEATURE_KEYS: readonly FeatureKey[] = FEATURES.filter(
  (f) => f.platformStandalone === true,
).map((f) => f.key)

export function isPlatformStandaloneFeature(featureKey: FeatureKey): boolean {
  return PLATFORM_STANDALONE_FEATURE_KEYS.includes(featureKey)
}

/** Keys whose catalog mode is not `none`. */
export const NETWORK_ASSIGNED_FEATURE_KEYS: readonly FeatureKey[] = FEATURES.filter(
  (f) => personAssignmentMode(f.key) !== 'none',
).map((f) => f.key)

export function personAssignmentMode(featureKey: FeatureKey): PersonAssignmentMode {
  const mode = FEATURES.find((f) => f.key === featureKey)?.personAssignment
  return mode == null || mode === 'none' ? 'none' : mode
}

/** @deprecated Use `personAssignmentMode(key) !== 'none'`. */
export function isNetworkAssignedFeature(featureKey: FeatureKey): boolean {
  return personAssignmentMode(featureKey) !== 'none'
}

/** Keys whose catalog mode is `all-orgs`. Applicability still depends on the hat. */
export const ALL_ORGS_PERSON_ASSIGNED_FEATURE_KEYS: readonly FeatureKey[] = FEATURES.filter(
  (f) => personAssignmentMode(f.key) === 'all-orgs',
).map((f) => f.key)

/** @deprecated Use `personAssignmentMode`. Returns null when the mode is `none`. */
export function personAssignmentScope(featureKey: FeatureKey): PersonAssignmentScope | null {
  const mode = personAssignmentMode(featureKey)
  return mode === 'none' ? null : mode
}

export type PersonAssignmentShape = 'practice-list' | 'whole-organization'

/**
 * One answer for a key on a hat: whether the key applies, whether an active
 * person row is required, and whether that row is a practice list or the whole organization.
 * Practice-list scope is only a Network or practice group. Other hats are the whole organization.
 */
export type PersonAssignmentDecision = {
  applies: boolean
  required: boolean
  scope: PersonAssignmentShape
}

function featureAppliesOnOrg(featureKey: FeatureKey, orgType: number): boolean {
  if (featureKey === 'financial.dashboard.practice') return isPracticeOrgTypeCode(orgType)
  if (featureKey === 'financial.dashboard.portfolio') {
    return !isPracticeOrgTypeCode(orgType) && orgType !== PLATFORM_ORG_TYPE_CODE
  }
  return true
}

export function personAssignmentFor(
  featureKey: FeatureKey,
  orgType: number,
  isPracticeGroup: boolean,
): PersonAssignmentDecision {
  const mode = personAssignmentMode(featureKey)
  const applies = featureAppliesOnOrg(featureKey, orgType)
  const network = ORG_TYPE_BY_KEY.get('network')!.code
  const regularNetwork = orgType === network && isPracticeGroup !== true
  const rowOnHat = mode === 'all-orgs' || (mode === 'regular-network' && regularNetwork)
  const required = applies && rowOnHat
  const scope: PersonAssignmentShape =
    rowOnHat && orgType === network ? 'practice-list' : 'whole-organization'
  return { applies, required, scope }
}

/**
 * True when this home org must hold an active `user_feature_assignment` before the key is granted.
 * A key that does not apply on the hat does not require a row.
 */
export function requiresPersonAssignment(
  featureKey: FeatureKey,
  orgType: number,
  isPracticeGroup: boolean,
): boolean {
  return personAssignmentFor(featureKey, orgType, isPracticeGroup).required
}

/**
 * True when a person row on this hat is a list of child practices.
 * Equivalent to `personAssignmentFor` for a key that uses that shape, and true for every Network org type.
 */
export function orgUsesAssignmentPracticePortfolio(orgType: number): boolean {
  return orgType === ORG_TYPE_BY_KEY.get('network')!.code
}

/**
 * True iff a catalog key may use a person-assignment mode other than `none`:
 * business-family only, and never `org-admin.*`.
 */
export function isNetworkAssignedAllowedKey(featureKey: FeatureKey): boolean {
  if (featureKey.startsWith('org-admin.')) return false
  return productFamilyForFeature(featureKey) === 'business'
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

const FEATURE_BY_KEY = new Map(FEATURES.map((f) => [f.key, f]))

export function navSectionForFeature(featureKey: FeatureKey): NavSectionKey {
  const f = FEATURE_BY_KEY.get(featureKey)
  if (f == null) {
    throw new Error(`Unknown feature key: ${featureKey}`)
  }
  return f.navSection
}

const NAV_SECTION_BY_KEY = new Map(NAV_SECTIONS.map((s) => [s.key, s]))

export function navSectionDefinition(sectionKey: NavSectionKey): NavSectionDefinition {
  const s = NAV_SECTION_BY_KEY.get(sectionKey)
  if (s == null) {
    throw new Error(`Unknown nav section: ${sectionKey}`)
  }
  return s
}

/** Features in catalog order for a nav section. */
export function featuresInNavSection(sectionKey: NavSectionKey): readonly FeatureDefinition[] {
  return FEATURES.filter((f) => f.navSection === sectionKey)
}

export function navSectionsForShell(shell: NavShellKey): readonly NavSectionDefinition[] {
  return [...NAV_SECTIONS]
    .filter((s) => s.shells == null || s.shells.includes(shell))
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

export function navCategoriesOrdered(): readonly NavCategoryDefinition[] {
  return [...NAV_CATEGORIES].sort((a, b) => a.sortOrder - b.sortOrder)
}

export function navSectionsInCategory(
  category: NavCategoryKey,
  shell: NavShellKey,
): readonly NavSectionDefinition[] {
  return navSectionsForShell(shell).filter((s) => s.category === category)
}

/** Nav sections that contain at least one feature (Feature Access admin UI). */
export function navSectionHasFeatures(sectionKey: NavSectionKey): boolean {
  return featuresInNavSection(sectionKey).length > 0
}

export function navSectionsForFeatureAccess(
  category: NavCategoryKey,
): readonly NavSectionDefinition[] {
  return [...NAV_SECTIONS]
    .filter((s) => s.category === category && navSectionHasFeatures(s.key))
    .sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Product family for Feature Access admin grouping (derived from nav category). */
export type ProductFamilyKey = 'clinical' | 'business'

export type ProductFamilyDefinition = {
  readonly key: ProductFamilyKey
  readonly label: string
  readonly sortOrder: number
  /** Registry shortcodes for help text (docs/registry/apps.md). */
  readonly registryShortcodes: readonly string[]
}

export const PRODUCT_FAMILIES: readonly ProductFamilyDefinition[] = [
  {
    key: 'clinical',
    label: 'Clinical tooling',
    sortOrder: 10,
    registryShortcodes: ['a:ClinicalSuite'],
  },
  {
    key: 'business',
    label: 'Business tooling',
    sortOrder: 20,
    registryShortcodes: ['a:BusinessSuite', 'a:IWMS'],
  },
] as const

const PRODUCT_FAMILY_BY_KEY = new Map(PRODUCT_FAMILIES.map((f) => [f.key, f]))

/**
 * Derive clinical vs business family from the feature's nav category.
 * Do not store a parallel `productFamily` field — it would drift from `navSection`.
 */
export function productFamilyForFeature(featureKey: FeatureKey): ProductFamilyKey {
  const section = navSectionForFeature(featureKey)
  const category = navSectionDefinition(section).category
  return category === 'clinical' ? 'clinical' : 'business'
}

/** Wizard / override grouping derived from nav category. Not a stored taxonomy. */
export type AccessFamilyKey = 'clinical' | 'financial' | 'operational' | 'admin'

export function accessFamilyForFeature(featureKey: FeatureKey): AccessFamilyKey {
  const section = navSectionForFeature(featureKey)
  const category = navSectionDefinition(section).category
  if (category === 'clinical' || category === 'financial' || category === 'operational') {
    return category
  }
  return 'admin'
}

export function productFamilyDefinition(family: ProductFamilyKey): ProductFamilyDefinition {
  const def = PRODUCT_FAMILY_BY_KEY.get(family)
  if (def == null) {
    throw new Error(`Unknown product family: ${family}`)
  }
  return def
}

export function productFamiliesOrdered(): readonly ProductFamilyDefinition[] {
  return [...PRODUCT_FAMILIES].sort((a, b) => a.sortOrder - b.sortOrder)
}

/** Nav categories that belong to a product family (Feature Access grouping). */
export function navCategoriesForProductFamily(
  family: ProductFamilyKey,
): readonly NavCategoryDefinition[] {
  return navCategoriesForFeatureAccess().filter((cat) =>
    family === 'clinical' ? cat.key === 'clinical' : cat.key !== 'clinical',
  )
}

/** Categories that have at least one feature-bearing section (omits empty Operational). */
export function navCategoriesForFeatureAccess(): readonly NavCategoryDefinition[] {
  return navCategoriesOrdered().filter((cat) =>
    NAV_SECTIONS.some((s) => s.category === cat.key && navSectionHasFeatures(s.key)),
  )
}

export function allNavSectionKeysForFeatureAccess(): NavSectionKey[] {
  return NAV_SECTIONS.filter((s) => navSectionHasFeatures(s.key)).map((s) => s.key)
}
