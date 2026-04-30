import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { useAuthDomainsList } from '@/hooks/useAuthDomain'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

const RELATIONSHIPS_SECTION_DESCRIPTION =
  'Owner (equity), franchise (brand + oversight, not ownership), support service (delegated back-office), buying group, stakeholder (investor / portfolio visibility — PHI is hidden when this edge is on your access path to a child org).'

export default function AdminOrgDetailRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const qc = useQueryClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const authDomainsQuery = useAuthDomainsList({ orgSlug: orgQuery.data?.slug })
  const [createAuthDomainOpen, setCreateAuthDomainOpen] = useState(false)
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })

  if (orgQuery.isLoading || slug == null) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (orgQuery.isError || orgQuery.data == null) {
    return (
      <div className="w-full space-y-4 py-8">
        <p className="text-destructive text-sm" role="alert">
          Organization not found or you do not have access.
        </p>
        <Button type="button" variant="outline" asChild>
          <Link to="/admin/orgs">Back to organizations</Link>
        </Button>
      </div>
    )
  }

  const org = orgQuery.data
  const orgDirectory = dirQuery.data ?? []
  const showBa = relQuery.data?.hasHipaaBa === true
  const authDomainRows = authDomainsQuery.data ?? []

  return (
    <div className="flex w-full flex-col gap-8 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2" asChild>
            <Link to="/admin/orgs">← Organizations</Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
          <p className="text-muted-foreground font-mono text-sm">{org.slug}</p>
        </div>
      </div>

      <OrgOverviewPanel org={org} showHipaaBaBadge={showBa} />

      <Card id="org-relationships" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Relationships</CardTitle>
          <CardDescription className="max-w-3xl">
            {RELATIONSHIPS_SECTION_DESCRIPTION}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RelationshipsPanel
            embedded
            org={org}
            bundle={relQuery.data}
            orgDirectory={orgDirectory}
            isLoading={relQuery.isLoading}
          />
        </CardContent>
      </Card>

      <Card id="org-auth-domains" className="scroll-mt-4">
        <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Auth domains</CardTitle>
            <CardDescription className="max-w-3xl">
              Email-domain to identity-provider mappings for this organization. Verify DNS, edit
              provider settings, or reconcile against Cognito from here — same tools as the
              dedicated auth domain page.
            </CardDescription>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" onClick={() => setCreateAuthDomainOpen(true)}>
              Add auth domain
            </Button>
            <Button type="button" variant="outline" size="sm" asChild>
              <Link to={`/admin/auth-domains?org=${encodeURIComponent(org.slug)}`}>
                All auth domains
                <ExternalLink className="ml-2 size-4" />
              </Link>
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-10">
          {authDomainsQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : authDomainsQuery.isError ? (
            <p className="text-destructive text-sm" role="alert">
              Could not load auth domains.
            </p>
          ) : authDomainRows.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No auth domains for this organization yet. Add one to connect an email domain to an
              identity provider.
            </p>
          ) : (
            <div className="flex flex-col gap-12">
              {authDomainRows.map((row) => (
                <AuthDomainDetailPanel
                  key={row.slug}
                  variant="embedded"
                  authDomain={row}
                  organization={row.org ?? org}
                  onDeleted={() => {
                    void qc.invalidateQueries({ queryKey: ['auth-domains'] })
                  }}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      <Dialog open={createAuthDomainOpen} onOpenChange={setCreateAuthDomainOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle>New auth domain</DialogTitle>
          </DialogHeader>
          <AuthDomainCreateWizard
            initialOrgSlug={org.slug}
            onCancel={() => setCreateAuthDomainOpen(false)}
            onComplete={() => {
              setCreateAuthDomainOpen(false)
              void qc.invalidateQueries({ queryKey: ['auth-domains'] })
            }}
          />
        </DialogContent>
      </Dialog>

      <Card id="org-users" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Users</CardTitle>
          <CardDescription>
            Manage users with <code className="text-xs">X-Org-Context</code> set to this
            organization.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" asChild>
            <Link to={`/admin/orgs/${encodeURIComponent(org.slug)}/users`}>
              Open users for this org
              <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>

      <Card id="org-locations" className="scroll-mt-4">
        <CardHeader>
          <CardTitle>Locations</CardTitle>
          <CardDescription>
            Physical and virtual locations for assignments and access control.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button type="button" variant="outline" asChild>
            <Link to={`/admin/orgs/${encodeURIComponent(org.slug)}/locations`}>
              Open locations for this org
              <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  )
}
