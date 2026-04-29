import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQueryClient } from '@tanstack/react-query'
import { Building2, MapPin, Users } from 'lucide-react'
import { useMemo } from 'react'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-outlines-wide.svg?raw'

export function OrgAdminLayout() {
  const { data: principal, isLoading } = useSessionQuery()
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null) return null
    const displayName =
      [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email
    return {
      teams: [
        {
          name: 'Organization',
          logo: <Building2 className="size-4" />,
          plan: 'Quiver',
        },
      ],
      featureSetSwitcherAddLabel: null,
      navMain: [
        {
          title: 'Users',
          url: '/users',
          icon: <Users className="size-4" />,
        },
        {
          title: 'Locations',
          url: '/locations',
          icon: <MapPin className="size-4" />,
        },
      ],
      navProjects: [],
      user: {
        name: displayName,
        email: principal.email,
        avatar: '',
      },
      navMainGroupLabel: 'Organization',
    }
  }, [principal])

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
