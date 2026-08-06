import { fmt$, fmt$k, pct } from '@/components/archimedes/format'
import {
  accumulateGroupBreakoutRollups,
  finalRevPerHourFromSim,
  formatRelativeChangePct,
  hoursWeightedOps,
  opsFromSim,
  relativeChange,
  relativeChangeTone,
  type GroupBreakoutRollup,
} from '@/components/vcp/vcpBreakoutMetrics'
import {
  accumulateGroupDbTotals,
  dbGrowthKind,
  dbNowFromSim,
  sumUnitDbTotals,
  type DbGrowthKind,
} from '@/components/vcp/vcpDbGrowth'
import {
  accumulateGroupDriverRollups,
  unitDriverInputs,
  weightedRateAcrossUnits,
  type BreakoutDriverMetrics,
} from '@/components/vcp/vcpPlanDriverMetrics'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Spinner } from '@quiver/core-ui/components/ui/spinner'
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
import type {
  CreateVcpPlanGroupRequest,
  CreateVcpPlanUnitRequest,
  PatchVcpPlanUnitRequest,
  VcpPlanDetailResponse,
  VcpPlanGroupResponse,
  VcpPlanGroupSubtotal,
  VcpPlanProjectResponse,
  VcpPlanUnitProjection,
  VcpPlanUnitResponse,
} from '@quiver/types'
import {
  Folder,
  FolderOpen,
  FolderPlus,
  MapPin,
  MapPinPlus,
  Minus,
  Pencil,
  Trash2,
  TrendingDown,
  TrendingUp,
} from 'lucide-react'
import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

export const PLAN_TREE_ROOT_ID = 'root'

type BreakoutColKey =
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

type BreakoutCol = {
  key: BreakoutColKey
  label: string
  group: 'Revenue' | 'Capacity' | 'Database' | 'Efficiency'
  title?: string
}

