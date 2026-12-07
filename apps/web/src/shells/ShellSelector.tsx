import { ActAsUserDialog } from '@/components/impersonation/ActAsUserDialog'
import { ImpersonationBanner } from '@/components/impersonation/ImpersonationBanner'
import {
  PatientChangeDialog,
  StillPresentingBanner,
  endPresenterSessionNow,
} from '@/features/presenter'
import { clearClinicalPracticeOnSessionTeardown } from '@/hooks/clinicalPracticeContext'
import { ClinicalPracticeProvider } from '@/hooks/clinicalPracticeContext'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useMyOrgsQuery, useSetActiveOrgMutation } from '@/hooks/useMyOrgs'
import { useOrg } from '@/hooks/useOrg'
import { useSessionQuery } from '@/hooks/useSession'
import { useTheme } from '@/hooks/use-theme'
import { isOperatorSession } from '@/lib/platformAdmin'
import { resetAllQueries } from '@/lib/resetAppState'
import { useAssistantGrantQuery } from '@/hooks/useAssistantGrant'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AppShell, BrandWordmark, resolveNavTitle } from '@quiver/core-ui/layouts'
import type { AppShellConfig, OrgSwitcherConfig } from '@quiver/core-ui/layouts'
import { Button } from '@quiver/core-ui/components/ui/button'
import { DropdownMenuItem } from '@quiver/core-ui/components/ui/dropdown-menu'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQueryClient } from '@tanstack/react-query'
import type { SessionImpersonation, SessionPrincipal } from '@quiver/types'
import {
  MISSING_ORG_NAME,
  formatMembershipRoleLabel,
  formatOrgNameWithEhrBinding,
  ORG_TYPE_BY_CODE,
} from '@quiver/types'
import aaLogoWide from '@quiver/core-ui/assets/brand/AA-Logo-Wide.svg?raw'
import { useMemo, useCallback, useEffect, useState } from 'react'
import { Bot } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { buildOrgDetailNav, orgDetailNavHasVcpPlans } from './buildOrgDetailNav'
import { buildShellNav } from './buildShellNav'
import { pickShell } from './pickShell'

function membershipRoleDescription(
  orgType: number,
  isPracticeGroup: boolean,
  isAdmin: boolean,
  isProvider: boolean,
): string {
  const rolePart = formatMembershipRoleLabel(orgType, isPracticeGroup, isAdmin, isProvider)
  const typeName = ORG_TYPE_BY_CODE.get(orgType)?.name
  return typeName != null ? `${typeName} · ${rolePart}` : rolePart
}

function parseAdminOrgSlug(pathname: string): string | undefined {
  const m = pathname.match(/^\/admin\/orgs\/([^/]+)(?:\/|$)/)
  const raw = m?.[1]
  if (raw == null || raw === 'new') {
    return undefined
  }
  try {
    return decodeURIComponent(raw)
  } catch {
    return raw
  }
}

