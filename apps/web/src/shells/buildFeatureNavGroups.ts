import { isFeatureNavVisible } from '@/lib/featureAccess'
import { sessionCanAccessPhi } from '@/lib/phiAccess'
import type { NavGroup, NavMainItem, NavSubItem } from '@quiver/core-ui/layouts'
import type {
  FeatureAccessResponse,
  FeatureKey,
  NavCategoryDefinition,
  NavCategoryKey,
  NavSectionKey,
  NavShellKey,
} from '@quiver/types'
import {
  DEFINITIONS_FEATURE_KEYS,
  featuresInNavSection,
  isPlatformStandaloneFeature,
  navCategoriesOrdered,
  navSectionsInCategory,
} from '@quiver/types'
import type { SessionPrincipal } from '@quiver/types'
import {
  FEATURE_NAV_LINKS,
  FEATURE_NAV_FLAT_LINKS,
  APPOINTMENT_TYPE_MAPPING_NAV_LINK,
  FEE_MAPPING_NAV_LINK,
  ADJUSTMENT_TYPE_MAPPING_NAV_LINK,
  OPERATIONAL_LOCATIONS_NAV_LINK,
  OPERATIONAL_LOCATION_TAGS_NAV_LINK,
  OPERATIONAL_OPERATING_UNITS_NAV_LINK,
  OPERATIONAL_PRACTICES_NAV_LINK,
  PRACTICE_PROFILE_NAV_LINK,
  TRIAGE_WORKLISTS_NAV_LINK,
  CONTACTS_NAV_LINK,
  EXTERNAL_CREDENTIALS_NAV_LINK,
  VENDORS_NAV_LINK,
  VCP_PLANS_NAV_LINK,
  DEFINITIONS_NAV_LINK,
  KPI_HISTORY_NAV_LINK,
  PLATFORM_USERS_NAV_LINK,
  PLATFORM_STATUS_NAV_LINK,
  PLATFORM_SETTINGS_NAV_LINK,
  SUNO_INBOUND_NAV_LINK,
  BACKGROUND_WORK_NAV_LINK,
  isOperatorNavSection,
  OPERATOR_NAV_LINKS,
  operationalSelfPracticeNavLink,
  type NavLinkDefinition,
} from './navRegistry'

export type BuildFeatureNavGroupsOptions = {
  shell: NavShellKey
  principal: SessionPrincipal
  features: FeatureAccessResponse
  /** When org-detail already has VCP Plans, omit the standalone `/vcp/plans` link. */
  omitStandaloneVcpPlans?: boolean
}

/** Sections whose links render as flat top-level items instead of a collapsed group. */
const FLAT_SECTIONS = new Set<NavSectionKey>([
  'facilities',
  'equipment',
  'staff',
  'organizations',
  'vcp',
])

const OPERATOR_CATEGORY_KEYS: readonly NavCategoryKey[] = ['admin', 'clinical', 'financial']

function categoriesForShell(shell: NavShellKey): readonly NavCategoryDefinition[] {
  const all = navCategoriesOrdered()
  if (shell !== 'operator') {
    return all
  }
  return OPERATOR_CATEGORY_KEYS.map((key) => {
    const cat = all.find((c) => c.key === key)
    if (cat == null) {
      throw new Error(`Unknown nav category: ${key}`)
    }
    return key === 'admin' ? { ...cat, label: 'Administration' } : cat
  })
}

function linkToNavItem(link: NavLinkDefinition): NavMainItem {
  return {
    title: link.title,
    url: link.url,
    icon: link.icon,
    ...(link.matchEnd === true ? { matchEnd: true } : {}),
  }
}

function linksToSubItems(links: NavLinkDefinition[]): NavSubItem[] {
  return links.map((l) => ({
    title: l.title,
    url: l.url,
    ...(l.matchEnd === true ? { matchEnd: true } : {}),
  }))
}

/** One flat link, or a collapsible section when multiple links. */
function sectionToNavItems(links: NavLinkDefinition[], sectionLabel: string): NavMainItem[] {
  if (links.length === 0) {
    return []
  }
  if (links.length === 1) {
    return [linkToNavItem(links[0]!)]
  }
  const first = links[0]!
  return [
    {
      title: sectionLabel,
      url: first.url,
      icon: first.icon,
      items: linksToSubItems(links),
    },
  ]
}

