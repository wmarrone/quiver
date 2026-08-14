import { OrgChildCreateButtons } from '@/components/admin/orgs/OrgChildCreateButtons'
import { OrgCreateFromParentDialog } from '@/components/admin/orgs/OrgCreateFromParentDialog'
import {
  orgNetworkUrlStateToQuery,
  useOrgNetworkUrlState,
  useWholeOrgNetwork,
} from '@/hooks/useOrgNetwork'
import { OrgNetworkGraph } from '@quiver/core-ui/components/org-network-graph'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useNavigate } from 'react-router-dom'
import { useState } from 'react'
import type { OrgCreationScenarioId, OrgResponse } from '@quiver/types'

export default function AdminOrgNetworkRoute() {
  const navigate = useNavigate()
  const [urlState, setUrlState] = useOrgNetworkUrlState()
  const apiQuery = orgNetworkUrlStateToQuery(urlState)
  const networkQuery = useWholeOrgNetwork(apiQuery)
  const [createFrom, setCreateFrom] = useState<{
    parent: OrgResponse
    scenarioId: Extract<OrgCreationScenarioId, 'owned_clinic' | 'practice_group'>
  } | null>(null)

  const handleOpenOrg = (org: OrgResponse) => {
    navigate(`/admin/orgs/${encodeURIComponent(org.slug)}`)
  }

  if (networkQuery.isLoading) {
    return (
      <div className="w-full space-y-4">
        <Skeleton className="h-10 w-72" />
        <Skeleton className="h-[480px] w-full" />
      </div>
    )
  }

  if (networkQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load organization network.
      </p>
    )
  }

  const data = networkQuery.data!

  return (
    <div className="w-full space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Organization network</h1>
          <p className="text-muted-foreground text-sm">
            All organizations and relationships in the platform.
          </p>
        </div>
        <div className="min-w-[200px] space-y-1">
          <Label className="text-xs">View as org (perspective)</Label>
          <Select
            value={urlState.perspective ?? '__none__'}
            onValueChange={(v) => setUrlState({ perspective: v === '__none__' ? undefined : v })}
          >
            <SelectTrigger className="w-full">
              <SelectValue placeholder="Operator default" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__none__">Operator default</SelectItem>
              {data.orgs.map((o) => (
                <SelectItem key={o.id} value={o.slug}>
                  {o.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>

      <OrgNetworkGraph
        orgs={data.orgs}
        relationships={data.relationships}
        focusOrgSlug={urlState.focus}
        perspectiveOrgSlug={urlState.perspective}
        accessByOrgSlug={data.accessByOrgSlug}
        depth={urlState.depth}
        contexts={urlState.contexts}
        layout={urlState.layout}
        hideDeactivated={urlState.hideDeactivated}
        hipaaBaOnly={urlState.hipaaBaOnly}
        showDepthControl={false}
        onSelectOrg={handleOpenOrg}
        renderDrawerActions={(node) => (
          <OrgChildCreateButtons
            org={node}
            onCreate={(id) => setCreateFrom({ parent: node, scenarioId: id })}
          />
        )}
        onFiltersChange={(f) =>
          setUrlState({
            contexts: f.contexts,
            depth: f.depth,
            hideDeactivated: f.hideDeactivated,
            hipaaBaOnly: f.hipaaBaOnly,
            layout: f.layout,
          })
        }
      />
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
    </div>
  )
}
