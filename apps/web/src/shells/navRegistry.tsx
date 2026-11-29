import type { FeatureKey, NavSectionKey } from '@quiver/types'
import {
  Activity,
  Archive,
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
  History,
  Inbox,
  KeyRound,
  Landmark,
  Layers,
  LayoutDashboard,
  ListChecks,
  MapPin,
  Settings,
  Settings2,
  Store,
  Stethoscope,
  Tags,
  Target,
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

export const ADJUSTMENT_TYPE_MAPPING_NAV_LINK: NavLinkDefinition = {
  title: 'Adjustment types',
  url: '/adjustment-type-mappings',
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

/** Financial-dashboard-gated PHI lists; last item in the primary Operational group. */
export const TRIAGE_WORKLISTS_NAV_LINK: NavLinkDefinition = {
  title: 'Triage worklists',
  url: '/operational/triage-worklists',
  icon: <ListChecks className="size-4" />,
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
  title: 'VCP Plans',
  url: '/vcp/plans',
  icon: <ClipboardList className="size-4" />,
}

export const KPI_HISTORY_NAV_LINK: NavLinkDefinition = {
  title: 'KPI history',
  url: '/kpi-history',
  icon: <History className="size-4" />,
}

export const DEFINITIONS_NAV_LINK: NavLinkDefinition = {
  title: 'Metric definitions',
  url: '/definitions',
  icon: <BookOpen className="size-4" />,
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

/** Operator-shell label for the Platform org's own user list. */
export const PLATFORM_USERS_NAV_LINK: NavLinkDefinition = {
  title: 'Platform Users',
  url: '/users',
  icon: <Users className="size-4" />,
}

export const PLATFORM_STATUS_NAV_LINK: NavLinkDefinition = {
  title: 'Platform status',
  url: '/admin/status',
  icon: <Activity className="size-4" />,
}

export const PLATFORM_SETTINGS_NAV_LINK: NavLinkDefinition = {
  title: 'Platform settings',
  url: '/admin/platform-settings',
  icon: <Settings className="size-4" />,
}

export const SUNO_INBOUND_NAV_LINK: NavLinkDefinition = {
  title: 'Suno inbound',
  url: '/admin/suno-inbound',
  icon: <Inbox className="size-4" />,
}

export const BACKGROUND_WORK_NAV_LINK: NavLinkDefinition = {
  title: 'Background work',
  url: '/admin/background-work',
  icon: <ListChecks className="size-4" />,
}

export const FEATURE_NAV_LINKS: Record<FeatureKey, NavLinkDefinition> = {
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
  'cdr.noah-deleted.read': {
    title: 'Deleted in Noah',
    url: '/clinical-review/deleted-in-noah',
    icon: <Archive className="size-4" />,
  },
  'vcp.calculator': {
    title: 'VCP Calculator',
    url: '/vcp',
    icon: <Calculator className="size-4" />,
    matchEnd: true,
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
  'intake.consent': {
    title: 'Guest workflows',
    url: '/workflows',
    icon: <ClipboardList className="size-4" />,
  },
  'intake.signature': {
    title: 'Guest workflows',
    url: '/workflows',
    icon: <ClipboardList className="size-4" />,
  },
  'consent.author': {
    title: 'Consent documents',
    url: '/admin/consent-documents',
    icon: <FileSignature className="size-4" />,
  },
  'consent.approve': {
    title: 'Consent documents',
    url: '/admin/consent-documents',
    icon: <FileSignature className="size-4" />,
  },
  'consent.withdraw': {
    title: 'Guest workflows',
    url: '/workflows',
    icon: <ClipboardList className="size-4" />,
  },
  'marketing.support_lists': {
    title: 'Support lists',
    url: '/marketing/lists',
    icon: <ListChecks className="size-4" />,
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
      title: 'Organizations',
      url: '/admin/orgs',
      icon: <Building2 className="size-4" />,
      matchEnd: true,
    },
    {
      title: 'Network Map',
      url: '/admin/org-network',
      icon: <GitBranch className="size-4" />,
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
    {
      title: 'Consent documents',
      url: '/admin/consent-documents',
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