function shouldIncludeFeature(featureKey: FeatureKey, ac: FeatureAccessResponse): boolean {
  return isFeatureNavVisible(ac, featureKey)
}

function buildSectionLinks(
  opts: BuildFeatureNavGroupsOptions,
  sectionKey: NavSectionKey,
): NavLinkDefinition[] {
  const { shell, principal, features: ac } = opts

  if (isOperatorNavSection(sectionKey)) {
    if (shell !== 'operator' || !principal.homeIsAdmin) {
      return []
    }
    return [...OPERATOR_NAV_LINKS[sectionKey]]
  }

  const links: NavLinkDefinition[] = []
  for (const feat of featuresInNavSection(sectionKey)) {
    if (feat.key === 'vcp.planner') {
      continue
    }
    if (!shouldIncludeFeature(feat.key, ac)) {
      continue
    }
    if (shell === 'operator') {
      if (feat.key === 'org-admin.users.manage') {
        links.push(PLATFORM_USERS_NAV_LINK)
        continue
      }
      // Org-scoped tools (Viewer, CDR, locations, …) live on /admin/orgs/:slug.
      if (!isPlatformStandaloneFeature(feat.key)) {
        continue
      }
    }
    const flat = FEATURE_NAV_FLAT_LINKS[feat.key]
    if (flat != null) {
      links.push(...flat)
    } else {
      links.push(FEATURE_NAV_LINKS[feat.key])
    }
  }
  if (sectionKey === 'org-admin' && shell === 'operator' && principal.homeIsAdmin) {
    links.push(PLATFORM_SETTINGS_NAV_LINK)
    links.push(SUNO_INBOUND_NAV_LINK)
    links.push(BACKGROUND_WORK_NAV_LINK)
    links.push(PLATFORM_STATUS_NAV_LINK)
  }
  if (
    sectionKey === 'org-admin' &&
    shell === 'practice' &&
    (isFeatureNavVisible(ac, 'org-admin.users.manage') ||
      isFeatureNavVisible(ac, 'org-admin.locations.manage'))
  ) {
    links.push(APPOINTMENT_TYPE_MAPPING_NAV_LINK)
    links.push(FEE_MAPPING_NAV_LINK)
    links.push(ADJUSTMENT_TYPE_MAPPING_NAV_LINK)
  }
  if (
    sectionKey === 'facilities' &&
    (isFeatureNavVisible(ac, 'operational.facilities.manage') ||
      isFeatureNavVisible(ac, 'operational.equipment.manage'))
  ) {
    // Operator shell legacy flat path. Practice/portfolio use buildOperationalGroups.
    links.push(CONTACTS_NAV_LINK)
    links.push(VENDORS_NAV_LINK)
    links.push(EXTERNAL_CREDENTIALS_NAV_LINK)
  }
  if (
    sectionKey === 'vcp' &&
    opts.omitStandaloneVcpPlans !== true &&
    (isFeatureNavVisible(ac, 'vcp.calculator') || isFeatureNavVisible(ac, 'vcp.planner'))
  ) {
    // Insert Plans after Calculator / Planner feature links (once).
    if (!links.some((l) => l.url === VCP_PLANS_NAV_LINK.url)) {
      links.push(VCP_PLANS_NAV_LINK)
    }
  }
  return links
}

/**
 * Operational nav for portfolio and practice shells: Practices/Practice + Locations
 * lead, then labeled subheadings for Agreements, Equipment, and Directory.
 * Operator shell keeps the legacy flat facilities links via {@link buildSectionLinks}.
 */
function shellMatchingDashboardFeature(shell: NavShellKey): FeatureKey | null {
  if (shell === 'practice') return 'financial.dashboard.practice'
  if (shell === 'portfolio') return 'financial.dashboard.portfolio'
  return null
}

function showTriageWorklistsNav(opts: BuildFeatureNavGroupsOptions): boolean {
  if (!sessionCanAccessPhi(opts.principal)) return false
  const key = shellMatchingDashboardFeature(opts.shell)
  if (key == null) return false
  return isFeatureNavVisible(opts.features, key)
}

