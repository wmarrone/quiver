import { AuthDomainCreateWizard } from '@/components/admin/authDomains/AuthDomainCreateWizard'
import { AuthDomainDetailPanel } from '@/components/admin/authDomains/AuthDomainDetailPanel'
import { OrgOverviewPanel } from '@/components/admin/orgs/OrgOverviewPanel'
import { EhrConnectionPanel } from '@/components/admin/orgs/EhrConnectionPanel'
import { DataFileImportPanel } from '@/components/admin/orgs/DataFileImportPanel'
import { RptPatientCohortRefreshCard } from '@/components/reporting/RptPatientCohortRefreshCard'
import { RelationshipTypesHelp } from '@/components/admin/orgs/RelationshipTypesHelp'
import { RelationshipsPanel } from '@/components/admin/orgs/RelationshipsPanel'
import { useAuthDomainsList } from '@/hooks/useAuthDomain'
import { useOrg } from '@/hooks/useOrg'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@quiver/core-ui/components/ui/breadcrumb'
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
import {
  deriveRelationshipCreationActions,
  type RelationshipCreationPreset,
} from '@/components/admin/orgs/relationshipCreationActions'
import { ORG_TYPE_BY_CODE, RELATIONSHIP_CONTEXT_BY_CODE } from '@quiver/types'
import { ExternalLink, Maximize2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useOrgSubnetwork } from '@/hooks/useOrgNetwork'
import { OrgNetworkGraph } from '@quiver/core-ui/components/org-network-graph'
import { Link, useNavigate, useParams } from 'react-router-dom'

type GraphScenario = 'all' | 'ownership' | 'partners' | 'investors'

const GRAPH_SCENARIO_CONTEXTS: Record<GraphScenario, string[] | undefined> = {
  all: undefined,
  ownership: ['portfolio', 'holding'],
  partners: ['support_service', 'franchise', 'buying_group'],
  investors: ['stakeholder'],
}

