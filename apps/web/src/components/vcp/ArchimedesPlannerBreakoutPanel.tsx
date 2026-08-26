import {
  MaxUtilizationAction,
  metricsFromSim,
  VcpBreakoutTable,
  type BreakoutDisplayMetrics,
  type BreakoutTreeRow,
} from '@/components/vcp/VcpBreakoutTable'
import { useArchimedesPlannerBreakout } from '@/hooks/useArchimedesPlannerBreakout'
import { useArchimedesPlannerSimulate } from '@/hooks/useArchimedesPlannerSimulate'
import { countBreakoutLocationScope } from '@/lib/vcp/countBreakoutLocationScope'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
import { ToggleGroup, ToggleGroupItem } from '@quiver/core-ui/components/ui/toggle-group'
import type {
  ArchimedesPlannerBreakoutNode,
  ArchimedesPlannerSimulateRequest,
  VcpActualsHorizon,
} from '@quiver/types'
import { useCallback, useEffect, useMemo, useState } from 'react'

const PLAN_HORIZONS = [12, 24, 36, 60] as const

function defaultExpandedIds(nodes: readonly ArchimedesPlannerBreakoutNode[]): string[] {
  const ids = new Set<string>()
  for (const node of nodes) {
    if (
      node.kind === 'root' ||
      node.kind === 'network' ||
      node.kind === 'practice' ||
      node.parentId == null
    ) {
      ids.add(node.id)
    }
  }
  return [...ids]
}

function rootNode(nodes: readonly ArchimedesPlannerBreakoutNode[]): ArchimedesPlannerBreakoutNode | null {
  return nodes.find((n) => n.parentId == null) ?? nodes[0] ?? null
}

export type ArchimedesPlannerBreakoutPanelProps = {
  actualsHorizon: VcpActualsHorizon
  onDrillIn: (node: ArchimedesPlannerBreakoutNode) => void
  onSwitchToFlat: () => void
}

