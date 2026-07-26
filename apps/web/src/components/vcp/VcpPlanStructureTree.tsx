import { fmt$, fmt$k } from '@/components/archimedes/format'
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

/** Fixed metric columns (right-aligned so tree indent only shifts the name). */
const METRIC_COLS =
  'grid w-[min(100%,28.5rem)] shrink-0 grid-cols-[4.5rem_5.5rem_5.5rem_4.25rem_5.75rem] items-center gap-x-2'

/** Single actions column for icon buttons (add / edit / remove). */
const ACTIONS_WIDTH = 'w-[5.75rem] shrink-0 justify-end gap-0.5'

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
      <ProjectionColumnHeader />
      <Tree
        selectedId={selectedId}
        onSelectedIdChange={setSelectedId}
        expandedIds={expandedIds}
        onExpandedIdsChange={setExpandedIds}
        className="border-border rounded-lg border p-2"
      >
        <TreeItem
          id={PLAN_TREE_ROOT_ID}
          label={
            <ProjectionRow
              name={plan.name}
              subtitle="Plan"
              metrics={
                projection != null
                  ? {
                      cumRev: projection.planTotal.cumRev,
                      annualNow: projection.planTotal.annualNow,
                      finalAnnual: projection.planTotal.finalAnnual,
                      revPerHourNow: null,
                    }
                  : null
              }
            />
          }
          icon={rootOpen ? <FolderOpen /> : <Folder />}
        >
          <TreeItemActions className={ACTIONS_WIDTH}>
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
  annualNow: number
  finalAnnual: number
  /** Null for plan/group rollups (not recomputed in v1). */
  revPerHourNow: number | null
}

type GrowthKind = 'growing' | 'shrinking' | 'flat'

function growthKind(annualNow: number, finalAnnual: number): GrowthKind {
  const delta = finalAnnual - annualNow
  if (Math.abs(delta) < 1) return 'flat'
  return delta > 0 ? 'growing' : 'shrinking'
}

function ProjectionColumnHeader() {
  return (
    <div
      className="text-muted-foreground flex items-center gap-1.5 px-2 text-[11px] font-medium uppercase tracking-wide"
      aria-hidden
    >
      <span className="inline-flex size-4 shrink-0" />
      <span className="inline-flex size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">Group / site</span>
      <div className={METRIC_COLS}>
        <span className="text-right">Cum. $</span>
        <span className="text-right">Annual now</span>
        <span className="text-right">Final annual</span>
        <span className="text-right">$/hour</span>
        <span className="text-right">Trend</span>
      </div>
      <span className={ACTIONS_WIDTH} />
    </div>
  )
}

function ProjectionRow({
  name,
  subtitle,
  metrics,
  emphasize = false,
  afterName,
}: {
  name: string
  subtitle?: string
  metrics: ProjectionMetrics | null
  /** Stronger number styling for leaf (site) rows. */
  emphasize?: boolean
  afterName?: ReactNode
}) {
  const valueClass = emphasize
    ? 'text-foreground text-right text-sm font-semibold tabular-nums tracking-tight'
    : 'text-foreground/90 text-right text-sm font-semibold tabular-nums tracking-tight'
  const empty = <span className="text-muted-foreground text-right text-sm">—</span>

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{name}</span>
        {subtitle != null ? (
          <span className="text-muted-foreground truncate text-xs font-normal">{subtitle}</span>
        ) : null}
      </span>
      {afterName}
      <div className={METRIC_COLS}>
        {metrics == null ? (
          <>
            {empty}
            {empty}
            {empty}
            {empty}
            {empty}
          </>
        ) : (
          <>
            <span className={valueClass}>{fmt$k(metrics.cumRev)}</span>
            <span className={valueClass}>{fmt$(metrics.annualNow)}</span>
            <span className={valueClass}>{fmt$(metrics.finalAnnual)}</span>
            <span className={valueClass}>
              {metrics.revPerHourNow != null ? fmt$(metrics.revPerHourNow) : '—'}
            </span>
            <GrowthCell kind={growthKind(metrics.annualNow, metrics.finalAnnual)} />
          </>
        )}
      </div>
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
        className="text-muted-foreground w-[9rem] shrink-0 truncate text-xs"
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
        className="h-7 w-[9rem] shrink-0"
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

function GrowthCell({ kind }: { kind: GrowthKind }) {
  if (kind === 'growing') {
    return (
      <span className="inline-flex items-center justify-end gap-1 text-sm font-semibold text-emerald-700 dark:text-emerald-400">
        <TrendingUp className="size-3.5 shrink-0" aria-hidden />
        Growing
      </span>
    )
  }
  if (kind === 'shrinking') {
    return (
      <span className="inline-flex items-center justify-end gap-1 text-sm font-semibold text-rose-700 dark:text-rose-400">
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

function GroupTreeItem({
  node,
  planSlug,
  expandedIds,
  groupSubBySlug,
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
  return (
    <TreeItem
      id={node.slug}
      label={
        <ProjectionRow
          name={node.name}
          subtitle="Group"
          metrics={
            sub != null
              ? {
                  cumRev: sub.cumRev,
                  annualNow: sub.annualNow,
                  finalAnnual: sub.finalAnnual,
                  revPerHourNow: null,
                }
              : null
          }
        />
      }
      icon={open ? <FolderOpen /> : <Folder />}
    >
      <TreeItemActions className={ACTIONS_WIDTH}>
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
        <ProjectionRow
          name={unit.label}
          subtitle={unitScopeLabel(unit) ?? undefined}
          emphasize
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
          metrics={
            projection != null
              ? {
                  cumRev: projection.sim.cumRev,
                  annualNow: projection.sim.annualNow,
                  finalAnnual: projection.sim.finalAnnual,
                  revPerHourNow: projection.sim.revPerHourNow,
                }
              : null
          }
        />
      }
    >
      <TreeItemActions className={ACTIONS_WIDTH}>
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
