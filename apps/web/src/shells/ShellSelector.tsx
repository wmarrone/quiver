import { ImpersonationBanner } from '@/components/impersonation/ImpersonationBanner'
import { OrgSwitcherBanner } from '@/components/org/OrgSwitcherBanner'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { canAccessFeature } from '@/lib/featureAccess'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-outlines-wide.svg?raw'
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
import { useMemo } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { pickShell, type ShellKey } from './pickShell'

function buildShellConfig(
  shell: ShellKey,
  principal: SessionPrincipal,
  access: NonNullable<ReturnType<typeof useFeatureAccessQuery>['data']> | null,
  pathname: string,
): AppShellConfig {
  const ac = access ?? { features: [] }
  const displayName =
    [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email

  if (shell === 'operator') {
    const isAdminArea = pathname.startsWith('/admin')
    const navMain: AppShellConfig['navMain'] = []
    navMain.push({
      title: 'Bullseye Simulator',
      url: '/bullseye/simulator',
      icon: <FlaskConical className="size-4" />,
    })
    if (isAdminArea) {
      navMain.push({
        title: 'Org network',
        url: '/admin/org-network',
        icon: <GitBranch className="size-4" />,
      })
      navMain.push({
        title: 'Organizations',
        url: '/admin/orgs',
        icon: <Building2 className="size-4" />,
      })
      navMain.push({
        title: 'Auth Domains',
        url: '/admin/auth-domains',
        icon: <Fingerprint className="size-4" />,
      })
      navMain.push({
        title: 'Feature access',
        url: '/admin/feature-access',
        icon: <Settings2 className="size-4" />,
      })
    }
    return {
      apps: [
        {
          name: 'Platform admin',
          logo: <Building2 className="size-4" />,
          plan: 'Administration',
          route: '/admin/orgs',
        },
      ],
      appSwitcherAddLabel: null,
      navMain,
      user: { name: displayName, email: principal.email, avatar: '' },
      navMainGroupLabel: 'Platform admin',
    }
  }

  const apps: AppShellConfig['apps'] = [
    {
      name: 'Quiver',
      logo: <Building2 className="size-4" />,
      plan: shell === 'practice' ? 'Practice' : 'Organization',
      route: '/valuation',
    },
  ]

  const navMain: AppShellConfig['navMain'] = []
  if (canAccessFeature(ac, 'acquisitions.summary')) {
    navMain.push({
      title: 'Acquisition summary',
      url: '/valuation',
      icon: <TrendingUp className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'acquisitions.pnl-summary')) {
    navMain.push({
      title: 'P&L summary',
      url: '/valuation/pnl-summary',
      icon: <Table2 className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'acquisitions.parameters')) {
    navMain.push({
      title: 'P&L detail',
      url: '/valuation/parameters',
      icon: <LayoutGrid className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'vcp.calculator')) {
    navMain.push({
      title: 'VCP Calculator',
      url: '/vcp',
      icon: <Calculator className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'bullseye.viewer')) {
    navMain.push({
      title: 'Bullseye Viewer',
      url: '/bullseye',
      icon: <Target className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'bullseye.simulator')) {
    navMain.push({
      title: 'Bullseye Simulator',
      url: '/bullseye/simulator',
      icon: <FlaskConical className="size-4" />,
    })
  }
  if (canAccessFeature(ac, 'org-admin.users.manage')) {
    navMain.push({ title: 'Users', url: '/users', icon: <Users className="size-4" /> })
  }
  if (shell === 'practice' && canAccessFeature(ac, 'org-admin.locations.manage')) {
    navMain.push({ title: 'Locations', url: '/locations', icon: <MapPin className="size-4" /> })
  }
  if (canAccessFeature(ac, 'cdr.clinical-review.read')) {
    navMain.push({
      title: 'Clinical Data Review',
      url: '/clinical-review',
      icon: <Stethoscope className="size-4" />,
    })
  }

  const group = shell === 'practice' ? 'Practice' : shell === 'portfolio' ? 'Organization' : 'App'

  return {
    apps,
    appSwitcherAddLabel: null,
    navMain,
    user: { name: displayName, email: principal.email, avatar: '' },
    navMainGroupLabel: group,
  }
}

export function ShellSelector() {
  const location = useLocation()
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const { data: access, isLoading: accessLoading } = useFeatureAccessQuery()
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const principal: SessionPrincipal | undefined = session?.principal
  const impersonation: SessionImpersonation | null = session?.impersonation ?? null

  const shell = principal != null ? pickShell(principal, impersonation) : null

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null || shell == null) return null
    if (shell === 'no_access') return null
    return buildShellConfig(shell, principal, access ?? null, location.pathname)
  }, [principal, shell, access, location.pathname])

  if (sessionLoading || principal == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (
    shell === 'operator' &&
    !location.pathname.startsWith('/admin') &&
    !location.pathname.startsWith('/bullseye/simulator')
  ) {
    return <Navigate to="/admin/orgs" replace />
  }

  if (shell === 'no_access') {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 p-8">
        <h1 className="text-xl font-semibold">No product access</h1>
        <p className="text-muted-foreground max-w-md text-center text-sm">
          Your platform account is not provisioned for Quiver yet. Contact an administrator.
        </p>
      </div>
    )
  }

  if (accessLoading || shellConfig == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  async function onSignOut() {
    await client.auth.logout()
    await qc.invalidateQueries({ queryKey: ['session'] })
    await qc.invalidateQueries({ queryKey: ['featureAccess'] })
  }

  const title = (
    <span
      role="img"
      aria-label="Arrow Audiology"
      className="inline-block text-[#02262C] dark:text-cyan-400 [&>svg]:h-9 [&>svg]:w-auto sm:[&>svg]:h-11"
      dangerouslySetInnerHTML={{ __html: aaLogoWide }}
    />
  )

  return (
    <>
      <ImpersonationBanner impersonation={impersonation} />
      <OrgSwitcherBanner />
      <AppShell
        config={shellConfig}
        title={title}
        theme={theme}
        onThemeToggle={toggleTheme}
        onSignOut={onSignOut}
      />
    </>
  )
}
