import type { FeatureKey, NavSectionKey } from '@quiver/types'
import {
  Building2,
  Calendar,
  ClipboardList,
  Calculator,
  CircleDollarSign,
  FlaskConical,
  Fingerprint,
  GitBranch,
  LayoutDashboard,
  LayoutGrid,
  MapPin,
  Settings2,
  Stethoscope,
  Table2,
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

/**
 * Extra nav links shown in addition to {@link FEATURE_NAV_LINKS} when the feature
 * is enabled. Used during migrations that keep legacy tools reachable under the
 * same grant (e.g. equilibrium VCP alongside Archimedes).
 */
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
    title: 'Locations',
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
  'operational.facilities.manage': {
    title: 'Facilities management',
    url: '/operational/facilities',
    icon: <Building2 className="size-4" />,
  },
  'operational.equipment.manage': {
    title: 'Equipment management',
    url: '/operational/equipment',
    icon: <Wrench className="size-4" />,
  },
  'guest-workflow-access': {
    title: 'Guest workflows',
    url: '/workflows',
    icon: <ClipboardList className="size-4" />,
  },
}

export type OperatorNavSectionKey = 'organizations' | 'identity' | 'access-control' | 'workflows'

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
}

const OPERATOR_SECTION_KEYS = new Set<NavSectionKey>([
  'organizations',
  'identity',
  'access-control',
  'workflows',
])

export function isOperatorNavSection(section: NavSectionKey): section is OperatorNavSectionKey {
  return OPERATOR_SECTION_KEYS.has(section)
}
