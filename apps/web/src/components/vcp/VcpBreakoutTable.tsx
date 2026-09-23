import { formatRelativeChangePct, relativeChange, relativeChangeTone } from '@/lib/format'
import { dbGrowthKind, dbNowFromSim } from '@/lib/archimedes/dbGrowth'
import { opsFromSim } from '@/lib/archimedes/breakoutMetrics'
import { fmt$, fmt$k, pct } from '@/lib/vcp/chartFormat'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { groupEdge, groupSpans } from '@quiver/core-ui/lib/tableGroups'
import { Tree, TreeItem, TreeItemActions } from '@quiver/core-ui/components/ui/tree'
import type { ArchimedesSimResult } from '@quiver/types'
import { Folder, FolderOpen, MapPin, Minus, TrendingDown, TrendingUp } from 'lucide-react'
import type { ReactNode } from 'react'

export type BreakoutColKey =
  | 'cum'
  | 'annual'
  | 'annualDelta'
  | 'rph'
  | 'rphDelta'
  | 'util'
  | 'waste'
  | 'trend'
  | 'decline'
  | 'close'

export type BreakoutCol = {
  key: BreakoutColKey
  label: string
  group: 'Revenue' | 'Capacity' | 'Database' | 'Efficiency'
  title?: string
}

export const BREAKOUT_COLUMNS: BreakoutCol[] = [
  { key: 'cum', label: 'Cum. $', group: 'Revenue' },
  { key: 'annual', label: 'Final annual', group: 'Revenue' },
  { key: 'annualDelta', label: 'Δ%', group: 'Revenue', title: 'Plan vs baseline' },
  { key: 'rph', label: '$/hour', group: 'Revenue' },
  { key: 'rphDelta', label: 'Δ%', group: 'Revenue', title: 'Plan vs baseline' },
  { key: 'util', label: 'Util', group: 'Capacity' },
  { key: 'waste', label: 'Waste', group: 'Capacity', title: 'New opps wasted / mo' },
  { key: 'trend', label: 'Trend', group: 'Database' },
  { key: 'decline', label: 'Decline', group: 'Efficiency' },
  { key: 'close', label: 'Close', group: 'Efficiency' },
]

export type BreakoutDisplayMetrics = {
  cumRev: number
  finalAnnual: number
  baselineFinalAnnual?: number
  revPerHourFinal: number | null
  baselineRevPerHourFinal?: number | null
  utilFinal: number | null
  dbNow: number
  finalDB: number
  wasteNow: number
  closeRate?: number | null
  declineRate?: number | null
}

export function metricsFromSim(
  sim: ArchimedesSimResult,
  opts?: {
    closeRate?: number | null
    declineRate?: number | null
    baseline?: Pick<
      BreakoutDisplayMetrics,
      'finalAnnual' | 'revPerHourFinal'
    >
  },
): BreakoutDisplayMetrics {
  const ops = opsFromSim(sim)
  return {
    cumRev: sim.cumRev,
    finalAnnual: sim.finalAnnual,
    baselineFinalAnnual: opts?.baseline?.finalAnnual,
    revPerHourFinal: ops.revPerHourFinal,
    baselineRevPerHourFinal: opts?.baseline?.revPerHourFinal,
    utilFinal: ops.utilFinal,
    dbNow: dbNowFromSim(sim),
    finalDB: sim.finalDB,
    wasteNow: sim.wastedNow,
    closeRate: opts?.closeRate ?? null,
    declineRate: opts?.declineRate ?? null,
  }
}

function visibleColumns(showDeltaColumns: boolean): BreakoutCol[] {
  if (showDeltaColumns) return BREAKOUT_COLUMNS
  return BREAKOUT_COLUMNS.filter((c) => c.key !== 'annualDelta' && c.key !== 'rphDelta')
}

function deltaToneClass(tone: 'up' | 'down' | 'flat'): string {
  if (tone === 'up') return 'text-forest'
  if (tone === 'down') return 'text-destructive'
  return 'text-muted-foreground'
}

function ChangePctCell({ change }: { change: number | null }) {
  if (change == null) {
    return <span className="text-muted-foreground text-sm">—</span>
  }
  return (
    <span
      className={`text-sm font-semibold tabular-nums tracking-tight ${deltaToneClass(relativeChangeTone(change))}`}
    >
      {formatRelativeChangePct(change)}
    </span>
  )
}

function GrowthCell({ kind }: { kind: ReturnType<typeof dbGrowthKind> }) {
  if (kind === 'growing') {
    return (
      <span className="text-forest inline-flex items-center justify-end gap-1 text-sm font-semibold">
        <TrendingUp className="size-3.5 shrink-0" aria-hidden />
        Growing
      </span>
    )
  }
  if (kind === 'shrinking') {
    return (
      <span className="text-destructive inline-flex items-center justify-end gap-1 text-sm font-semibold">
        <TrendingDown className="size-3.5 shrink-0" aria-hidden />
        Shrinking
      </span>
    )
  }
  return (
    <span className="text-muted-foreground inline-flex items-center justify-end gap-1 text-sm font-medium">
      <Minus className="size-3.5 shrink-0" aria-hidden />
      Flat
    </span>
  )
}