export function ArchimedesPlannerBreakoutPanel({
  actualsHorizon,
  onDrillIn,
  onSwitchToFlat,
}: ArchimedesPlannerBreakoutPanelProps) {
  const breakoutQuery = useArchimedesPlannerBreakout(actualsHorizon, true)
  const [projectionMonths, setProjectionMonths] = useState<12 | 24 | 36 | 60>(36)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [expandedIds, setExpandedIds] = useState<string[]>([])
  const [maxUtilNodeIds, setMaxUtilNodeIds] = useState<Set<string>>(() => new Set())

  const nodes = breakoutQuery.data?.nodes ?? []
  const root = useMemo(() => rootNode(nodes), [nodes])

  useEffect(() => {
    if (nodes.length === 0) return
    setExpandedIds((prev) => {
      const next = new Set(prev)
      for (const id of defaultExpandedIds(nodes)) next.add(id)
      return [...next]
    })
    if (selectedId == null && root != null) {
      setSelectedId(root.id)
    }
  }, [nodes, root, selectedId])

  const simulateRequest = useMemo((): ArchimedesPlannerSimulateRequest | null => {
    if (root == null) return null
    const nonRoot = nodes.filter((n) => n.id !== root.id)
    const maxRows = [...maxUtilNodeIds]
      .map((nodeId) => {
        const node = nodes.find((n) => n.id === nodeId)
        if (node == null) return null
        return {
          id: `${nodeId}:max`,
          inputs: {
            ...node.hydratedBase,
            usedHours: Math.max(0, node.hydratedBase.availableHours),
          },
          throughputSource: 'hours' as const,
        }
      })
      .filter((e): e is NonNullable<typeof e> => e != null)

    return {
      base: root.hydratedBase,
      entries: [
        ...nonRoot.map((node) => ({
          id: node.id,
          inputs: node.hydratedBase,
          throughputSource: 'demand' as const,
        })),
        ...maxRows,
      ],
      projectionMonths,
      includeSensitivity: false,
      includeMaxUtilization: false,
      baseThroughputSource: 'demand',
      throughputSource: 'demand',
    }
  }, [nodes, root, projectionMonths, maxUtilNodeIds])

  const simQuery = useArchimedesPlannerSimulate(simulateRequest)

  const toggleMaxUtil = useCallback((nodeId: string) => {
    setMaxUtilNodeIds((prev) => {
      const next = new Set(prev)
      if (next.has(nodeId)) next.delete(nodeId)
      else next.add(nodeId)
      return next
    })
    setExpandedIds((prev) => {
      const next = new Set(prev)
      next.add(nodeId)
      return [...next]
    })
  }, [])

  const metricsForNode = useCallback(
    (node: ArchimedesPlannerBreakoutNode): BreakoutDisplayMetrics | null => {
      if (simQuery.data == null) return null
      const sim =
        node.id === root?.id
          ? simQuery.data.base
          : simQuery.data.entries?.find((e) => e.id === node.id)?.sim
      if (sim == null) return null
      return metricsFromSim(sim, {
        closeRate: node.hydratedBase.closeRate,
        declineRate: node.hydratedBase.declineRate,
      })
    },
    [simQuery.data, root],
  )

  const tableRows = useMemo((): BreakoutTreeRow[] => {
    const maxChildRows: BreakoutTreeRow[] = []
    const baseRows = nodes.map((node) => {
      const hasMax = maxUtilNodeIds.has(node.id)
      return {
        id: node.id,
        parentId: node.parentId,
        name: node.name,
        kind: node.kind,
        metrics: metricsForNode(node),
        showDeltaColumns: false,
        actions: (
          <>
            <MaxUtilizationAction active={hasMax} onClick={() => toggleMaxUtil(node.id)} />
            <Button
              type="button"
              size="icon-sm"
              variant="ghost"
              aria-label={`Drill into ${node.name}`}
              title="Drill in"
              onClick={(e) => {
                e.stopPropagation()
                onDrillIn(node)
              }}
            >
              →
            </Button>
          </>
        ),
      } satisfies BreakoutTreeRow
    })

    for (const nodeId of maxUtilNodeIds) {
      const node = nodes.find((n) => n.id === nodeId)
      if (node == null) continue
      const maxSim = simQuery.data?.entries?.find((e) => e.id === `${nodeId}:max`)?.sim
      if (maxSim == null) continue
      const current = metricsForNode(node)
      maxChildRows.push({
        id: `${nodeId}:max`,
        parentId: nodeId,
        name: 'Max utilization',
        kind: 'max_utilization',
        metrics: metricsFromSim(maxSim, {
          closeRate: node.hydratedBase.closeRate,
          declineRate: node.hydratedBase.declineRate,
          baseline: current
            ? { finalAnnual: current.finalAnnual, revPerHourFinal: current.revPerHourFinal }
            : undefined,
        }),
        showDeltaColumns: true,
        actions: (
          <MaxUtilizationAction active onClick={() => toggleMaxUtil(nodeId)} />
        ),
      })
    }

    return [...baseRows, ...maxChildRows]
  }, [nodes, maxUtilNodeIds, metricsForNode, simQuery.data, toggleMaxUtil, onDrillIn])

  if (breakoutQuery.isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-20">
        <Spinner className="size-5" />
        <span className="text-muted-foreground text-sm">Loading breakout…</span>
      </div>
    )
  }

  if (breakoutQuery.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Could not load breakout</AlertTitle>
        <AlertDescription>
          {breakoutQuery.error instanceof Error
            ? breakoutQuery.error.message
            : 'Failed to load planner breakout.'}
        </AlertDescription>
      </Alert>
    )
  }

  if (nodes.length === 0) {
    return (
      <Alert>
        <AlertTitle>No breakout data</AlertTitle>
        <AlertDescription>
          No locations are in scope for this org. Try switching org context or check access.
        </AlertDescription>
      </Alert>
    )
  }

  const subtitle =
    breakoutQuery.data != null
      ? `${breakoutQuery.data.periodStart} → ${breakoutQuery.data.periodEnd} · ${countBreakoutLocationScope(nodes)} sites`
      : undefined

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold tracking-tight">Plan breakout</h2>
          {subtitle != null ? (
            <p className="text-muted-foreground text-xs">{subtitle}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={String(projectionMonths)}
            onValueChange={(v) => {
              const n = Number.parseInt(v, 10)
              if (n === 12 || n === 24 || n === 36 || n === 60) setProjectionMonths(n)
            }}
            aria-label="Projection horizon"
          >
            {PLAN_HORIZONS.map((m) => (
              <ToggleGroupItem key={m} value={String(m)}>
                {m} mo
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button type="button" size="sm" variant="outline" onClick={onSwitchToFlat}>
            Scenario workspace
          </Button>
          {simQuery.isFetching ? <Spinner className="size-4" /> : null}
        </div>
      </div>

      {simQuery.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Simulation failed</AlertTitle>
          <AlertDescription>
            {simQuery.error instanceof Error ? simQuery.error.message : 'Unexpected error'}
          </AlertDescription>
        </Alert>
      ) : null}

      <VcpBreakoutTable
        rows={tableRows}
        expandedIds={expandedIds}
        onExpandedIdsChange={setExpandedIds}
        selectedId={selectedId}
        onSelectedIdChange={setSelectedId}
      />
    </div>
  )
}