export function ShellSelector() {
  const location = useLocation()
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const { data: access, isLoading: accessLoading } = useFeatureAccessQuery()
  const client = useApiClient()
  const qc = useQueryClient()
  const { theme, toggleTheme } = useTheme()
  const [actAsOpen, setActAsOpen] = useState(false)
  const navigate = useNavigate()
  const assistantGrant = useAssistantGrantQuery()
  const assistantMenu =
    assistantGrant.data?.enabled === true ? (
      <DropdownMenuItem
        onSelect={() => {
          navigate('/settings/assistant')
        }}
      >
        <Bot />
        Assistant Connector
      </DropdownMenuItem>
    ) : undefined

  const principal: SessionPrincipal | undefined = session?.principal
  const impersonation: SessionImpersonation | null = session?.impersonation ?? null
  const isOperator = isOperatorSession(principal, impersonation)

  // While impersonating, isOperator is false — fetch the target user's memberships.
  const { data: myOrgs } = useMyOrgsQuery(!isOperator)
  const setActiveOrg = useSetActiveOrgMutation()

  const shell = principal != null ? pickShell(principal, impersonation) : null

  const featureList = access?.features ?? []
  const featureAccess = access ?? { features: featureList }

  const orgDetailSlug = isOperator ? parseAdminOrgSlug(location.pathname) : undefined
  const orgDetailQuery = useOrg(orgDetailSlug)

  const shellConfig: AppShellConfig | null = useMemo(() => {
    if (principal == null || shell == null) return null
    const displayName =
      [principal.firstName, principal.lastName].filter(Boolean).join(' ') || principal.email
    const orgNav =
      orgDetailSlug != null
        ? buildOrgDetailNav({
            orgSlug: orgDetailSlug,
            orgName: orgDetailQuery.data?.name ?? '',
            orgType: orgDetailQuery.data?.type,
            ehrSystem: orgDetailQuery.data?.ehrSystem,
            ehrPracticeId: orgDetailQuery.data?.ehrPracticeId,
            isPracticeGroup: orgDetailQuery.data?.isPracticeGroup === true,
            features: featureList,
            patientIntakeViewEnabled: session?.patientIntakeViewEnabled === true,
          })
        : []
    const baseNav = buildShellNav({
      shell,
      principal,
      features: featureAccess,
      omitStandaloneVcpPlans: orgDetailNavHasVcpPlans(orgNav),
    })
    const navGroups =
      orgNav.length > 0 && baseNav.length > 0
        ? [...orgNav, { ...baseNav[0]!, separatorBefore: true }, ...baseNav.slice(1)]
        : orgNav.length > 0
          ? orgNav
          : baseNav
    return {
      navGroups,
      user: { name: displayName, email: principal.email, avatar: '' },
    }
  }, [
    principal,
    shell,
    featureAccess,
    featureList,
    orgDetailSlug,
    orgDetailQuery.data?.name,
    orgDetailQuery.data?.type,
    orgDetailQuery.data?.ehrSystem,
    orgDetailQuery.data?.ehrPracticeId,
    orgDetailQuery.data?.isPracticeGroup,
    session?.patientIntakeViewEnabled,
  ])

  const onSelectOrg = useCallback(
    (slug: string) => {
      void setActiveOrg.mutateAsync(slug)
    },
    [setActiveOrg],
  )

  const orgSwitcher: OrgSwitcherConfig | undefined = useMemo(() => {
    if (isOperator) {
      return undefined
    }
    const orgs = myOrgs?.orgs ?? []
    if (orgs.length === 0) {
      return undefined
    }
    return {
      activeId: principal?.orgSlug ?? '',
      options: orgs.map((o) => ({
        id: o.orgSlug,
        label: formatOrgNameWithEhrBinding({
          name: o.orgName,
          ehrSystem: o.ehrSystem,
          ehrPracticeId: o.ehrPracticeId,
        }),
        description: membershipRoleDescription(
          o.orgType,
          Boolean(o.isPracticeGroup),
          o.isAdmin,
          o.isProvider,
        ),
      })),
      pending: setActiveOrg.isPending,
      onSelect: onSelectOrg,
    }
  }, [isOperator, myOrgs?.orgs, principal?.orgSlug, setActiveOrg.isPending, onSelectOrg])

  const activeOrgName = useMemo(() => {
    const slug = principal?.orgSlug
    if (slug == null || slug.length === 0) return undefined
    const fromList = myOrgs?.orgs?.find((o) => o.orgSlug === slug)
    const label = formatOrgNameWithEhrBinding(
      fromList != null
        ? {
            name: fromList.orgName,
            ehrSystem: fromList.ehrSystem,
            ehrPracticeId: fromList.ehrPracticeId,
          }
        : null,
    )
    return label === MISSING_ORG_NAME ? undefined : label
  }, [principal?.orgSlug, myOrgs?.orgs])

  const pageTitle = useMemo(() => {
    if (shellConfig == null) return undefined
    return resolveNavTitle(location.pathname, location.hash, shellConfig.navGroups) ?? 'Dashboard'
  }, [shellConfig, location.pathname, location.hash])

  useEffect(() => {
    if (pageTitle == null) return
    document.title = `${pageTitle} · Quiver`
  }, [pageTitle])

  const onSignOut = useCallback(async () => {
    // The wall clears before the sign-in goes away, while the end call can still authenticate.
    await endPresenterSessionNow('logout')
    clearClinicalPracticeOnSessionTeardown(principal?.slug)
    await client.auth.logout()
    await resetAllQueries(qc)
    window.location.assign('/auth/initiate')
  }, [client, qc, principal?.slug])

  if (sessionLoading || principal == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  if (accessLoading || shellConfig == null || pageTitle == null) {
    return (
      <div className="flex min-h-screen flex-col gap-4 p-8">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96 w-full" />
      </div>
    )
  }

  return (
    <ClinicalPracticeProvider>
      <StillPresentingBanner />
      <PatientChangeDialog />
      <ImpersonationBanner
        impersonation={impersonation}
        orgName={activeOrgName}
        phiElevated={principal.phiElevated}
      />
      {isOperator ? (
        <>
          <div className="fixed bottom-3 left-3 z-40">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="border-warning-border bg-warning-tint text-warning-foreground hover:bg-warning-tint/80 hover:text-warning-foreground"
              onClick={() => setActAsOpen(true)}
            >
              Impersonate user…
            </Button>
          </div>
          <ActAsUserDialog
            open={actAsOpen}
            onOpenChange={setActAsOpen}
            initialOrgSlug={orgDetailSlug}
          />
        </>
      ) : null}
      <AppShell
        config={shellConfig}
        title={<BrandWordmark markup={aaLogoWide} />}
        pageTitle={pageTitle}
        theme={theme}
        onThemeToggle={toggleTheme}
        onSignOut={onSignOut}
        extraMenuItems={assistantMenu}
        orgSwitcher={orgSwitcher}
        tone={shell === 'operator' ? 'operator' : 'default'}
      />
    </ClinicalPracticeProvider>
  )
}