function fmtInputPct(v: number | null | undefined): string {
  if (v == null) return '—'
  return `${Math.round(v)}%`
}

export function BreakoutMetricsCells({
  metrics,
  showDeltaColumns,
  emphasize = false,
}: {
  metrics: BreakoutDisplayMetrics | null
  showDeltaColumns: boolean
  emphasize?: boolean
}) {
  const columns = visibleColumns(showDeltaColumns)
  const valueClass = emphasize
    ? 'text-foreground text-sm font-semibold tabular-nums tracking-tight'
    : 'text-foreground/90 text-sm font-semibold tabular-nums tracking-tight'
  const empty = <span className="text-muted-foreground text-sm">—</span>

  const annualChange =
    metrics != null && metrics.baselineFinalAnnual != null
      ? relativeChange(metrics.baselineFinalAnnual, metrics.finalAnnual)
      : null
  const rphChange =
    metrics != null &&
    metrics.baselineRevPerHourFinal != null &&
    metrics.revPerHourFinal != null
      ? relativeChange(metrics.baselineRevPerHourFinal, metrics.revPerHourFinal)
      : null

  const content = (key: BreakoutColKey): ReactNode => {
    if (metrics == null) return empty
    switch (key) {
      case 'cum':
        return fmt$k(metrics.cumRev)
      case 'annual':
        return fmt$(metrics.finalAnnual)
      case 'annualDelta':
        return <ChangePctCell change={annualChange} />
      case 'rph':
        return metrics.revPerHourFinal != null ? fmt$(metrics.revPerHourFinal) : empty
      case 'rphDelta':
        return <ChangePctCell change={rphChange} />
      case 'util':
        return metrics.utilFinal != null ? pct(metrics.utilFinal) : empty
      case 'waste':
        return Math.round(metrics.wasteNow).toLocaleString()
      case 'trend':
        return <GrowthCell kind={dbGrowthKind(metrics.dbNow, metrics.finalDB)} />
      case 'decline':
        return fmtInputPct(metrics.declineRate)
      case 'close':
        return fmtInputPct(metrics.closeRate)
    }
  }

  return (
    <>
      {columns.map((col, index) => {
        const isDeltaOrTrend =
          col.key === 'annualDelta' || col.key === 'rphDelta' || col.key === 'trend'
        return (
          <TableCell
            key={col.key}
            size="compact"
            align="right"
            edge={groupEdge(columns, index, (c) => c.group)}
            className={metrics != null && !isDeltaOrTrend ? valueClass : undefined}
            title={col.title}
          >
            {content(col.key)}
          </TableCell>
        )
      })}
    </>
  )
}

export function BlankBreakoutCells({ showDeltaColumns }: { showDeltaColumns: boolean }) {
  const columns = visibleColumns(showDeltaColumns)
  return (
    <>
      {columns.map((col, index) => (
        <TableCell
          key={col.key}
          size="compact"
          align="right"
          edge={groupEdge(columns, index, (c) => c.group)}
        />
      ))}
    </>
  )
}

export function BreakoutNameLabel({
  name,
  subtitle,
  afterName,
}: {
  name: string
  subtitle?: string
  afterName?: ReactNode
}) {
  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium" title={name}>
          {name}
        </span>
        {subtitle != null ? (
          <span className="text-muted-foreground truncate text-xs font-normal">{subtitle}</span>
        ) : null}
      </span>
      {afterName != null ? <div className="w-36 shrink-0">{afterName}</div> : null}
    </div>
  )
}

export type BreakoutTreeRow = {
  id: string
  parentId: string | null
  name: string
  subtitle?: string
  kind:
    | 'root'
    | 'network'
    | 'practice'
    | 'operating_unit'
    | 'location'
    | 'unattributed'
    | 'max_utilization'
  metrics: BreakoutDisplayMetrics | null
  showDeltaColumns: boolean
  actions?: ReactNode
}

function kindSubtitle(kind: BreakoutTreeRow['kind']): string | undefined {
  switch (kind) {
    case 'root':
      return 'Total'
    case 'network':
      return 'Network'
    case 'practice':
      return 'Practice'
    case 'operating_unit':
      return 'Operating unit'
    case 'location':
      return 'Location'
    case 'unattributed':
      return 'Unattributed'
    case 'max_utilization':
      return undefined
    default:
      return undefined
  }
}

function rowIcon(kind: BreakoutTreeRow['kind'], open: boolean): ReactNode {
  if (kind === 'location' || kind === 'unattributed') return <MapPin />
  return open ? <FolderOpen /> : <Folder />
}

function buildTreeRows(rows: BreakoutTreeRow[]): {
  roots: BreakoutTreeRow[]
  childrenByParent: Map<string, BreakoutTreeRow[]>
} {
  const childrenByParent = new Map<string, BreakoutTreeRow[]>()
  const roots: BreakoutTreeRow[] = []
  for (const row of rows) {
    if (row.parentId == null) {
      roots.push(row)
      continue
    }
    const list = childrenByParent.get(row.parentId) ?? []
    list.push(row)
    childrenByParent.set(row.parentId, list)
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name))
  }
  roots.sort((a, b) => a.name.localeCompare(b.name))
  return { roots, childrenByParent }
}

