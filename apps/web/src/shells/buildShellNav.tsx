import { canAccessFeature } from '@/lib/featureAccess'
import type { NavGroup, NavMainItem } from '@quiver/core-ui/layouts'
import type { SessionPrincipal } from '@quiver/types'
import type { FeatureAccessResponse } from '@quiver/types'
import {
  Building2,
  Calculator,
  FlaskConical,
  Fingerprint,
  GitBranch,
  LayoutGrid,
  MapPin,
  Settings2,
  Stethoscope,
  Table2,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react'
import type { ShellKey } from './pickShell'

export type NavBuildContext = {
  shell: ShellKey
  principal: SessionPrincipal
  features: string[]
}

function appendCustomerProductNavItems(
  items: NavMainItem[],
  ac: FeatureAccessResponse,
  opts: { includeLocations: boolean },
): void {
  if (canAccessFeature(ac, 'acquisitions.summary')) {
    items.push({
      title: 'Acquisition summary',
      url: '/valuation',
      icon: <TrendingUp className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'acquisitions.pnl-summary')) {
    items.push({
      title: 'P&L summary',
      url: '/valuation/pnl-summary',
      icon: <Table2 className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'acquisitions.parameters')) {
    items.push({
      title: 'P&L detail',
      url: '/valuation/parameters',
      icon: <LayoutGrid className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'vcp.calculator')) {
    items.push({
      title: 'VCP Calculator',
      url: '/vcp',
      icon: <Calculator className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'bullseye.viewer')) {
    items.push({
      title: 'Bullseye Viewer',
      url: '/bullseye',
      icon: <Target className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'bullseye.simulator')) {
    items.push({
      title: 'Bullseye Simulator',
      url: '/bullseye/simulator',
      icon: <FlaskConical className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'org-admin.users.manage')) {
    items.push({ title: 'Users', url: '/users', icon: <Users className="size-4" /> })
  }
  if (opts.includeLocations && canAccessFeature(ac, 'org-admin.locations.manage')) {
    items.push({ title: 'Locations', url: '/locations', icon: <MapPin className="size-4" /> })
  }
  if (canAccessFeature(ac, 'cdr.clinical-review.read')) {
    items.push({
      title: 'Clinical Data Review',
      url: '/clinical-review',
      icon: <Stethoscope className="size-4" />,
    })
  }
}

function operatorAdminNavItems(principal: SessionPrincipal): NavMainItem[] {
  if (!principal.homeIsAdmin) {
    return []
  }
  return [
    {
      title: 'Org network',
      url: '/admin/org-network',
      icon: <GitBranch className="size-4" />,
    },
    {
      title: 'Organizations',
      url: '/admin/orgs',
      icon: <Building2 className="size-4" />,
    },
    {
      title: 'Auth Domains',
      url: '/admin/auth-domains',
      icon: <Fingerprint className="size-4" />,
    },
    {
      title: 'Feature access',
      url: '/admin/feature-access',
      icon: <Settings2 className="size-4" />,
    },
  ]
}

/** Collect nav item URLs from built groups (for platform path allowlist). */
export function navUrlsFromGroups(groups: NavGroup[]): string[] {
  return groups.flatMap((g) => g.items.map((i) => i.url))
}

function isPathUnderNavUrl(pathname: string, url: string): boolean {
  if (url === '/') {
    return pathname === '/'
  }
  return pathname === url || pathname.startsWith(`${url}/`)
}

export function buildShellNav(ctx: NavBuildContext): NavGroup[] {
  const { shell, principal } = ctx
  const ac: FeatureAccessResponse = { features: ctx.features }

  if (shell === 'operator') {
    const adminItems = operatorAdminNavItems(principal)
    const toolItems: NavMainItem[] = []
    appendCustomerProductNavItems(toolItems, ac, { includeLocations: false })

    const groups: NavGroup[] = []
    if (adminItems.length > 0) {
      groups.push({ label: 'Platform admin', items: adminItems })
    }
    if (toolItems.length > 0) {
      groups.push({ label: 'Tools', items: toolItems })
    }
    return groups
  }

  const items: NavMainItem[] = []
  appendCustomerProductNavItems(items, ac, { includeLocations: shell === 'practice' })

  const label = shell === 'practice' ? 'Practice' : shell === 'portfolio' ? 'Organization' : 'App'

  return [{ label, items }]
}

/** First path operators should land on when the current URL is not allowed. */
export function platformDefaultPath(
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): string {
  if (principal.homeIsAdmin) {
    return '/admin/orgs'
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell: 'operator',
      principal,
      features: features.features,
    }),
  )
  return urls[0] ?? '/bullseye/simulator'
}

/** Whether a pathname is reachable for the platform shell (nav + admin subtree rules). */
export function isPlatformPathAllowed(
  pathname: string,
  principal: SessionPrincipal,
  features: FeatureAccessResponse,
): boolean {
  if (principal.homeIsAdmin && (pathname === '/admin' || pathname.startsWith('/admin/'))) {
    return true
  }
  const urls = navUrlsFromGroups(
    buildShellNav({
      shell: 'operator',
      principal,
      features: features.features,
    }),
  )
  return urls.some((url) => isPathUnderNavUrl(pathname, url))
}
