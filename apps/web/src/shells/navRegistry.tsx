import type { FeatureKey, NavSectionKey } from '@quiver/types'
import {
  BadgeCheck,
  BookOpen,
  Building2,
  Calendar,
  ClipboardList,
  Calculator,
  CircleDollarSign,
  Contact,
  Ear,
  FileSignature,
  FolderOpen,
  FlaskConical,
  Fingerprint,
  GitBranch,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Settings2,
  Store,
  Stethoscope,
  Table2,
  Tags,
  Target,
  TrendingUp,
  Users,
  Wrench,
} from 'lucide-react'
import type { ReactNode } from 'react'

export type NavLinkDefinition = {
  title: string
  url: string
  icon: ReactNode
  /** When true, sidebar highlights only on exact path match. */
  matchEnd?: boolean
}

export const APPOINTMENT_TYPE_MAPPING_NAV_LINK: NavLinkDefinition = {
  title: 'Appointment types',
  url: '/appointment-types',
  icon: <Calendar className="size-4" />,
}

export const FEE_MAPPING_NAV_LINK: NavLinkDefinition = {
  title: 'TPA fee mappings',
  url: '/fee-mappings',
  icon: <CircleDollarSign className="size-4" />,
}

/** Portfolio IWMS practices list (primary anchor). */
export const OPERATIONAL_PRACTICES_NAV_LINK: NavLinkDefinition = {
  title: 'Practices',
  url: '/operational/practices',
  icon: <Landmark className="size-4" />,
  matchEnd: true,
}

/**
 * Practice-shell IWMS anchor: the caller's own practice dashboard.
 * Portfolio shells use {@link OPERATIONAL_PRACTICES_NAV_LINK} instead.
 */
export function operationalSelfPracticeNavLink(orgSlug: string): NavLinkDefinition {
  return {
    title: 'Practice',
    url: `/operational/practices/${encodeURIComponent(orgSlug)}`,
    icon: <Landmark className="size-4" />,
  }
}

/** Portfolio / practice IWMS locations (facilities lens). Practice shell also has Admin → Locations & scheduling. */
export const OPERATIONAL_LOCATIONS_NAV_LINK: NavLinkDefinition = {
  title: 'Locations',
  url: '/operational/locations',
  icon: <MapPin className="size-4" />,
  matchEnd: true,
}

/** Within-practice operating unit dashboards (IWMS lens). */
export const OPERATIONAL_OPERATING_UNITS_NAV_LINK: NavLinkDefinition = {
  title: 'Operating units',
  url: '/operational/operating-units',
  icon: <Layers className="size-4" />,
  matchEnd: true,
}

/** Overlapping location tags for IWMS filters and planner actuals. */
export const OPERATIONAL_LOCATION_TAGS_NAV_LINK: NavLinkDefinition = {
  title: 'Location tags',
  url: '/operational/location-tags',
  icon: <Tags className="size-4" />,
  matchEnd: true,
}

export const PRACTICE_PROFILE_NAV_LINK: NavLinkDefinition = {
  title: 'Practice profile',
  url: '/org-profile',
  icon: <Landmark className="size-4" />,
}

/** @deprecated Replaced by Practices list for regular portfolio networks. */
export const PRACTICE_PROFILES_NAV_LINK: NavLinkDefinition = {
  title: 'Practice profiles',
  url: '/org-profile',
  icon: <Landmark className="size-4" />,
}

export const CONTACTS_NAV_LINK: NavLinkDefinition = {
  title: 'Contacts',
  url: '/operational/facilities/contacts',
  icon: <Contact className="size-4" />,
}

export const VENDORS_NAV_LINK: NavLinkDefinition = {
  title: 'Vendors',
  url: '/operational/facilities/vendors',
  icon: <Store className="size-4" />,
}

export const EXTERNAL_CREDENTIALS_NAV_LINK: NavLinkDefinition = {
  title: 'External credentials',
  url: '/operational/facilities/external-credentials',
  icon: <KeyRound className="size-4" />,
}

export const VCP_PLANS_NAV_LINK: NavLinkDefinition = {
  title: 'Plans',
  url: '/vcp/plans',
  icon: <ClipboardList className="size-4" />,
}

/**
 * Extra nav links shown in addition to {@link FEATURE_NAV_LINKS} when the feature
 * is enabled. Used during migrations that keep legacy tools reachable under the
 * same grant (e.g. equilibrium VCP alongside Archimedes).
 *
 * Flip {@link SHOW_LEGACY_VCP_NAV_EXTRAS} to re-expose these in the sidebar.
 * Temporarily false for demo; route modules remain in the tree.
 */
export const SHOW_LEGACY_VCP_NAV_EXTRAS = false

export const FEATURE_NAV_EXTRA_LINKS: Partial<Record<FeatureKey, readonly NavLinkDefinition[]>> = {
  'vcp.calculator': [
    {
      title: 'VCP Calculator (Legacy)',
      url: '/vcp/legacy',
      icon: <Calculator className="size-4" />,
    },
  ],
  'vcp.planner': [
    {
      title: 'VCP Planner (Legacy)',
      url: '/vcp/legacy/planner',
      icon: <Calculator className="size-4" />,
    },
  ],
}

