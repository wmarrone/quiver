import { ImpersonationBanner } from '@/components/impersonation/ImpersonationBanner'
import { OrgSwitcherBanner } from '@/components/org/OrgSwitcherBanner'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell } from '@quiver/core-ui/layouts'
import type { AppShellConfig } from '@quiver/core-ui/layouts'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import aaLogoWide from '@quiver/core-ui/assets/brand/aa-logo-wide.svg?raw'
import { useMemo } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { buildShellNav, isShellPathAllowed, shellDefaultPath } from './buildShellNav'
import { pickShell } from './pickShell'

function buildShellConfig(
  shell: NonNullable<ReturnType<typeof pickShell>>,
  principal: SessionPrincipal,
  features: string[],
): AppShellConfig {
  const displayName =
    [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email

  return {
    navGroups: buildShellNav({ shell, principal, features }),
    user: { name: displayName, email: principal.email, avatar: '' },
  }
}

export function ShellSelector() {
  const location = useLocation()
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const { data: access, isLoading: accessLoading } = useFeatureAccessQuery({ scope: 'shell' })
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()

  const principal: SessionPrincipal | undefined = session?.principal
  const impersonation: SessionImpersonation | null = session?.impersonation ?? null

  const shell = principal != null ? pickShell(principal, impersonation) : null

  const featureList = access?.features ?? []

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null || shell == null) return null
    return buildShellConfig(shell, principal, featureList)
  }, [principal, shell, featureList])

  if (sessionLoading || principal == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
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

  if (
    shell != null &&
    location.pathname !== '/' &&
    !isShellPathAllowed(shell, location.pathname, principal, { features: featureList })
  ) {
    return <Navigate to={shellDefaultPath(shell, principal, { features: featureList })} replace />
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
      className="text-night-dark dark:text-sidebar-foreground inline-block [&>svg]:h-9 [&>svg]:w-auto sm:[&>svg]:h-11"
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
