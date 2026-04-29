import { isPlatformAdmin } from '@/lib/platformAdmin'
import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { useQueryClient } from '@tanstack/react-query'
import { Building2, Fingerprint } from 'lucide-react'
import { useMemo } from 'react'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-outlines-wide.svg?raw'

export function AdminLayout() {
  const { data: principal, isLoading } = useSessionQuery()
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const showAdminNav = isPlatformAdmin(principal ?? undefined)

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null) return null
    const displayName =
      [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email
    return {
      teams: [
        {
          name: 'Platform admin',
          logo: <Building2 className="size-4" />,
          plan: 'Quiver',
        },
      ],
      featureSetSwitcherAddLabel: null,
      navMain: showAdminNav
        ? [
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
          ]
        : [],
      navProjects: [],
      user: {
        name: displayName,
        email: principal.email,
        avatar: '',
      },
      navMainGroupLabel: 'Platform',
    }
  }, [principal, showAdminNav])

  if (isLoading || shellConfig == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full max-w-4xl" />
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
      sidebarInsetClassName="min-w-0 p-6"
    />
  )
}
