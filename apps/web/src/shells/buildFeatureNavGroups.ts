import { canAccessFeature } from '@/lib/featureAccess'
import { isPhiFeatureKey } from '@/lib/phiFeatures'
import { sessionCanAccessPhi } from '@/lib/phiAccess'
import { isPlatformStaff } from '@/lib/platformAdmin'
import type { NavGroup, NavMainItem, NavSubItem } from '@quiver/core-ui/layouts'
import type { FeatureAccessResponse, FeatureKey, NavSectionKey, NavShellKey } from '@quiver/types'
import {
  featuresInNavSection,
  navCategoriesOrdered,
  navSectionsInCategory,
  ORG_TYPE_BY_KEY,
  productFamilyForFeature,
} from '@quiver/types'
import type { SessionPrincipal } from '@quiver/types'
import {
  FEATURE_NAV_LINKS,
  FEATURE_NAV_EXTRA_LINKS,
  SHOW_LEGACY_VCP_NAV_EXTRAS,
  FEATURE_NAV_FLAT_LINKS,
  APPOINTMENT_TYPE_MAPPING_NAV_LINK,
  FEE_MAPPING_NAV_LINK,
  OPERATIONAL_LOCATIONS_NAV_LINK,
  OPERATIONAL_LOCATION_TAGS_NAV_LINK,
  OPERATIONAL_OPERATING_UNITS_NAV_LINK,
  OPERATIONAL_PRACTICES_NAV_LINK,
  PRACTICE_PROFILE_NAV_LINK,
  CONTACTS_NAV_LINK,
  EXTERNAL_CREDENTIALS_NAV_LINK,
  VENDORS_NAV_LINK,
  VCP_PLANS_NAV_LINK,
  isOperatorNavSection,
  OPERATOR_NAV_LINKS,
  operationalSelfPracticeNavLink,
  type NavLinkDefinition,
} from './navRegistry'

export type BuildFeatureNavGroupsOptions = {
  shell: NavShellKey
  principal: SessionPrincipal
  features: FeatureAccessResponse
  includeLocations: boolean
}

/** Sections whose links render as flat top-level items instead of a collapsed group. */
const FLAT_SECTIONS = new Set<NavSectionKey>(['facilities', 'equipment'])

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

const SUPPORT_SERVICE_ORG_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code

function nonclinicalNavKind(
  principal: SessionPrincipal,
): 'unrestricted' | 'none' | 'units' {
  return principal.nonclinicalScopeKind ?? 'unrestricted'
}