function buildOperationalGroups(opts: BuildFeatureNavGroupsOptions): NavGroup[] {
  const ac = opts.features
  const hasFacilities = isFeatureNavVisible(ac, 'operational.facilities.manage')
  const hasEquipment = isFeatureNavVisible(ac, 'operational.equipment.manage')
  const hasStaff = isFeatureNavVisible(ac, 'operational.staff.manage')
  const showTriage = showTriageWorklistsNav(opts)
  const showMarketing = isFeatureNavVisible(ac, 'marketing.support_lists')
  if (!hasFacilities && !hasEquipment && !hasStaff && !showTriage && !showMarketing) {
    return []
  }

  const groups: NavGroup[] = []

  if (hasFacilities) {
    const primary: NavLinkDefinition[] = []
    if (opts.shell === 'practice') {
      const orgSlug = opts.principal.orgSlug.trim()
      if (orgSlug.length > 0) {
        primary.push(operationalSelfPracticeNavLink(orgSlug))
      }
    } else {
      primary.push(OPERATIONAL_PRACTICES_NAV_LINK)
    }
    primary.push(OPERATIONAL_LOCATIONS_NAV_LINK)
    primary.push(OPERATIONAL_OPERATING_UNITS_NAV_LINK)
    primary.push(OPERATIONAL_LOCATION_TAGS_NAV_LINK)
    if (opts.principal.isPracticeGroup === true) {
      primary.push(PRACTICE_PROFILE_NAV_LINK)
    }
    if (showTriage) {
      primary.push(TRIAGE_WORKLISTS_NAV_LINK)
    }
    groups.push({
      label: 'Operational',
      items: primary.map(linkToNavItem),
    })

    const agreements = FEATURE_NAV_FLAT_LINKS['operational.facilities.manage'] ?? []
    if (agreements.length > 0) {
      groups.push({
        label: 'Agreements',
        items: agreements.map(linkToNavItem),
      })
    }
  } else if (showTriage) {
    groups.push({
      label: 'Operational',
      items: [TRIAGE_WORKLISTS_NAV_LINK].map(linkToNavItem),
    })
  }

  if (hasEquipment) {
    const equipment = FEATURE_NAV_FLAT_LINKS['operational.equipment.manage'] ?? []
    if (equipment.length > 0) {
      groups.push({
        label: 'Equipment',
        items: equipment.map(linkToNavItem),
      })
    }
  }

  if (hasStaff) {
    const staff = FEATURE_NAV_FLAT_LINKS['operational.staff.manage'] ?? []
    if (staff.length > 0) {
      groups.push({
        label: 'Staff',
        items: staff.map(linkToNavItem),
      })
    }
  }

  if (hasFacilities || hasEquipment) {
    groups.push({
      label: 'Directory',
      items: [CONTACTS_NAV_LINK, VENDORS_NAV_LINK, EXTERNAL_CREDENTIALS_NAV_LINK].map(
        linkToNavItem,
      ),
    })
  }

  if (showMarketing) {
    groups.push({
      label: 'Marketing',
      items: [FEATURE_NAV_LINKS['marketing.support_lists']].map(linkToNavItem),
    })
  }

  return groups
}

export function buildFeatureNavGroups(opts: BuildFeatureNavGroupsOptions): NavGroup[] {
  const { shell } = opts
  const groups: NavGroup[] = []

  for (const category of categoriesForShell(shell)) {
    if (category.key === 'operational' && shell !== 'operator') {
      groups.push(...buildOperationalGroups(opts))
      continue
    }

    const categoryItems: NavMainItem[] = []

    for (const section of navSectionsInCategory(category.key, shell)) {
      const links = buildSectionLinks(opts, section.key)
      if (FLAT_SECTIONS.has(section.key) || (shell === 'operator' && section.key === 'org-admin')) {
        categoryItems.push(...links.map(linkToNavItem))
      } else {
        categoryItems.push(...sectionToNavItems(links, section.label))
      }
    }

    if (
      category.key === 'financial' &&
      DEFINITIONS_FEATURE_KEYS.some((key) => isFeatureNavVisible(opts.features, key)) &&
      !categoryItems.some((item) => item.url === DEFINITIONS_NAV_LINK.url)
    ) {
      categoryItems.push(linkToNavItem(KPI_HISTORY_NAV_LINK), linkToNavItem(DEFINITIONS_NAV_LINK))
    }

    if (categoryItems.length > 0) {
      groups.push({ label: category.label, items: categoryItems })
    }
  }

  return groups
}