function BreakoutTreeBranch({
  row,
  childrenByParent,
  expandedIds,
  selectedId,
  onSelect,
  showDeltaColumns,
}: {
  row: BreakoutTreeRow
  childrenByParent: Map<string, BreakoutTreeRow[]>
  expandedIds: readonly string[]
  selectedId: string | null
  onSelect: (id: string) => void
  showDeltaColumns: boolean
}) {
  const children = childrenByParent.get(row.id) ?? []
  const isLeaf = children.length === 0
  const open = expandedIds.includes(row.id)

  return (
    <TreeItem
      id={row.id}
      isLeaf={isLeaf}
      icon={rowIcon(row.kind, open)}
      label={
        <BreakoutNameLabel
          name={row.name}
          subtitle={row.subtitle ?? kindSubtitle(row.kind)}
        />
      }
      cells={
        <BreakoutMetricsCells
          metrics={row.metrics}
          showDeltaColumns={showDeltaColumns}
          emphasize={row.kind === 'location' || row.kind === 'unattributed'}
        />
      }
    >
      {row.actions != null ? <TreeItemActions>{row.actions}</TreeItemActions> : null}
      {children.map((child) => (
        <BreakoutTreeBranch
          key={child.id}
          row={child}
          childrenByParent={childrenByParent}
          expandedIds={expandedIds}
          selectedId={selectedId}
          onSelect={onSelect}
          showDeltaColumns={showDeltaColumns}
        />
      ))}
    </TreeItem>
  )
}

export function BreakoutTableHeader({
  showDeltaColumns,
  actionsLabel = 'Actions',
  actionsWidthClass = 'w-28',
}: {
  showDeltaColumns: boolean
  actionsLabel?: string
  actionsWidthClass?: string
}) {
  const columns = visibleColumns(showDeltaColumns)
  const spans = groupSpans(columns, (c) => c.group)

  return (
    <>
      <TableRow className="hover:bg-transparent">
        <TableHead rowSpan={2} sticky="left" size="compact" className="min-w-56 align-bottom">
          Group / site
        </TableHead>
        {spans.map((g) => (
          <TableGroupHead key={g.group} colSpan={g.span}>
            {g.group}
          </TableGroupHead>
        ))}
        <TableHead rowSpan={2} sticky="right" size="compact" className={`${actionsWidthClass} align-bottom`}>
          {actionsLabel}
        </TableHead>
      </TableRow>
      <TableRow className="hover:bg-transparent">
        {columns.map((col, index) => (
          <TableHead
            key={col.key}
            size="compact"
            align="right"
            edge={groupEdge(columns, index, (c) => c.group)}
            title={col.title}
          >
            {col.label}
          </TableHead>
        ))}
      </TableRow>
    </>
  )
}

export function VcpBreakoutTable({
  rows,
  expandedIds,
  onExpandedIdsChange,
  selectedId,
  onSelectedIdChange,
  headerExtra,
}: {
  rows: BreakoutTreeRow[]
  expandedIds: string[]
  onExpandedIdsChange: (ids: string[]) => void
  selectedId: string | null
  onSelectedIdChange: (id: string) => void
  headerExtra?: ReactNode
}) {
  const showDeltaColumns = rows.some((r) => r.showDeltaColumns)
  const { roots, childrenByParent } = buildTreeRows(rows)

  return (
    <div className="flex flex-col gap-2">
      {headerExtra != null ? (
        <div className="flex flex-wrap items-center justify-between gap-2">{headerExtra}</div>
      ) : null}
      <Table role="treegrid" aria-label="Planner breakout" className="min-w-max">
        <TableHeader sticky>
          <BreakoutTableHeader showDeltaColumns={showDeltaColumns} />
        </TableHeader>
        <Tree
          variant="table"
          selectedId={selectedId}
          onSelectedIdChange={onSelectedIdChange}
          expandedIds={expandedIds}
          onExpandedIdsChange={onExpandedIdsChange}
        >
          {roots.map((root) => (
            <BreakoutTreeBranch
              key={root.id}
              row={root}
              childrenByParent={childrenByParent}
              expandedIds={expandedIds}
              selectedId={selectedId}
              onSelect={onSelectedIdChange}
              showDeltaColumns={showDeltaColumns}
            />
          ))}
        </Tree>
      </Table>
    </div>
  )
}

export function MaxUtilizationAction({
  active,
  onClick,
}: {
  active: boolean
  onClick: () => void
}) {
  return (
    <Button
      type="button"
      size="icon-sm"
      variant={active ? 'secondary' : 'ghost'}
      aria-pressed={active}
      aria-label={active ? 'Hide max utilization row' : 'Show max utilization'}
      title={active ? 'Hide max utilization' : 'Max utilization'}
      onClick={(e) => {
        e.stopPropagation()
        onClick()
      }}
    >
      Max
    </Button>
  )
}
