import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { useAuthDomainsList } from '@/hooks/useAuthDomain'
import { useOrg } from '@/hooks/useOrg'
import { useApiClient } from '@/providers/ApiClientProvider'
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
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatOrgNameWithEhrBinding } from '@quiver/types'
import { useState } from 'react'
import { Link } from 'react-router-dom'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { useOrgDetailSlug } from './orgDetailUtils'

export default function AdminOrgAuthDomainsRoute() {
  const slug = useOrgDetailSlug()
  const client = useApiClient()
  const qc = useQueryClient()
  const orgQuery = useOrg(slug)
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
  const authDomainRows = authDomainsQuery.data ?? []
  const orgDirectory = dirQuery.data ?? []

  return (
    <>
      <OrgDetailSectionHeader orgSlug={org.slug} orgName={formatOrgNameWithEhrBinding(org)} section="Auth domains" />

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
                  orgDirectory={orgDirectory}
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
        <DialogContent className="max-h-[min(90vh,900px)] max-w-[min(96vw,960px)] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>New auth domain</DialogTitle>
            <DialogDescription>
              Map an email domain to an identity provider for this organization.
            </DialogDescription>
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
    </>
  )
}