export default function AdminOrgDetailRoute() {
  const navigate = useNavigate()
  const { slug: slugParam } = useParams()
  const slug = slugParam != null ? decodeURIComponent(slugParam) : undefined
  const client = useApiClient()
  const qc = useQueryClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const authDomainsQuery = useAuthDomainsList({ orgSlug: orgQuery.data?.slug })
  const [createAuthDomainOpen, setCreateAuthDomainOpen] = useState(false)
  const [networkGraphOpen, setNetworkGraphOpen] = useState(false)
  const [relCreationPreset, setRelCreationPreset] = useState<RelationshipCreationPreset | null>(
    null,
  )
  const [graphScenario, setGraphScenario] = useState<GraphScenario>('all')
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })
  const subnetworkQuery = useOrgSubnetwork(orgQuery.data?.slug, { depth: 3 })

  const relationshipCounts = useMemo(() => {
    const rows = relQuery.data?.relationships ?? []
    const counts = new Map<string, number>()
    for (const r of rows) {
      if (r.deactivatedAt != null) {
        continue
      }
      const key = RELATIONSHIP_CONTEXT_BY_CODE.get(r.context)?.name ?? `Context ${r.context}`
      counts.set(key, (counts.get(key) ?? 0) + 1)
    }
    return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]))
  }, [relQuery.data?.relationships])

  const graphContexts = GRAPH_SCENARIO_CONTEXTS[graphScenario]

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
    <div className="flex w-full min-w-0 flex-col gap-8 pb-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-2">
          <Breadcrumb className="w-full min-w-0">
            <BreadcrumbList>
              <BreadcrumbItem>
                <BreadcrumbLink asChild>
                  <Link to="/admin/orgs">Organizations</Link>
                </BreadcrumbLink>
              </BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{org.name}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
          <h1 className="text-2xl font-semibold tracking-tight">{org.name}</h1>
          <p className="text-muted-foreground font-mono text-sm">{org.slug}</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" asChild>
            <Link to={`/admin/orgs/${encodeURIComponent(org.slug)}/users`}>
              Open users page
              <ExternalLink className="ml-2 size-4" />
            </Link>
          </Button>
          {showLocationsCard ? (
            <>
              <Button type="button" variant="outline" asChild>
                <Link to={`/admin/orgs/${encodeURIComponent(org.slug)}/locations`}>
                  Open locations
                  <ExternalLink className="ml-2 size-4" />
                </Link>
              </Button>
              <Button type="button" variant="outline" asChild>
                <Link to={`/admin/orgs/${encodeURIComponent(org.slug)}/clinical-review`}>
                  Open clinical data review
                  <ExternalLink className="ml-2 size-4" />
                </Link>
              </Button>
            </>
          ) : null}
        </div>
      </div>

      <OrgOverviewPanel org={org} showHipaaBaBadge={showBa} orgDirectory={orgDirectory} />

      <Card id="org-network-graph" className="scroll-mt-4">
        <CardHeader className="flex flex-col gap-3 space-y-0 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-1">
            <CardTitle>How this org connects</CardTitle>
            <CardDescription>
              {relationshipCounts.length === 0
                ? 'No active relationships yet.'
                : relationshipCounts.map(([name, n]) => `${name}: ${n}`).join(' · ')}
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {(
              [
                ['all', 'All'],
                ['ownership', 'Ownership'],
                ['partners', 'Partners'],
                ['investors', 'Investors'],
              ] as const
            ).map(([id, label]) => (
              <Button
                key={id}
                type="button"
                size="sm"
                variant={graphScenario === id ? 'default' : 'outline'}
                onClick={() => setGraphScenario(id)}
              >
                {label}
              </Button>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setNetworkGraphOpen(true)}
              disabled={subnetworkQuery.isLoading || subnetworkQuery.isError}
            >
              Open full view
              <Maximize2 className="ml-2 size-3.5" />
            </Button>
          </div>
        </CardHeader>
        <CardContent>
          {subnetworkQuery.isLoading ? (
            <Skeleton className="h-[220px] w-full" />
          ) : subnetworkQuery.isError || subnetworkQuery.data == null ? (
            <p className="text-muted-foreground text-sm">Could not load network graph.</p>
          ) : (
            <OrgNetworkGraph
              compact
              showDepthControl={false}
              orgs={subnetworkQuery.data.orgs}
              relationships={subnetworkQuery.data.relationships}
              focusOrgSlug={org.slug}
              accessByOrgSlug={subnetworkQuery.data.accessByOrgSlug}
              depth={3}
              contexts={graphContexts}
              onSelectOrg={(o) => {
                void navigate(`/admin/orgs/${encodeURIComponent(o.slug)}`)
              }}
            />
          )}
        </CardContent>
      </Card>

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

      {showLocationsCard ? (
        <>
          <EhrConnectionPanel org={org} />
          <DataFileImportPanel org={org} />
          <RptPatientCohortRefreshCard />
        </>
      ) : null}

      <Dialog open={networkGraphOpen} onOpenChange={setNetworkGraphOpen}>
        <DialogContent className="flex max-h-[min(92vh,900px)] min-h-0 max-w-[min(96vw,1100px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
          <DialogHeader className="shrink-0 space-y-1.5 px-6 pt-6">
            <DialogTitle>Network graph — {org.name}</DialogTitle>
            <DialogDescription>
              Relationships incident to this organization (depth 3).
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-hidden px-6 pb-6">
            {subnetworkQuery.isLoading ? (
              <Skeleton className="h-[min(70vh,640px)] w-full" />
            ) : subnetworkQuery.isError || subnetworkQuery.data == null ? (
              <p className="text-muted-foreground text-sm">Could not load network graph.</p>
            ) : (
              <OrgNetworkGraph
                showDepthControl={false}
                orgs={subnetworkQuery.data.orgs}
                relationships={subnetworkQuery.data.relationships}
                focusOrgSlug={org.slug}
                accessByOrgSlug={subnetworkQuery.data.accessByOrgSlug}
                depth={3}
                contexts={graphContexts}
                onSelectOrg={(o) => {
                  setNetworkGraphOpen(false)
                  void navigate(`/admin/orgs/${encodeURIComponent(o.slug)}`)
                }}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={createAuthDomainOpen} onOpenChange={setCreateAuthDomainOpen}>
        <DialogContent className="max-h-[min(90vh,900px)] max-w-[min(96vw,960px)] overflow-y-auto sm:max-w-4xl">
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
    </div>
  )
}
