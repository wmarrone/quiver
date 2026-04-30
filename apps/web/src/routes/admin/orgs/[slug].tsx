import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { OrgUsersSection } from '@/components/admin/orgs/OrgUsersSection'
import { RelationshipTypesHelp } from '@/components/admin/orgs/RelationshipTypesHelp'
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
import {
  deriveRelationshipCreationActions,
  type RelationshipCreationPreset,
} from '@/components/admin/orgs/relationshipCreationActions'
import { ORG_TYPE_BY_CODE } from '@quiver/types'
import { ExternalLink } from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router-dom'

export default function AdminOrgDetailRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const qc = useQueryClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const authDomainsQuery = useAuthDomainsList({ orgSlug: orgQuery.data?.slug })
  const [createAuthDomainOpen, setCreateAuthDomainOpen] = useState(false)
  const [addUserOpen, setAddUserOpen] = useState(false)
  const [relCreationPreset, setRelCreationPreset] = useState<RelationshipCreationPreset | null>(
    null,
  )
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
  const orgTypeKey = ORG_TYPE_BY_CODE.get(org.type)?.key
  const showLocationsCard = orgTypeKey === 'aud_practice' || orgTypeKey === 'ent_practice'
  const relationshipActions = deriveRelationshipCreationActions(org.type)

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
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <CardTitle className="leading-none">Relationships</CardTitle>
            <RelationshipTypesHelp variant="icon" />
          </div>
          {relationshipActions.length > 0 ? (
            <div className="flex max-w-full flex-wrap justify-end gap-2">
              {relationshipActions.map((action) => (
                <Button key={action.id} type="button" onClick={() => setRelCreationPreset(action)}>
                  {action.title}
                </Button>
              ))}
            </div>
          ) : null}
        </CardHeader>
        <CardContent>
          <RelationshipsPanel
            embedded
            creationPreset={relCreationPreset}
            onCreationPresetChange={setRelCreationPreset}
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
            <CardTitle>Auth Domains</CardTitle>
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
        <CardHeader className="flex flex-col gap-4 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1.5">
            <CardTitle>Users</CardTitle>
            <CardDescription className="max-w-3xl">
              Members of this organization (requests use{' '}
              <code className="text-xs">X-Org-Context</code> for this slug). Add users here; edit,
              deactivate, and filters are on the full users page.
            </CardDescription>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <Button type="button" onClick={() => setAddUserOpen(true)}>
              Add user
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          <OrgUsersSection
            orgSlug={org.slug}
            addUserOpen={addUserOpen}
            onAddUserOpenChange={setAddUserOpen}
          />
        </CardContent>
      </Card>

      {showLocationsCard ? (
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
      ) : null}
    </div>
  )
}
