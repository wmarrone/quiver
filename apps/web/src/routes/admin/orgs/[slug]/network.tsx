import { OrgChildCreateButtons } from '@/components/admin/orgs/OrgChildCreateButtons'
import { OrgCreateFromParentDialog } from '@/components/admin/orgs/OrgCreateFromParentDialog'
import { OrgOwnershipEmptyState } from '@/components/admin/orgs/OrgOwnershipEmptyState'
import { setParentAction } from '@/components/admin/orgs/childCreation'
import { AddRelationshipDialog } from '@/components/admin/orgs/AddRelationshipDialog'
import type { RelationshipCreationPreset } from '@/components/admin/orgs/relationshipCreationActions'
import { useOrg } from '@/hooks/useOrg'
import { useOrgSubnetwork } from '@/hooks/useOrgNetwork'
import { useOrgRelationships } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import { OrgNetworkGraph } from '@quiver/core-ui/components/org-network-graph'
import { formatOrgNameWithEhrBinding, type OrgCreationScenarioId, type OrgResponse } from '@quiver/types'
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
import { RELATIONSHIP_CONTEXT_BY_CODE } from '@quiver/types'
import { Maximize2 } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { OrgDetailSectionHeader } from './OrgDetailSectionHeader'
import { useOrgDetailSlug } from './orgDetailUtils'

type GraphScenario = 'all' | 'ownership' | 'partners' | 'investors'

const GRAPH_SCENARIO_CONTEXTS: Record<GraphScenario, string[] | undefined> = {
  all: undefined,
  ownership: ['portfolio', 'holding'],
  partners: ['support_service'],
  investors: ['stakeholder'],
}

export default function AdminOrgNetworkPanelRoute() {
  const navigate = useNavigate()
  const slug = useOrgDetailSlug()
  const client = useApiClient()
  const orgQuery = useOrg(slug)
  const relQuery = useOrgRelationships(orgQuery.data?.slug)
  const subnetworkQuery = useOrgSubnetwork(orgQuery.data?.slug, { depth: 3 })
  const dirQuery = useQuery({
    queryKey: ['orgs', 'directory'],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })
  const [networkGraphOpen, setNetworkGraphOpen] = useState(false)
  const [graphScenario, setGraphScenario] = useState<GraphScenario>('all')
  const [createFrom, setCreateFrom] = useState<{
    parent: OrgResponse
    scenarioId: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>
  } | null>(null)
  const [parentPreset, setParentPreset] = useState<RelationshipCreationPreset | null>(null)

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

  return (
    <>
      <OrgDetailSectionHeader orgSlug={org.slug} orgName={formatOrgNameWithEhrBinding(org)} section="Network" />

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
            <OrgChildCreateButtons
              org={org}
              onCreate={(id) => setCreateFrom({ parent: org, scenarioId: id })}
            />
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
        <CardContent className="space-y-4">
          <OrgOwnershipEmptyState
            org={org}
            relationships={relQuery.data?.relationships ?? []}
            onCreateChild={(id) => setCreateFrom({ parent: org, scenarioId: id })}
            onSetParent={() => {
              const action = setParentAction(org)
              if (action != null) {
                setParentPreset(action)
              }
            }}
          />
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
              renderDrawerActions={(node) => (
                <OrgChildCreateButtons
                  org={node}
                  onCreate={(id) => setCreateFrom({ parent: node, scenarioId: id })}
                />
              )}
            />
          )}
        </CardContent>
      </Card>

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
                renderDrawerActions={(node) => (
                  <OrgChildCreateButtons
                    org={node}
                    onCreate={(id) => setCreateFrom({ parent: node, scenarioId: id })}
                  />
                )}
              />
            )}
          </div>
        </DialogContent>
      </Dialog>
      {createFrom != null ? (
        <OrgCreateFromParentDialog
          parent={createFrom.parent}
          open
          initialScenarioId={createFrom.scenarioId}
          onOpenChange={(open) => {
            if (!open) {
              setCreateFrom(null)
            }
          }}
          onCreated={(child) => {
            setCreateFrom(null)
            navigate(`/admin/orgs/${encodeURIComponent(child.slug)}`)
          }}
        />
      ) : null}
      <AddRelationshipDialog
        preset={parentPreset}
        onOpenChange={(open) => {
          if (!open) {
            setParentPreset(null)
          }
        }}
        currentOrg={org}
        orgDirectory={dirQuery.data ?? []}
      />
    </>
  )
}
