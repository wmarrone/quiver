import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { isOrgAdmin } from '@/lib/orgAdmin'
import { isPlatformAdmin } from '@/lib/platformAdmin'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQueryClient } from '@tanstack/react-query'
import { Building2, Fingerprint, LayoutGrid, MapPin, Table2, TrendingUp, Users } from 'lucide-react'
import { useMemo } from 'react'
import { useLocation } from 'react-router-dom'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-outlines-wide.svg?raw'

/** Single app shell: org user nav + optional platform admin entry in the app switcher. */
export function AppLayout() {
  const { data: principal, isLoading } = useSessionQuery()
  const location = useLocation()
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null) return null
    const displayName =
      [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email

    const showPlatformSwitcher = isPlatformAdmin(principal)
    const orgAdmin = isOrgAdmin(principal)

    const apps: AppShellConfig['apps'] = [
      {
        name: 'Quiver',
        logo: <Building2 className="size-4" />,
        plan: 'Organization',
        route: '/valuation',
      },
      ...(showPlatformSwitcher
        ? [
            {
              name: 'Platform admin',
              logo: <Building2 className="size-4" />,
              plan: 'Administration',
              route: '/admin/orgs',
            },
          ]
        : []),
    ]

    const isAdminArea = location.pathname.startsWith('/admin')
    let navMain: AppShellConfig['navMain']
    let navMainGroupLabel: string

    if (isAdminArea) {
      navMain = [
        { title: 'Organizations', url: '/admin/orgs', icon: <Building2 className="size-4" /> },
        {
          title: 'Auth Domains',
          url: '/admin/auth-domains',
          icon: <Fingerprint className="size-4" />,
        },
      ]
      navMainGroupLabel = 'Platform admin'
    } else {
      navMain = [
        {
          title: 'Acquisition summary',
          url: '/valuation',
          icon: <TrendingUp className="size-4" />,
        },
        {
          title: 'P&L summary',
          url: '/valuation/pnl-summary',
          icon: <Table2 className="size-4" />,
        },
        {
          title: 'Parameters',
          url: '/valuation/parameters',
          icon: <LayoutGrid className="size-4" />,
        },
      ]
      if (orgAdmin) {
        navMain.push(
          { title: 'Users', url: '/users', icon: <Users className="size-4" /> },
          { title: 'Locations', url: '/locations', icon: <MapPin className="size-4" /> },
        )
      }
      navMainGroupLabel = 'App'
    }

    return {
      apps,
      appSwitcherAddLabel: null,
      navMain,
      user: {
        name: displayName,
        email: principal.email,
        avatar: '',
      },
      navMainGroupLabel,
    }
  }, [principal, location.pathname])

  if (isLoading || shellConfig == null) {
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
    <AppShell
      config={shellConfig}
      title={title}
      theme={theme}
      onThemeToggle={toggleTheme}
      onSignOut={onSignOut}
    />
  )
}
