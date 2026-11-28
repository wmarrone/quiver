import { useMyOrgsQuery, useSetActiveOrgMutation } from '@/hooks/useMyOrgs'
import { useSessionQuery } from '@/hooks/useSession'
import { AuthShell } from '@quiver/core-ui/layouts'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Building2 } from 'lucide-react'
import { formatMembershipRoleLabel, formatOrgNameWithEhrBinding } from '@quiver/types'
import { useMemo, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'

function safeNextPath(raw: string | null): string {
  if (raw == null || raw.length === 0) {
    return '/'
  }
  if (!raw.startsWith('/') || raw.startsWith('//')) {
    return '/'
  }
  return raw
}

export function SelectOrgPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const next = useMemo(() => safeNextPath(searchParams.get('next')), [searchParams])
  const { data: session, isLoading: sessionLoading } = useSessionQuery()
  const { data: myOrgs, isLoading: orgsLoading } = useMyOrgsQuery()
  const setActive = useSetActiveOrgMutation()
  const [selected, setSelected] = useState<string | null>(null)

  if (!sessionLoading && session != null && session.principal.needsOrgSelection !== true) {
    return <Navigate to={next} replace />
  }

  if (sessionLoading || orgsLoading) {
    return (
      <AuthShell tagline contentClassName="max-w-md">
        <div className="flex flex-col gap-4">
          <Skeleton className="h-10 w-64" />
          <Skeleton className="h-48 w-full" />
        </div>
      </AuthShell>
    )
  }

  const orgs = myOrgs?.orgs ?? []
  if (orgs.length === 0) {
    return <Navigate to="/auth/initiate" replace />
  }

  async function continueWithOrg() {
    if (selected == null) {
      return
    }
    await setActive.mutateAsync(selected)
    navigate(next, { replace: true })
  }

  return (
    <AuthShell tagline contentClassName="max-w-md">
      <Card>
        <CardHeader>
          <CardTitle asChild className="flex items-center gap-2">
            <h1>
              <Building2 className="size-5" aria-hidden />
              Choose organization
            </h1>
          </CardTitle>
          <CardDescription>
            Your account belongs to multiple organizations. Select which one to use for this
            session.
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <ul className="flex flex-col gap-2">
            {orgs.map((o) => (
              <li key={o.orgSlug}>
                <button
                  type="button"
                  className={`w-full rounded-md border px-3 py-2 text-left text-sm transition-colors ${
                    selected === o.orgSlug
                      ? 'border-primary bg-primary/5'
                      : 'border-border hover:bg-muted/50'
                  }`}
                  onClick={() => setSelected(o.orgSlug)}
                >
                  <span className="font-medium">
                    {formatOrgNameWithEhrBinding({
                      name: o.orgName,
                      ehrSystem: o.ehrSystem,
                      ehrPracticeId: o.ehrPracticeId,
                    })}
                  </span>
                  <span className="text-muted-foreground ml-2 text-xs">
                    {formatMembershipRoleLabel(
                      o.orgType,
                      Boolean(o.isPracticeGroup),
                      o.isAdmin,
                      o.isProvider,
                    )}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <Button
            type="button"
            disabled={selected == null || setActive.isPending}
            onClick={() => void continueWithOrg()}
          >
            {setActive.isPending ? 'Continuing…' : 'Continue'}
          </Button>
        </CardContent>
      </Card>
    </AuthShell>
  )
}