function shouldIncludeFeature(
  featureKey: FeatureKey,
  shell: NavShellKey,
  ac: FeatureAccessResponse,
  includeLocations: boolean,
  operationalScopeOrgCount: number,
  canAccessPhi: boolean,
  scopeKind: 'unrestricted' | 'none' | 'units',
  isPracticeGroup: boolean,
  orgType: number,
): boolean {
  if (scopeKind === 'none') {
    if (featureKey === 'vcp.calculator') {
      return canAccessFeature(ac, featureKey)
    }
    if (productFamilyForFeature(featureKey) === 'business') {
      return false
    }
  }
  if (scopeKind === 'units' && featureKey.startsWith('acquisitions.')) {
    return false
  }
  if (featureKey === 'org-admin.locations.manage' && !includeLocations) {
    return false
  }
  if (
    (featureKey === 'operational.facilities.manage' ||
      featureKey === 'operational.equipment.manage') &&
    operationalScopeOrgCount === 0
  ) {
    return false
  }
  if (featureKey === 'financial.dashboard.practice' && shell !== 'practice') {
    return false
  }
  if (featureKey === 'financial.dashboard.portfolio' && shell !== 'portfolio') {
    return false
  }
  if (isPhiFeatureKey(featureKey) && !canAccessPhi) {
    return false
  }
  if (productFamilyForFeature(featureKey) === 'clinical') {
    const allowClinicalNav =
      shell === 'practice' ||
      shell === 'operator' ||
      (shell === 'portfolio' && (isPracticeGroup || orgType === SUPPORT_SERVICE_ORG_TYPE))
    if (!allowClinicalNav) {
      return false
    }
  }
  return canAccessFeature(ac, featureKey)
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

  // Extra links (e.g. legacy Equilibrium VCP tools) are only exposed to platform
  // staff, including while they impersonate another org. Customer users never see
  // them even though they share the same feature grant. Currently also gated by
  // SHOW_LEGACY_VCP_NAV_EXTRAS (sidebar hidden; routes kept).
  const includeExtras = SHOW_LEGACY_VCP_NAV_EXTRAS && isPlatformStaff(principal)

  const canAccessPhi = sessionCanAccessPhi(principal)
  const scopeKind = nonclinicalNavKind(principal)
  const links: NavLinkDefinition[] = []
  for (const feat of featuresInNavSection(sectionKey)) {
    if (
      !shouldIncludeFeature(
        feat.key,
        shell,
        ac,
        opts.includeLocations,
        opts.principal.operationalScopeOrgCount ?? 1,
        canAccessPhi,
        scopeKind,
        opts.principal.isPracticeGroup === true,
        opts.principal.orgType,
      )
    ) {
      continue
    }
    const flat = FEATURE_NAV_FLAT_LINKS[feat.key]
    if (flat != null) {
      links.push(...flat)
    } else {
      links.push(FEATURE_NAV_LINKS[feat.key])
    }
    const extras = FEATURE_NAV_EXTRA_LINKS[feat.key]
    if (extras != null && includeExtras) {
      links.push(...extras)
    }
  }
  if (
    sectionKey === 'org-admin' &&
    shell === 'practice' &&
    scopeKind !== 'none' &&
    (canAccessFeature(ac, 'org-admin.users.manage') ||
      canAccessFeature(ac, 'org-admin.locations.manage'))
  ) {
    links.push(APPOINTMENT_TYPE_MAPPING_NAV_LINK)
    links.push(FEE_MAPPING_NAV_LINK)
  }
  if (
    sectionKey === 'facilities' &&
    (opts.principal.operationalScopeOrgCount ?? 1) > 0 &&
    (canAccessFeature(ac, 'operational.facilities.manage') ||
      canAccessFeature(ac, 'operational.equipment.manage'))
  ) {
    // Operator shell legacy flat path. Practice/portfolio use buildOperationalGroups.
    links.push(CONTACTS_NAV_LINK)
    links.push(VENDORS_NAV_LINK)
    links.push(EXTERNAL_CREDENTIALS_NAV_LINK)
  }
  if (
    sectionKey === 'vcp' &&
    scopeKind === 'unrestricted' &&
    (canAccessFeature(ac, 'vcp.calculator') || canAccessFeature(ac, 'vcp.planner'))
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
function buildOperationalGroups(opts: BuildFeatureNavGroupsOptions): NavGroup[] {
  const ac = opts.features
  if (nonclinicalNavKind(opts.principal) === 'none') {
    return []
  }
  const scopeCount = opts.principal.operationalScopeOrgCount ?? 1
  if (scopeCount === 0) {
    return []
  }

  const hasFacilities = canAccessFeature(ac, 'operational.facilities.manage')
  const hasEquipment = canAccessFeature(ac, 'operational.equipment.manage')
  if (!hasFacilities && !hasEquipment) {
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

  if (hasFacilities || hasEquipment) {
    groups.push({
      label: 'Directory',
      items: [CONTACTS_NAV_LINK, VENDORS_NAV_LINK, EXTERNAL_CREDENTIALS_NAV_LINK].map(
        linkToNavItem,
      ),
    })
  }

  return groups
}

export function buildFeatureNavGroups(opts: BuildFeatureNavGroupsOptions): NavGroup[] {
  const { shell } = opts
  const groups: NavGroup[] = []

  for (const category of navCategoriesOrdered()) {
    if (category.key === 'operational' && shell !== 'operator') {
      groups.push(...buildOperationalGroups(opts))
      continue
    }

    const categoryItems: NavMainItem[] = []

    for (const section of navSectionsInCategory(category.key, shell)) {
      const links = buildSectionLinks(opts, section.key)
      if (FLAT_SECTIONS.has(section.key)) {
        categoryItems.push(...links.map(linkToNavItem))
      } else {
        categoryItems.push(...sectionToNavItems(links, section.label))
      }
    }

    if (categoryItems.length > 0) {
      groups.push({ label: category.label, items: categoryItems })
    }
  }

  return groups
}
