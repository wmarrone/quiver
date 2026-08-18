import {
  Background,
  Controls,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Node,
} from '@xyflow/react'
import '@xyflow/react/dist/style.css'
import './org-network-graph.css'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { cn } from '@quiver/core-ui/lib/utils'
import type { OrgResponse } from '@quiver/types'
import { ORG_TYPE_BY_CODE } from '@quiver/types'
import { buildFlowElements, defaultContextKeys, filterGraphData } from './buildGraphModel.js'
import { layoutOrgNetwork } from './layoutSemantic.js'
import { OrgNetworkDetailDrawer } from './OrgNetworkDetailDrawer.js'
import { OrgNetworkEdge } from './OrgNetworkEdge.js'
import { OrgNetworkNode } from './OrgNetworkNode.js'
import { OrgNetworkTableView } from './OrgNetworkTableView.js'
import { OrgNetworkToolbar } from './OrgNetworkToolbar.js'
import type { OrgNetworkFilters, OrgNetworkGraphProps } from './types.js'

const nodeTypes = { orgNetwork: OrgNetworkNode }
const edgeTypes = { orgNetwork: OrgNetworkEdge }

const SOFT_NODE_CAP = 200
const HARD_NODE_CAP = 1000

function FitViewOnLayout({ layoutKey }: { layoutKey: string }) {
  const { fitView } = useReactFlow()
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      void fitView({ padding: 0.14, duration: 0 })
    })
    return () => cancelAnimationFrame(id)
  }, [layoutKey, fitView])
  return null
}

function OrgNetworkGraphInner({
  orgs,
  relationships,
  focusOrgSlug,
  perspectiveOrgSlug,
  accessByOrgSlug,
  depth: depthProp = 3,
  contexts: contextsProp,
  layout: layoutProp = 'hierarchical',
  hideDeactivated = true,
  hipaaBaOnly = false,
  highlightCycle,
  compact = false,
  showDepthControl = true,
  className,
  onSelectOrg,
  onFiltersChange,
  renderDrawerActions,
}: OrgNetworkGraphProps) {
  const [viewMode, setViewMode] = useState<'graph' | 'table'>('graph')
  const [drawerOrg, setDrawerOrg] = useState<OrgResponse | null>(null)
  const [filters, setFilters] = useState<OrgNetworkFilters>(() => ({
    contexts: contextsProp ?? defaultContextKeys(),
    depth: depthProp,
    hideDeactivated,
    hipaaBaOnly,
    layout: layoutProp,
  }))

  const updateFilters = useCallback(
    (next: OrgNetworkFilters) => {
      setFilters(next)
      onFiltersChange?.(next)
    },
    [onFiltersChange],
  )

  const filtered = useMemo(
    () =>
      filterGraphData(orgs, relationships, {
        contexts: filters.contexts,
        hideDeactivated: filters.hideDeactivated,
        hipaaBaOnly: filters.hipaaBaOnly,
      }),
    [orgs, relationships, filters.contexts, filters.hideDeactivated, filters.hipaaBaOnly],
  )

  const layoutKey = useMemo(() => {
    const orgIds = filtered.orgs
      .map((o) => o.slug)
      .sort()
      .join(',')
    const edgeIds = filtered.relationships
      .map((r) => r.slug)
      .sort()
      .join(',')
    return `${filters.layout}:${focusOrgSlug ?? ''}:${orgIds}:${edgeIds}`
  }, [filtered.orgs, filtered.relationships, filters.layout, focusOrgSlug])

  const positions = useMemo(() => {
    const nodes = filtered.orgs.map((o) => ({
      id: o.slug,
      orgTypeKey: ORG_TYPE_BY_CODE.get(o.type)?.key ?? 'network',
    }))
    const edges = filtered.relationships
      .map((r) => {
        const src = filtered.orgs.find((o) => o.id === r.sourceOrgId)
        const tgt = filtered.orgs.find((o) => o.id === r.targetOrgId)
        if (src == null || tgt == null) {
          return null
        }
        return { id: r.slug, source: src.slug, target: tgt.slug }
      })
      .filter((e): e is { id: string; source: string; target: string } => e != null)

    return layoutOrgNetwork(nodes, edges, filters.layout, { compact })
  }, [filtered.orgs, filtered.relationships, filters.layout, layoutKey, compact])

  const { nodes, edges, orgById } = useMemo(
    () =>
      buildFlowElements(filtered.orgs, filtered.relationships, {
        focusOrgSlug,
        detailOrgSlug: drawerOrg?.slug,
        perspectiveOrgSlug,
        accessByOrgSlug,
        highlightCycle,
        positions,
      }),
    [
      filtered.orgs,
      filtered.relationships,
      focusOrgSlug,
      drawerOrg?.slug,
      perspectiveOrgSlug,
      accessByOrgSlug,
      highlightCycle,
      positions,
    ],
  )

  const handleNodeClick = useCallback((_: React.MouseEvent, node: Node) => {
    const data = node.data as { org: OrgResponse }
    setDrawerOrg(data.org)
  }, [])

  const nodeCount = filtered.orgs.length
  const densityWarning =
    nodeCount > HARD_NODE_CAP
      ? 'Graph exceeds 1000 nodes. Narrow filters or use the per-org view.'
      : nodeCount > SOFT_NODE_CAP
        ? 'Large graph — consider narrowing context filters or using a focused org view.'
        : null

  const emptyTip =
    filtered.relationships.length === 0 && filtered.orgs.length <= 1 ? (
      <p className="text-muted-foreground text-sm">
        No relationships in this view. Use the relationships panel on the org detail page to create
        one.
      </p>
    ) : null

  return (
    <div className={cn('flex flex-col gap-3', className)}>
      {!compact ? (
        <OrgNetworkToolbar
          filters={filters}
          viewMode={viewMode}
          showDepthControl={showDepthControl && focusOrgSlug != null}
          onFiltersChange={updateFilters}
          onViewModeChange={setViewMode}
        />
      ) : null}

      {densityWarning != null ? (
        <p className="text-sm text-amber-600 dark:text-amber-400" role="status">
          {densityWarning}
        </p>
      ) : null}

      {emptyTip}

      {viewMode === 'table' ? (
        <OrgNetworkTableView
          orgs={filtered.orgs}
          relationships={filtered.relationships}
          orgById={orgById}
          onSelectOrg={(o) => {
            setDrawerOrg(o)
            onSelectOrg?.(o)
          }}
        />
      ) : (
        <div
          className={cn(
            'org-network-graph-canvas bg-muted/30 w-full rounded-lg border',
            compact ? 'h-[220px]' : 'h-[min(70vh,640px)]',
          )}
        >
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            fitView
            nodesDraggable={!compact}
            nodesConnectable={false}
            elementsSelectable={false}
            nodesFocusable={false}
            onNodeClick={handleNodeClick}
            proOptions={{ hideAttribution: true }}
          >
            <FitViewOnLayout layoutKey={layoutKey} />
            <Background />
            {!compact ? <Controls /> : null}
          </ReactFlow>
        </div>
      )}

      <OrgNetworkDetailDrawer
        org={drawerOrg}
        open={drawerOrg != null}
        onOpenChange={(open) => {
          if (!open) {
            setDrawerOrg(null)
          }
        }}
        onOpenFullPage={onSelectOrg}
        actions={drawerOrg != null ? renderDrawerActions?.(drawerOrg) : null}
      />
    </div>
  )
}

export function OrgNetworkGraph(props: OrgNetworkGraphProps) {
  return (
    <ReactFlowProvider>
      <OrgNetworkGraphInner {...props} />
    </ReactFlowProvider>
  )
}