const BREAKOUT_COLUMNS: BreakoutCol[] = [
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

const BREAKOUT_SPANS = groupSpans(BREAKOUT_COLUMNS, (c) => c.group)

export type GroupNode = VcpPlanGroupResponse & {
  units: VcpPlanUnitResponse[]
  children: GroupNode[]
}

export function buildPlanTree(plan: VcpPlanDetailResponse): {
  rootUnits: VcpPlanUnitResponse[]
  groups: GroupNode[]
} {
  const byParent = new Map<string | null, VcpPlanGroupResponse[]>()
  for (const g of plan.groups) {
    const key = g.parentGroupSlug
    const list = byParent.get(key) ?? []
    list.push(g)
    byParent.set(key, list)
  }
  for (const list of byParent.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
  }

  const unitsByGroup = new Map<string | null, VcpPlanUnitResponse[]>()
  for (const u of plan.units) {
    const key = u.groupSlug
    const list = unitsByGroup.get(key) ?? []
    list.push(u)
    unitsByGroup.set(key, list)
  }
  for (const list of unitsByGroup.values()) {
    list.sort((a, b) => a.sortOrder - b.sortOrder || a.label.localeCompare(b.label))
  }

  const buildNodes = (parentSlug: string | null): GroupNode[] => {
    return (byParent.get(parentSlug) ?? []).map((g) => ({
      ...g,
      units: unitsByGroup.get(g.slug) ?? [],
      children: buildNodes(g.slug),
    }))
  }

  return {
    rootUnits: unitsByGroup.get(null) ?? [],
    groups: buildNodes(null),
  }
}

/** Bound-target subtitle only; unbound sites omit a subtitle for now. */
function unitScopeLabel(u: VcpPlanUnitResponse): string | null {
  if (u.targetOrgName != null && u.locationName != null) {
    return `${u.targetOrgName} · ${u.locationName}`
  }
  if (u.targetOrgName != null) return u.targetOrgName
  return null
}

function collectExpandableIds(groups: GroupNode[]): string[] {
  const ids: string[] = [PLAN_TREE_ROOT_ID]
  const walk = (nodes: GroupNode[]) => {
    for (const n of nodes) {
      if (n.children.length > 0 || n.units.length > 0) {
        ids.push(n.slug)
      }
      walk(n.children)
    }
  }
  walk(groups)
  return ids
}

type AddDialogState =
  | { kind: 'group'; parentGroupSlug: string | null; parentLabel: string }
  | { kind: 'site'; groupSlug: string | null; parentLabel: string }

export type VcpPlanStructureTreeProps = {
  plan: VcpPlanDetailResponse
  projection?: VcpPlanProjectResponse | null
  onCreateGroup: (body: CreateVcpPlanGroupRequest) => Promise<unknown>
  onCreateUnit: (body: CreateVcpPlanUnitRequest) => Promise<unknown>
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  onDeleteGroup: (groupSlug: string) => void
  onDeleteUnit: (unitSlug: string) => void
  createGroupPending?: boolean
  createUnitPending?: boolean
  patchUnitPending?: boolean
  deletePending?: boolean
}

export function VcpPlanStructureTree({
  plan,
  projection = null,
  onCreateGroup,
  onCreateUnit,
  onPatchUnit,
  onDeleteGroup,
  onDeleteUnit,
  createGroupPending = false,
  createUnitPending = false,
  patchUnitPending = false,
  deletePending = false,
}: VcpPlanStructureTreeProps) {
  const tree = useMemo(() => buildPlanTree(plan), [plan])
  const [selectedId, setSelectedId] = useState<string | null>(PLAN_TREE_ROOT_ID)
  const [expandedIds, setExpandedIds] = useState<string[]>(() =>
    collectExpandableIds(buildPlanTree(plan).groups),
  )
  const [addDialog, setAddDialog] = useState<AddDialogState | null>(null)
  const [draftName, setDraftName] = useState('')

  const unitProjBySlug = useMemo(() => {
    const map = new Map<string, VcpPlanUnitProjection>()
    for (const u of projection?.units ?? []) map.set(u.unitSlug, u)
    return map
  }, [projection?.units])

  const groupSubBySlug = useMemo(() => {
    const map = new Map<string, VcpPlanGroupSubtotal>()
    for (const g of projection?.groupSubtotals ?? []) map.set(g.groupSlug, g)
    return map
  }, [projection?.groupSubtotals])

  const planDbTotals = useMemo(
    () => (projection != null ? sumUnitDbTotals(projection.units) : null),
    [projection],
  )

  const planOpsTotals = useMemo(
    () => (projection != null ? hoursWeightedOps(projection.units) : null),
    [projection],
  )

  const planBaselineOps = useMemo(
    () =>
      projection != null
        ? hoursWeightedOps(projection.units.map((u) => ({ sim: u.baselineSim })))
        : null,
    [projection],
  )

  const groupDbBySlug = useMemo(() => {
    if (projection == null) return new Map<string, { dbNow: number; finalDB: number }>()
    return accumulateGroupDbTotals(projection.units, plan.groups)
  }, [projection, plan.groups])

  const groupRollupBySlug = useMemo(() => {
    if (projection == null) return new Map<string, GroupBreakoutRollup>()
    return accumulateGroupBreakoutRollups(projection.units, plan.groups)
  }, [projection, plan.groups])

  const unitModelBySlug = useMemo(() => {
    const map = new Map(plan.units.map((u) => [u.slug, u.model]))
    return map
  }, [plan.units])

  const planDriverMetrics = useMemo((): BreakoutDriverMetrics | null => {
    if (projection == null) return null
    const rows = projection.units.map((u) => {
      const model = unitModelBySlug.get(u.unitSlug)
      const rates = model != null ? unitDriverInputs(model) : { closeRate: 0, declineRate: 0 }
      return { sim: u.sim, closeRate: rates.closeRate, declineRate: rates.declineRate }
    })
    return {
      wasteNow: rows.reduce((s, r) => s + r.sim.wastedNow, 0),
      closeRate: weightedRateAcrossUnits(rows.map((r) => ({ sim: r.sim, rate: r.closeRate }))),
      declineRate: weightedRateAcrossUnits(rows.map((r) => ({ sim: r.sim, rate: r.declineRate }))),
    }
  }, [projection, unitModelBySlug])

  const groupDriverBySlug = useMemo(() => {
    if (projection == null) return new Map<string, BreakoutDriverMetrics>()
    return accumulateGroupDriverRollups(
      projection.units.map((u) => {
        const model = unitModelBySlug.get(u.unitSlug)
        const rates = model != null ? unitDriverInputs(model) : { closeRate: 0, declineRate: 0 }
        return {
          groupSlug: u.groupSlug,
          sim: u.sim,
          closeRate: rates.closeRate,
          declineRate: rates.declineRate,
        }
      }),
      plan.groups,
    )
  }, [projection, unitModelBySlug, plan.groups])

  useEffect(() => {
    setExpandedIds((prev) => {
      const next = new Set(prev)
      next.add(PLAN_TREE_ROOT_ID)
      for (const id of collectExpandableIds(tree.groups)) next.add(id)
      return [...next]
    })
  }, [tree])

  const openAdd = (state: AddDialogState) => {
    setDraftName('')
    setAddDialog(state)
    if (state.kind === 'group' && state.parentGroupSlug != null) {
      setExpandedIds((ids) =>
        ids.includes(state.parentGroupSlug!) ? ids : [...ids, state.parentGroupSlug!],
      )
    }
    if (state.kind === 'site' && state.groupSlug != null) {
      setExpandedIds((ids) => (ids.includes(state.groupSlug!) ? ids : [...ids, state.groupSlug!]))
    }
    setExpandedIds((ids) => (ids.includes(PLAN_TREE_ROOT_ID) ? ids : [...ids, PLAN_TREE_ROOT_ID]))
  }

  const submitAdd = async () => {
    if (addDialog == null) return
    const name = draftName.trim()
    if (name.length === 0) return
    if (addDialog.kind === 'group') {
      await onCreateGroup({
        name,
        parentGroupSlug: addDialog.parentGroupSlug,
      })
    } else {
      await onCreateUnit({
        label: name,
        groupSlug: addDialog.groupSlug,
      })
    }
    setAddDialog(null)
    setDraftName('')
  }

  const rootOpen = expandedIds.includes(PLAN_TREE_ROOT_ID)
  const pending = createGroupPending || createUnitPending

  return (
    <div className="flex flex-col gap-2">
      <Table role="treegrid" aria-label="Plan breakout" className="min-w-max">
        <TableHeader sticky>
          <TableRow className="hover:bg-transparent">
            <TableHead rowSpan={2} sticky="left" size="compact" className="min-w-56 align-bottom">
              Group / site
            </TableHead>
            {BREAKOUT_SPANS.map((g) => (
              <TableGroupHead key={g.group} colSpan={g.span}>
                {g.group}
              </TableGroupHead>
            ))}
            <TableHead rowSpan={2} sticky="right" size="compact" className="w-24 align-bottom">
              Actions
            </TableHead>
          </TableRow>
          <TableRow className="hover:bg-transparent">
            {BREAKOUT_COLUMNS.map((col, index) => (
              <TableHead
                key={col.key}
                size="compact"
                align="right"
                edge={groupEdge(BREAKOUT_COLUMNS, index, (c) => c.group)}
                title={col.title}
              >
                {col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <Tree
          variant="table"
          selectedId={selectedId}
          onSelectedIdChange={setSelectedId}
          expandedIds={expandedIds}
          onExpandedIdsChange={setExpandedIds}
        >
          <TreeItem
            id={PLAN_TREE_ROOT_ID}
            label={<ProjectionNameLabel name={plan.name} subtitle="Plan" />}
            icon={rootOpen ? <FolderOpen /> : <Folder />}
            cells={
              <MetricsCells
                metrics={
                  projection != null &&
                  planDbTotals != null &&
                  planOpsTotals != null &&
                  planBaselineOps != null &&
                  planDriverMetrics != null
                    ? {
                        cumRev: projection.planTotal.cumRev,
                        finalAnnual: projection.planTotal.finalAnnual,
                        baselineFinalAnnual: projection.planBaseline.finalAnnual,
                        revPerHourFinal: planOpsTotals.revPerHourFinal,
                        baselineRevPerHourFinal: planBaselineOps.revPerHourFinal,
                        utilFinal: planOpsTotals.utilFinal,
                        dbNow: planDbTotals.dbNow,
                        finalDB: planDbTotals.finalDB,
                        wasteNow: planDriverMetrics.wasteNow,
                        closeRate: planDriverMetrics.closeRate,
                        declineRate: planDriverMetrics.declineRate,
                      }
                    : null
                }
              />
            }
          >
            <TreeItemActions>
              <FolderAddActions
                onAddGroup={() =>
                  openAdd({ kind: 'group', parentGroupSlug: null, parentLabel: plan.name })
                }
                onAddSite={() => openAdd({ kind: 'site', groupSlug: null, parentLabel: plan.name })}
              />
            </TreeItemActions>
            {tree.rootUnits.map((u) => (
              <UnitTreeItem
                key={u.slug}
                planSlug={plan.slug}
                unit={u}
                projection={unitProjBySlug.get(u.slug) ?? null}
                onPatchUnit={onPatchUnit}
                patchUnitPending={patchUnitPending}
                onDelete={() => onDeleteUnit(u.slug)}
                deleting={deletePending}
              />
            ))}
            {tree.groups.map((g) => (
              <GroupTreeItem
                key={g.slug}
                node={g}
                planSlug={plan.slug}
                expandedIds={expandedIds}
                groupSubBySlug={groupSubBySlug}
                groupDbBySlug={groupDbBySlug}
                groupRollupBySlug={groupRollupBySlug}
                groupDriverBySlug={groupDriverBySlug}
                unitProjBySlug={unitProjBySlug}
                onDeleteGroup={onDeleteGroup}
                onDeleteUnit={onDeleteUnit}
                onPatchUnit={onPatchUnit}
                onAddGroup={(parent) =>
                  openAdd({
                    kind: 'group',
                    parentGroupSlug: parent.slug,
                    parentLabel: parent.name,
                  })
                }
                onAddSite={(parent) =>
                  openAdd({
                    kind: 'site',
                    groupSlug: parent.slug,
                    parentLabel: parent.name,
                  })
                }
                patchUnitPending={patchUnitPending}
                deletePending={deletePending}
              />
            ))}
          </TreeItem>
        </Tree>
      </Table>

      <Dialog
        open={addDialog != null}
        onOpenChange={(open) => {
          if (!open) {
            setAddDialog(null)
            setDraftName('')
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{addDialog?.kind === 'group' ? 'Add group' : 'Add site'}</DialogTitle>
            <DialogDescription>
              {addDialog == null
                ? null
                : addDialog.kind === 'group'
                  ? `Create a group under ${addDialog.parentLabel}.`
                  : `Create a site under ${addDialog.parentLabel}. New sites copy the plan default model when set.`}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="add-node-name">
              {addDialog?.kind === 'group' ? 'Group name' : 'Site label'}
            </Label>
            <Input
              id="add-node-name"
              autoFocus
              value={draftName}
              onChange={(e) => setDraftName(e.target.value)}
              placeholder={addDialog?.kind === 'group' ? 'Practice North' : 'Main / West / East'}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  void submitAdd()
                }
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddDialog(null)
                setDraftName('')
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={draftName.trim().length === 0 || pending}
              onClick={() => void submitAdd()}
            >
              {pending ? <Spinner className="size-4" /> : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

function FolderAddActions({
  onAddGroup,
  onAddSite,
}: {
  onAddGroup: () => void
  onAddSite: () => void
}) {
  return (
    <>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        onClick={onAddGroup}
        aria-label="Add group"
        title="Add group"
      >
        <FolderPlus />
      </Button>
      <Button
        type="button"
        size="icon-sm"
        variant="ghost"
        onClick={onAddSite}
        aria-label="Add site"
        title="Add site"
      >
        <MapPinPlus />
      </Button>
    </>
  )
}

type ProjectionMetrics = {
  cumRev: number
  /** Plan (active scenario) horizon annual. */
  finalAnnual: number
  /** Baseline horizon annual — Δ% is plan vs this. */
  baselineFinalAnnual: number
  revPerHourFinal: number | null
  baselineRevPerHourFinal: number | null
  utilFinal: number | null
  dbNow: number
  finalDB: number
  wasteNow: number
  closeRate: number | null
  declineRate: number | null
}

function fmtInputPct(v: number | null): string {
  if (v == null) return '—'
  return `${Math.round(v)}%`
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

function GrowthCell({ kind }: { kind: DbGrowthKind }) {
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

function MetricsCells({
  metrics,
  emphasize = false,
}: {
  metrics: ProjectionMetrics | null
  emphasize?: boolean
}) {
  const valueClass = emphasize
    ? 'text-foreground text-sm font-semibold tabular-nums tracking-tight'
    : 'text-foreground/90 text-sm font-semibold tabular-nums tracking-tight'
  const empty = <span className="text-muted-foreground text-sm">—</span>

  const annualChange =
    metrics != null ? relativeChange(metrics.baselineFinalAnnual, metrics.finalAnnual) : null
  const rphChange =
    metrics != null && metrics.baselineRevPerHourFinal != null && metrics.revPerHourFinal != null
      ? relativeChange(metrics.baselineRevPerHourFinal, metrics.revPerHourFinal)
      : null

  const content = (key: BreakoutColKey): ReactNode => {
    if (metrics == null) {
      if (key === 'annualDelta' || key === 'rphDelta' || key === 'trend') {
        return empty
      }
      return empty
    }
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
      {BREAKOUT_COLUMNS.map((col, index) => {
        const isDeltaOrTrend =
          col.key === 'annualDelta' || col.key === 'rphDelta' || col.key === 'trend'
        return (
          <TableCell
            key={col.key}
            size="compact"
            align="right"
            edge={groupEdge(BREAKOUT_COLUMNS, index, (c) => c.group)}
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

function ProjectionNameLabel({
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

const BASE_SCENARIO_VALUE = 'base'

function UnitScenarioSelect({
  unit,
  disabled,
  onChange,
}: {
  unit: VcpPlanUnitResponse
  disabled?: boolean
  onChange: (activeScenarioId: string | null) => void
}) {
  const scenarios = unit.model.scenarios ?? []
  if (scenarios.length === 0) {
    return (
      <span
        className="text-muted-foreground truncate text-xs"
        aria-label={`Scenario for ${unit.label}: Baseline`}
      >
        Baseline
      </span>
    )
  }

  const activeId = unit.model.activeScenarioId
  const value =
    activeId != null && scenarios.some((s) => s.id === activeId) ? activeId : BASE_SCENARIO_VALUE

  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(next) => {
        if (next == null) return
        onChange(next === BASE_SCENARIO_VALUE ? null : next)
      }}
    >
      <SelectTrigger
        size="sm"
        className="h-7 w-full"
        aria-label={`Scenario for ${unit.label}`}
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent onClick={(e) => e.stopPropagation()}>
        <SelectItem value={BASE_SCENARIO_VALUE}>Baseline</SelectItem>
        {scenarios.map((s) => (
          <SelectItem key={s.id} value={s.id}>
            {s.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function GroupTreeItem({
  node,
  planSlug,
  expandedIds,
  groupSubBySlug,
  groupDbBySlug,
  groupRollupBySlug,
  groupDriverBySlug,
  unitProjBySlug,
  onDeleteGroup,
  onDeleteUnit,
  onPatchUnit,
  onAddGroup,
  onAddSite,
  patchUnitPending,
  deletePending,
}: {
  node: GroupNode
  planSlug: string
  expandedIds: readonly string[]
  groupSubBySlug: Map<string, VcpPlanGroupSubtotal>
  groupDbBySlug: Map<string, { dbNow: number; finalDB: number }>
  groupRollupBySlug: Map<string, GroupBreakoutRollup>
  groupDriverBySlug: Map<string, BreakoutDriverMetrics>
  unitProjBySlug: Map<string, VcpPlanUnitProjection>
  onDeleteGroup: (groupSlug: string) => void
  onDeleteUnit: (unitSlug: string) => void
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  onAddGroup: (parent: GroupNode) => void
  onAddSite: (parent: GroupNode) => void
  patchUnitPending: boolean
  deletePending: boolean
}) {
  const open = expandedIds.includes(node.slug)
  const sub = groupSubBySlug.get(node.slug) ?? null
  const db = groupDbBySlug.get(node.slug) ?? null
  const rollup = groupRollupBySlug.get(node.slug) ?? null
  const drivers = groupDriverBySlug.get(node.slug) ?? null
  return (
    <TreeItem
      id={node.slug}
      label={<ProjectionNameLabel name={node.name} subtitle="Group" />}
      icon={open ? <FolderOpen /> : <Folder />}
      cells={
        <MetricsCells
          metrics={
            sub != null && db != null && rollup != null && drivers != null
              ? {
                  cumRev: sub.cumRev,
                  finalAnnual: sub.finalAnnual,
                  baselineFinalAnnual: rollup.baselineFinalAnnual,
                  revPerHourFinal: rollup.ops.revPerHourFinal,
                  baselineRevPerHourFinal: rollup.baselineRevPerHourFinal,
                  utilFinal: rollup.ops.utilFinal,
                  dbNow: db.dbNow,
                  finalDB: db.finalDB,
                  wasteNow: drivers.wasteNow,
                  closeRate: drivers.closeRate,
                  declineRate: drivers.declineRate,
                }
              : null
          }
        />
      }
    >
      <TreeItemActions>
        <FolderAddActions onAddGroup={() => onAddGroup(node)} onAddSite={() => onAddSite(node)} />
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-destructive"
          disabled={deletePending}
          onClick={() => onDeleteGroup(node.slug)}
          aria-label={`Remove group ${node.name}`}
          title="Remove group"
        >
          <Trash2 />
        </Button>
      </TreeItemActions>
      {node.units.map((u) => (
        <UnitTreeItem
          key={u.slug}
          planSlug={planSlug}
          unit={u}
          projection={unitProjBySlug.get(u.slug) ?? null}
          onPatchUnit={onPatchUnit}
          patchUnitPending={patchUnitPending}
          onDelete={() => onDeleteUnit(u.slug)}
          deleting={deletePending}
        />
      ))}
      {node.children.map((child) => (
        <GroupTreeItem
          key={child.slug}
          node={child}
          planSlug={planSlug}
          expandedIds={expandedIds}
          groupSubBySlug={groupSubBySlug}
          groupDbBySlug={groupDbBySlug}
          groupRollupBySlug={groupRollupBySlug}
          groupDriverBySlug={groupDriverBySlug}
          unitProjBySlug={unitProjBySlug}
          onDeleteGroup={onDeleteGroup}
          onDeleteUnit={onDeleteUnit}
          onPatchUnit={onPatchUnit}
          onAddGroup={onAddGroup}
          onAddSite={onAddSite}
          patchUnitPending={patchUnitPending}
          deletePending={deletePending}
        />
      ))}
    </TreeItem>
  )
}

function UnitTreeItem({
  planSlug,
  unit,
  projection,
  onPatchUnit,
  patchUnitPending,
  onDelete,
  deleting,
}: {
  planSlug: string
  unit: VcpPlanUnitResponse
  projection: VcpPlanUnitProjection | null
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  patchUnitPending: boolean
  onDelete: () => void
  deleting: boolean
}) {
  return (
    <TreeItem
      id={`unit:${unit.slug}`}
      isLeaf
      icon={<MapPin />}
      label={
        <ProjectionNameLabel
          name={unit.label}
          subtitle={unitScopeLabel(unit) ?? undefined}
          afterName={
            <UnitScenarioSelect
              unit={unit}
              disabled={patchUnitPending}
              onChange={(activeScenarioId) => {
                void onPatchUnit(unit.slug, {
                  model: {
                    ...unit.model,
                    activeScenarioId,
                  },
                })
              }}
            />
          }
        />
      }
      cells={
        <MetricsCells
          emphasize
          metrics={
            projection != null
              ? (() => {
                  const rates = unitDriverInputs(unit.model)
                  return {
                    cumRev: projection.sim.cumRev,
                    finalAnnual: projection.sim.finalAnnual,
                    baselineFinalAnnual: projection.baselineSim.finalAnnual,
                    revPerHourFinal: opsFromSim(projection.sim).revPerHourFinal,
                    baselineRevPerHourFinal: finalRevPerHourFromSim(projection.baselineSim),
                    utilFinal: projection.sim.finalUtil,
                    dbNow: dbNowFromSim(projection.sim),
                    finalDB: projection.sim.finalDB,
                    wasteNow: projection.sim.wastedNow,
                    closeRate: rates.closeRate,
                    declineRate: rates.declineRate,
                  }
                })()
              : null
          }
        />
      }
    >
      <TreeItemActions>
        <Button type="button" size="icon-sm" variant="ghost" asChild>
          <Link
            to={`/vcp?planSlug=${encodeURIComponent(planSlug)}&unitSlug=${encodeURIComponent(unit.slug)}`}
            aria-label={`Edit ${unit.label} in Calculator`}
            title="Edit in Calculator"
          >
            <Pencil />
          </Link>
        </Button>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="text-destructive"
          disabled={deleting}
          onClick={onDelete}
          aria-label={`Remove site ${unit.label}`}
          title="Remove site"
        >
          <Trash2 />
        </Button>
      </TreeItemActions>
    </TreeItem>
  )
}
