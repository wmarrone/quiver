import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { ExternalLink } from 'lucide-react'
import { Link, useParams } from 'react-router-dom'

export default function AdminOrgDetailRoute() {
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })

  if (orgQuery.isLoading || slug == null) {
    return (
      <div className="mx-auto max-w-4xl space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (orgQuery.isError || orgQuery.data == null) {
    return (
      <div className="mx-auto max-w-xl space-y-4 py-8">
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

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <Button type="button" variant="ghost" size="sm" className="-ml-2 mb-2" asChild>
            <Link to="/admin/orgs">← Organizations</Link>
          </Button>
          <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
          <p className="text-muted-foreground font-mono text-sm">{org.slug}</p>
        </div>
      </div>

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Overview</TabsTrigger>
          <TabsTrigger value="relationships">Relationships</TabsTrigger>
          <TabsTrigger value="auth-domains">Auth domains</TabsTrigger>
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="locations">Locations</TabsTrigger>
        </TabsList>
        <TabsContent value="overview" className="mt-4">
          <OrgOverviewPanel org={org} showHipaaBaBadge={showBa} />
        </TabsContent>
        <TabsContent value="relationships" className="mt-4">
          <RelationshipsPanel
            org={org}
            bundle={relQuery.data}
            orgDirectory={orgDirectory}
            isLoading={relQuery.isLoading}
          />
        </TabsContent>
        <TabsContent value="auth-domains" className="mt-4">
          <Card>
            <CardHeader>
              <CardTitle>Auth domains</CardTitle>
              <CardDescription>
                Domain verification and IdP mapping are managed in the Auth Domain admin screen
                (Plan 11).
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Button type="button" variant="outline" asChild>
                <Link to={`/admin/auth-domains?org=${encodeURIComponent(org.slug)}`}>
                  Open auth domains for this org
                  <ExternalLink className="ml-2 size-4" />
                </Link>
              </Button>
            </CardContent>
          </Card>
        </TabsContent>
        <TabsContent value="users" className="mt-4">
          <Card>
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
        </TabsContent>
        <TabsContent value="locations" className="mt-4">
          <Card>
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
        </TabsContent>
      </Tabs>
    </div>
  )
}