/**
 * When present, these links replace the single {@link FEATURE_NAV_LINKS} entry for
 * the feature and are emitted as flat top-level nav items (see FLAT_SECTIONS).
 */
export const FEATURE_NAV_FLAT_LINKS: Partial<Record<FeatureKey, readonly NavLinkDefinition[]>> = {
  'operational.facilities.manage': [
    {
      title: 'Contracts',
      url: '/operational/facilities/contracts',
      icon: <FileSignature className="size-4" />,
    },
    {
      title: 'Licenses',
      url: '/operational/facilities/licenses',
      icon: <BadgeCheck className="size-4" />,
    },
    {
      title: 'Documents',
      url: '/operational/documents',
      icon: <FolderOpen className="size-4" />,
    },
  ],
  'operational.equipment.manage': [
    {
      title: 'Audiology equipment',
      url: '/operational/equipment/audiology',
      icon: <Ear className="size-4" />,
    },
    {
      title: 'Business equipment',
      url: '/operational/equipment/business',
      icon: <Building2 className="size-4" />,
    },
  ],
}

export const FEATURE_NAV_LINKS: Record<FeatureKey, NavLinkDefinition> = {
  'acquisitions.summary': {
    title: 'Acquisition summary',
    url: '/valuation',
    icon: <TrendingUp className="size-4" />,
  },
  'acquisitions.pnl-summary': {
    title: 'P&L summary',
    url: '/valuation/pnl-summary',
    icon: <Table2 className="size-4" />,
  },
  'acquisitions.parameters': {
    title: 'P&L detail',
    url: '/valuation/parameters',
    icon: <LayoutGrid className="size-4" />,
  },
  'org-admin.users.manage': {
    title: 'Users',
    url: '/users',
    icon: <Users className="size-4" />,
  },
  'org-admin.locations.manage': {
    title: 'Locations & scheduling',
    url: '/locations',
    icon: <MapPin className="size-4" />,
  },
  'cdr.clinical-review.read': {
    title: 'Clinical Data Review',
    url: '/clinical-review',
    icon: <Stethoscope className="size-4" />,
  },
  'vcp.calculator': {
    title: 'VCP Calculator',
    url: '/vcp',
    icon: <Calculator className="size-4" />,
  },
  'vcp.planner': {
    title: 'VCP Planner',
    url: '/vcp/planner',
    icon: <Calculator className="size-4" />,
  },
  'bullseye.viewer': {
    title: 'Bullseye Viewer',
    url: '/bullseye',
    icon: <Target className="size-4" />,
  },
  'bullseye.simulator': {
    title: 'Bullseye Simulator',
    url: '/bullseye/simulator',
    icon: <FlaskConical className="size-4" />,
  },
  'financial.dashboard.practice': {
    title: 'Practice dashboard',
    url: '/financial/practice',
    icon: <LayoutDashboard className="size-4" />,
  },
  'financial.dashboard.portfolio': {
    title: 'Portfolio dashboard',
    url: '/financial/portfolio',
    icon: <LayoutDashboard className="size-4" />,
  },
  // Fallback single-link entries (Record is total). Flat links above take precedence.
  'operational.facilities.manage': {
    title: 'Contracts',
    url: '/operational/facilities/contracts',
    icon: <FileSignature className="size-4" />,
  },
  'operational.equipment.manage': {
    title: 'Audiology equipment',
    url: '/operational/equipment/audiology',
    icon: <Wrench className="size-4" />,
  },
  'guest-workflow-access': {
    title: 'Guest workflows',
    url: '/workflows',
    icon: <ClipboardList className="size-4" />,
  },
}

export type OperatorNavSectionKey =
  | 'organizations'
  | 'identity'
  | 'access-control'
  | 'workflows'
  | 'docs'

export const OPERATOR_NAV_LINKS: Record<OperatorNavSectionKey, readonly NavLinkDefinition[]> = {
  organizations: [
    {
      title: 'Org network',
      url: '/admin/org-network',
      icon: <GitBranch className="size-4" />,
    },
    {
      title: 'Organizations',
      url: '/admin/orgs',
      icon: <Building2 className="size-4" />,
      matchEnd: true,
    },
  ],
  identity: [
    {
      title: 'Auth Domains',
      url: '/admin/auth-domains',
      icon: <Fingerprint className="size-4" />,
    },
  ],
  'access-control': [
    {
      title: 'Feature access',
      url: '/admin/feature-access',
      icon: <Settings2 className="size-4" />,
    },
  ],
  workflows: [
    {
      title: 'Questionnaires',
      url: '/admin/questionnaires',
      icon: <FlaskConical className="size-4" />,
    },
  ],
  docs: [
    {
      title: 'Documentation',
      url: '/admin/docs',
      icon: <BookOpen className="size-4" />,
    },
  ],
}

const OPERATOR_SECTION_KEYS = new Set<NavSectionKey>([
  'organizations',
  'identity',
  'access-control',
  'workflows',
  'docs',
])

export function isOperatorNavSection(section: NavSectionKey): section is OperatorNavSectionKey {
  return OPERATOR_SECTION_KEYS.has(section)
}
