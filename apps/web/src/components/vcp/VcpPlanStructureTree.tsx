import {
  accumulateGroupBreakoutRollups,
  finalRevPerHourFromSim,
  hoursWeightedOps,
  opsFromSim,
  type GroupBreakoutRollup,
} from '@/lib/archimedes/breakoutMetrics'
import { ApiError } from '@quiver/api-client'
import { useVcpPlannerBindTargets } from '@/hooks/useVcpPlans'
import { accumulateGroupDbTotals, dbNowFromSim, sumUnitDbTotals } from '@/lib/archimedes/dbGrowth'
import {
  accumulateGroupDriverRollups,
  unitDriverInputs,
  weightedRateAcrossUnits,
  type BreakoutDriverMetrics,
} from '@/lib/vcp/planDriverMetrics'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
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
import { Table, TableHeader } from '@quiver/core-ui/components/ui/table'
import {
  BlankBreakoutCells,
  BreakoutMetricsCells,
  BreakoutNameLabel,
  BreakoutTableHeader,
} from '@/components/vcp/VcpBreakoutTable'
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
import { vcpPlansPaths } from '@/lib/vcpPlansPaths'
import { Folder, FolderOpen, FolderPlus, MapPin, MapPinPlus, Pencil, Trash2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'

export const PLAN_TREE_ROOT_ID = 'root'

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

/** Nested groups and sites under `node`, not including `node` itself. */
function subtreeMemberCounts(node: GroupNode): { groups: number; sites: number } {
  let groups = 0
  let sites = node.units.length
  for (const child of node.children) {
    groups += 1
    const nested = subtreeMemberCounts(child)
    groups += nested.groups
    sites += nested.sites
  }
  return { groups, sites }
}

function countPhrase(count: number, singular: string, plural: string): string | null {
  if (count === 0) return null
  return `${count} ${count === 1 ? singular : plural}`
}

function selectedPractice(
  candidates: PracticeBindCandidate[],
  bindPracticeOrgId: string,
): PracticeBindCandidate | null {
  if (candidates.length === 1) return candidates[0] ?? null
  const id = Number.parseInt(bindPracticeOrgId, 10)
  if (!Number.isFinite(id)) return null
  return candidates.find((candidate) => candidate.id === id) ?? null
}

function mutationErrorText(err: unknown): string {
  if (err instanceof ApiError) return err.detail ?? err.message
  if (err instanceof Error) return err.message
  return 'Unexpected error'
}

function removeSubtreeDescription(groups: number, sites: number): string {
  const parts = [
    countPhrase(groups, 'group', 'groups'),
    countPhrase(sites, 'site', 'sites'),
  ].filter((part): part is string => part != null)
  const lead = `This removes the group and the ${parts.join(' and ')} under it.`
  if (sites === 0) return lead
  return `${lead} Those sites leave the plan and stop contributing to totals.`
}

/** Bound-target subtitle only; unbound sites omit a subtitle for now. */
function unitScopeLabel(u: VcpPlanUnitResponse): string | null {
  if (u.unattributed && u.targetOrgName != null) {
    return `${u.targetOrgName} · Unattributed`
  }
  if (u.targetOrgName != null && u.locationName != null) {
    return `${u.targetOrgName} · ${u.locationName}`
  }
  if (u.targetOrgName != null && u.operatingUnitName != null) {
    return `${u.targetOrgName} · ${u.operatingUnitName}`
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

type BindKind = 'none' | 'practice' | 'location' | 'operating_unit' | 'unattributed'

type PracticeBindCandidate = { id: number; name: string }

type EditBindDialogState = {
  unit: VcpPlanUnitResponse
}

export type VcpPlanStructureTreeProps = {
  plan: VcpPlanDetailResponse
  projection?: VcpPlanProjectResponse | null
  /** Blank metric cells so a partial or in-flight series cannot paint em dashes. */
  hideMetrics?: boolean
  departedUnitSlugs?: ReadonlySet<string>
  onCreateGroup: (body: CreateVcpPlanGroupRequest) => Promise<VcpPlanDetailResponse>
  onCreateUnit: (body: CreateVcpPlanUnitRequest) => Promise<VcpPlanDetailResponse>
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  onDeleteGroup: (groupSlug: string) => Promise<unknown>
  onDeleteUnit: (unitSlug: string) => void
  /** Hydrate bound sites from clinic actuals after a from-actuals add. */
  onRefreshFromActuals?: () => Promise<unknown>
  createGroupPending?: boolean
  createUnitPending?: boolean
  patchUnitPending?: boolean
  deletePending?: boolean
  refreshPending?: boolean
}

export function VcpPlanStructureTree({
  plan,
  projection = null,
  hideMetrics = false,
  departedUnitSlugs,
  onCreateGroup,
  onCreateUnit,
  onPatchUnit,
  onDeleteGroup,
  onDeleteUnit,
  onRefreshFromActuals,
  createGroupPending = false,
  createUnitPending = false,
  patchUnitPending = false,
  deletePending = false,
  refreshPending = false,
}: VcpPlanStructureTreeProps) {
  const { pathname } = useLocation()
  const { unitPath } = vcpPlansPaths(pathname)
  const tree = useMemo(() => buildPlanTree(plan), [plan])
  const [selectedId, setSelectedId] = useState<string | null>(PLAN_TREE_ROOT_ID)
  const [expandedIds, setExpandedIds] = useState<string[]>(() =>
    collectExpandableIds(buildPlanTree(plan).groups),
  )
  const [addDialog, setAddDialog] = useState<AddDialogState | null>(null)
  const [removeGroup, setRemoveGroup] = useState<GroupNode | null>(null)
  const [removeError, setRemoveError] = useState<string | null>(null)
  const [removeConfirming, setRemoveConfirming] = useState(false)
  const removeConfirmingRef = useRef(false)
  const [addError, setAddError] = useState<string | null>(null)
  const practiceExpandGroupSlug = useRef<string | null>(null)
  const practiceExpandUnits = useRef<VcpPlanUnitResponse[]>([])
  const locationExpandId = useRef<number | null>(null)
  const [editBindDialog, setEditBindDialog] = useState<EditBindDialogState | null>(null)
  const [draftName, setDraftName] = useState('')
  const [bindKind, setBindKind] = useState<BindKind>('none')
  const [bindLocationId, setBindLocationId] = useState<string>('')
  const [bindOperatingUnitId, setBindOperatingUnitId] = useState<string>('')
  const [bindPracticeOrgId, setBindPracticeOrgId] = useState<string>('')

  const { data: bindTargets } = useVcpPlannerBindTargets()
  const locations = useMemo(() => bindTargets?.locations ?? [], [bindTargets?.locations])
  const operatingUnits = useMemo(
    () => bindTargets?.operatingUnits ?? [],
    [bindTargets?.operatingUnits],
  )

  const practiceCandidates = useMemo((): PracticeBindCandidate[] => {
    const byId = new Map<number, string>()
    for (const loc of locations) {
      if (!byId.has(loc.orgId)) byId.set(loc.orgId, loc.ownerName)
    }
    for (const ou of operatingUnits) {
      if (!byId.has(ou.orgId)) byId.set(ou.orgId, ou.ownerName)
    }
    return [...byId.entries()]
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [locations, operatingUnits])

  const bindTargetReady =
    bindKind === 'none' ||
    (bindKind === 'practice' && (practiceCandidates.length === 1 || bindPracticeOrgId !== '')) ||
    (bindKind === 'unattributed' &&
      (practiceCandidates.length === 1 || bindPracticeOrgId !== '')) ||
    (bindKind === 'location' && bindLocationId !== '') ||
    (bindKind === 'operating_unit' && bindOperatingUnitId !== '')

  function clearBindSecondary() {
    setBindLocationId('')
    setBindOperatingUnitId('')
    setBindPracticeOrgId('')
  }

  function resolveBindTarget(): {
    targetOrgId?: number | null
    locationId?: number | null
    operatingUnitId?: number | null
    unattributed?: boolean
  } {
    if (bindKind === 'practice' || bindKind === 'unattributed') {
      const orgId =
        practiceCandidates.length === 1
          ? practiceCandidates[0]!.id
          : bindPracticeOrgId !== ''
            ? Number.parseInt(bindPracticeOrgId, 10)
            : NaN
      if (!Number.isFinite(orgId)) return {}
      return {
        targetOrgId: orgId,
        locationId: null,
        operatingUnitId: null,
        unattributed: bindKind === 'unattributed' ? true : undefined,
      }
    }
    if (bindKind === 'location' && bindLocationId !== '') {
      const loc = locations.find((l) => String(l.id) === bindLocationId)
      if (loc == null) return {}
      return {
        targetOrgId: loc.orgId,
        locationId: loc.id,
        operatingUnitId: null,
      }
    }
    if (bindKind === 'operating_unit' && bindOperatingUnitId !== '') {
      const ou = operatingUnits.find((u) => String(u.id) === bindOperatingUnitId)
      if (ou == null) return {}
      return {
        targetOrgId: ou.orgId,
        locationId: null,
        operatingUnitId: ou.id,
      }
    }
    return { targetOrgId: null, locationId: null, operatingUnitId: null }
  }

  function hydrateBindFromUnit(unit: VcpPlanUnitResponse) {
    if (unit.unattributed && unit.targetOrgId != null) {
      setBindKind('unattributed')
      setBindPracticeOrgId(String(unit.targetOrgId))
      setBindLocationId('')
      setBindOperatingUnitId('')
    } else if (unit.operatingUnitId != null) {
      setBindKind('operating_unit')
      setBindOperatingUnitId(String(unit.operatingUnitId))
      setBindLocationId('')
      setBindPracticeOrgId('')
    } else if (unit.locationId != null) {
      setBindKind('location')
      setBindLocationId(String(unit.locationId))
      setBindOperatingUnitId('')
      setBindPracticeOrgId('')
    } else if (unit.targetOrgId != null) {
      setBindKind('practice')
      setBindPracticeOrgId(String(unit.targetOrgId))
      setBindLocationId('')
      setBindOperatingUnitId('')
    } else {
      setBindKind('none')
      clearBindSecondary()
    }
  }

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
    setAddError(null)
    practiceExpandGroupSlug.current = null
    practiceExpandUnits.current = []
    locationExpandId.current = null
    setBindKind('none')
    clearBindSecondary()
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

  const nameFromClinicBinding =
    plan.kind === 'planner' &&
    addDialog?.kind === 'site' &&
    (bindKind === 'practice' || bindKind === 'location')

  const boundLocation =
    bindKind === 'location' && bindLocationId !== ''
      ? (locations.find((loc) => String(loc.id) === bindLocationId) ?? null)
      : null
  const boundPractice =
    bindKind === 'practice' ? selectedPractice(practiceCandidates, bindPracticeOrgId) : null

  async function addBoundPractice(parentGroupSlug: string | null): Promise<boolean> {
    if (boundPractice == null) return false
    const practiceLocations = locations
      .filter((loc) => loc.orgId === boundPractice.id)
      .sort((a, b) => a.name.localeCompare(b.name))
    if (practiceLocations.length === 0) {
      await onCreateUnit({
        label: boundPractice.name,
        groupSlug: parentGroupSlug,
        targetOrgId: boundPractice.id,
        locationId: null,
        operatingUnitId: null,
      })
      return true
    }

    let groupSlug = practiceExpandGroupSlug.current
    let units = practiceExpandUnits.current
    if (groupSlug == null) {
      const before = new Set(plan.groups.map((group) => group.slug))
      const detail = await onCreateGroup({
        name: boundPractice.name,
        parentGroupSlug,
      })
      const created = detail.groups.find(
        (group) =>
          group.name === boundPractice.name &&
          group.parentGroupSlug === parentGroupSlug &&
          !before.has(group.slug),
      )
      if (created == null) {
        throw new Error('Could not add the practice group')
      }
      groupSlug = created.slug
      practiceExpandGroupSlug.current = groupSlug
      units = detail.units
      practiceExpandUnits.current = units
    }

    let added = false
    for (const loc of practiceLocations) {
      if (units.some((unit) => unit.locationId === loc.id)) continue
      const next = await onCreateUnit({
        label: loc.name,
        groupSlug,
        targetOrgId: loc.orgId,
        locationId: loc.id,
        operatingUnitId: null,
      })
      units = next.units
      practiceExpandUnits.current = units
      added = true
    }
    return added
  }

  const submitAdd = async () => {
    if (addDialog == null) return
    setAddError(null)
    try {
      let hydrateNewSites = false
      if (addDialog.kind === 'group') {
        const name = draftName.trim()
        if (name.length === 0) return
        await onCreateGroup({
          name,
          parentGroupSlug: addDialog.parentGroupSlug,
        })
      } else if (plan.kind === 'planner' && bindKind === 'location') {
        if (boundLocation == null) return
        if (locationExpandId.current !== boundLocation.id) {
          await onCreateUnit({
            label: boundLocation.name,
            groupSlug: addDialog.groupSlug,
            targetOrgId: boundLocation.orgId,
            locationId: boundLocation.id,
            operatingUnitId: null,
          })
          locationExpandId.current = boundLocation.id
        }
        hydrateNewSites = true
      } else if (plan.kind === 'planner' && bindKind === 'practice') {
        if (!bindTargetReady || boundPractice == null) return
        await addBoundPractice(addDialog.groupSlug)
        hydrateNewSites = true
      } else {
        const name = draftName.trim()
        if (name.length === 0 || !bindTargetReady) return
        const body: CreateVcpPlanUnitRequest = {
          label: name,
          groupSlug: addDialog.groupSlug,
        }
        if (bindKind !== 'none') {
          const bind = resolveBindTarget()
          if (bind.targetOrgId == null) return
          body.targetOrgId = bind.targetOrgId
          body.locationId = bind.locationId ?? null
          body.operatingUnitId = bind.operatingUnitId ?? null
          if (bind.unattributed === true) body.unattributed = true
        }
        await onCreateUnit(body)
      }
      if (hydrateNewSites && onRefreshFromActuals != null) {
        await onRefreshFromActuals()
      }
      setAddDialog(null)
      setDraftName('')
      setAddError(null)
      practiceExpandGroupSlug.current = null
      practiceExpandUnits.current = []
      locationExpandId.current = null
      setBindKind('none')
      clearBindSecondary()
    } catch (err) {
      setAddError(mutationErrorText(err))
    }
  }

  const submitEditBind = async () => {
    if (editBindDialog == null || !bindTargetReady) return
    const bind = resolveBindTarget()
    if (bindKind !== 'none' && bind.targetOrgId == null) return
    await onPatchUnit(editBindDialog.unit.slug, {
      targetOrgId: bind.targetOrgId ?? null,
      locationId: bind.locationId ?? null,
      operatingUnitId: bind.operatingUnitId ?? null,
      ...(bindKind === 'unattributed'
        ? { unattributed: true }
        : bindKind === 'none'
          ? {}
          : { unattributed: false }),
    })
    setEditBindDialog(null)
    setBindKind('none')
    clearBindSecondary()
  }

  function requestRemoveGroup(node: GroupNode) {
    if (node.children.length === 0 && node.units.length === 0) {
      void onDeleteGroup(node.slug)
      return
    }
    setRemoveError(null)
    setRemoveGroup(node)
  }

  async function confirmRemoveGroup() {
    if (removeGroup == null || removeConfirmingRef.current) return
    const slug = removeGroup.slug
    removeConfirmingRef.current = true
    setRemoveError(null)
    setRemoveConfirming(true)
    try {
      await onDeleteGroup(slug)
      setRemoveGroup(null)
    } catch (err) {
      setRemoveError(mutationErrorText(err))
    } finally {
      removeConfirmingRef.current = false
      setRemoveConfirming(false)
    }
  }

  const rootOpen = expandedIds.includes(PLAN_TREE_ROOT_ID)
  const pending = createGroupPending || createUnitPending || patchUnitPending || refreshPending
  const removeCounts = removeGroup == null ? null : subtreeMemberCounts(removeGroup)

  return (
    <div className="flex flex-col gap-2">
      <Table role="treegrid" aria-label="Plan breakout" className="min-w-max">
        <TableHeader sticky>
          <BreakoutTableHeader showDeltaColumns actionsWidthClass="w-24" />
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
            label={<BreakoutNameLabel name={plan.name} subtitle="Plan" />}
            icon={rootOpen ? <FolderOpen /> : <Folder />}
            cells={
              hideMetrics ? (
                <BlankBreakoutCells showDeltaColumns />
              ) : (
                <BreakoutMetricsCells
                  showDeltaColumns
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
              )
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
                unitPath={unitPath(plan.slug, u.slug)}
                unit={u}
                hideMetrics={hideMetrics}
                projection={unitProjBySlug.get(u.slug) ?? null}
                departed={departedUnitSlugs?.has(u.slug) === true}
                onPatchUnit={onPatchUnit}
                patchUnitPending={patchUnitPending}
                onEditBind={() => {
                  hydrateBindFromUnit(u)
                  setEditBindDialog({ unit: u })
                }}
                onDelete={() => onDeleteUnit(u.slug)}
                deleting={deletePending}
              />
            ))}
            {tree.groups.map((g) => (
              <GroupTreeItem
                key={g.slug}
                node={g}
                planSlug={plan.slug}
                unitPath={unitPath}
                expandedIds={expandedIds}
                groupSubBySlug={groupSubBySlug}
                groupDbBySlug={groupDbBySlug}
                groupRollupBySlug={groupRollupBySlug}
                groupDriverBySlug={groupDriverBySlug}
                unitProjBySlug={unitProjBySlug}
                hideMetrics={hideMetrics}
                departedUnitSlugs={departedUnitSlugs}
                onRequestRemoveGroup={requestRemoveGroup}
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
                onEditBind={(unit) => {
                  hydrateBindFromUnit(unit)
                  setEditBindDialog({ unit })
                }}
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
            setAddError(null)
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
                  : nameFromClinicBinding && bindKind === 'practice'
                    ? `Adds a group named the practice under ${addDialog.parentLabel}, and a site for each of its locations.`
                    : nameFromClinicBinding
                      ? `Adds a site named the location under ${addDialog.parentLabel}.`
                      : `Create a site under ${addDialog.parentLabel}. New sites copy the plan default model when set.`}
            </DialogDescription>
          </DialogHeader>
          {nameFromClinicBinding ? (
            <p className="text-sm">
              {bindKind === 'practice'
                ? (boundPractice?.name ?? 'Select a practice')
                : (boundLocation?.name ?? 'Select a location')}
            </p>
          ) : (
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
          )}
          {addDialog?.kind === 'site' ? (
            <div className="flex flex-col gap-3">
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="bind-kind">Bind to</Label>
                <Select
                  value={bindKind}
                  onValueChange={(v) => {
                    setBindKind(v as BindKind)
                    clearBindSecondary()
                  }}
                >
                  <SelectTrigger id="bind-kind">
                    <SelectValue placeholder="Unbound" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Unbound (virtual)</SelectItem>
                    <SelectItem value="practice">Practice</SelectItem>
                    <SelectItem value="unattributed">Unattributed</SelectItem>
                    <SelectItem value="operating_unit">Operating unit</SelectItem>
                    <SelectItem value="location">Location</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              {(bindKind === 'practice' || bindKind === 'unattributed') &&
              practiceCandidates.length > 1 ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="bind-practice">Practice</Label>
                  <Select value={bindPracticeOrgId} onValueChange={setBindPracticeOrgId}>
                    <SelectTrigger id="bind-practice">
                      <SelectValue placeholder="Select practice" />
                    </SelectTrigger>
                    <SelectContent>
                      {practiceCandidates.map((org) => (
                        <SelectItem key={org.id} value={String(org.id)}>
                          {org.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {bindKind === 'operating_unit' ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="bind-ou">Operating unit</Label>
                  <Select value={bindOperatingUnitId} onValueChange={setBindOperatingUnitId}>
                    <SelectTrigger id="bind-ou">
                      <SelectValue placeholder="Select operating unit" />
                    </SelectTrigger>
                    <SelectContent>
                      {operatingUnits.map((ou) => (
                        <SelectItem key={ou.id} value={String(ou.id)}>
                          {ou.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
              {bindKind === 'location' ? (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="bind-loc">Location</Label>
                  <Select value={bindLocationId} onValueChange={setBindLocationId}>
                    <SelectTrigger id="bind-loc">
                      <SelectValue placeholder="Select location" />
                    </SelectTrigger>
                    <SelectContent>
                      {locations.map((loc) => (
                        <SelectItem key={loc.id} value={String(loc.id)}>
                          {loc.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ) : null}
            </div>
          ) : null}
          {addError != null ? (
            <p className="text-destructive text-sm" role="alert">
              {addError}
            </p>
          ) : null}
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setAddDialog(null)
                setDraftName('')
                setAddError(null)
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={
                pending ||
                (addDialog?.kind === 'site' && !bindTargetReady) ||
                (!nameFromClinicBinding && draftName.trim().length === 0)
              }
              onClick={() => submitAdd()}
            >
              {pending ? <Spinner className="size-4" /> : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={editBindDialog != null}
        onOpenChange={(open) => {
          if (!open) {
            setEditBindDialog(null)
            setBindKind('none')
            clearBindSecondary()
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Edit binding</DialogTitle>
            <DialogDescription>
              {editBindDialog != null
                ? `Binding for ${editBindDialog.unit.label}. Practice, location, and operating unit bindings are mutually exclusive.`
                : null}
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-bind-kind">Bind to</Label>
              <Select
                value={bindKind}
                onValueChange={(v) => {
                  setBindKind(v as BindKind)
                  clearBindSecondary()
                }}
              >
                <SelectTrigger id="edit-bind-kind">
                  <SelectValue placeholder="Unbound" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Unbound (virtual)</SelectItem>
                  <SelectItem value="practice">Practice</SelectItem>
                  <SelectItem value="unattributed">Unattributed</SelectItem>
                  <SelectItem value="operating_unit">Operating unit</SelectItem>
                  <SelectItem value="location">Location</SelectItem>
                </SelectContent>
              </Select>
            </div>
            {(bindKind === 'practice' || bindKind === 'unattributed') &&
            practiceCandidates.length > 1 ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-bind-practice">Practice</Label>
                <Select value={bindPracticeOrgId} onValueChange={setBindPracticeOrgId}>
                  <SelectTrigger id="edit-bind-practice">
                    <SelectValue placeholder="Select practice" />
                  </SelectTrigger>
                  <SelectContent>
                    {practiceCandidates.map((org) => (
                      <SelectItem key={org.id} value={String(org.id)}>
                        {org.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {bindKind === 'operating_unit' ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-bind-ou">Operating unit</Label>
                <Select value={bindOperatingUnitId} onValueChange={setBindOperatingUnitId}>
                  <SelectTrigger id="edit-bind-ou">
                    <SelectValue placeholder="Select operating unit" />
                  </SelectTrigger>
                  <SelectContent>
                    {operatingUnits.map((ou) => (
                      <SelectItem key={ou.id} value={String(ou.id)}>
                        {ou.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            {bindKind === 'location' ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="edit-bind-loc">Location</Label>
                <Select value={bindLocationId} onValueChange={setBindLocationId}>
                  <SelectTrigger id="edit-bind-loc">
                    <SelectValue placeholder="Select location" />
                  </SelectTrigger>
                  <SelectContent>
                    {locations.map((loc) => (
                      <SelectItem key={loc.id} value={String(loc.id)}>
                        {loc.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setEditBindDialog(null)
                setBindKind('none')
                clearBindSecondary()
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!bindTargetReady || patchUnitPending}
              onClick={() => void submitEditBind()}
            >
              {patchUnitPending ? <Spinner className="size-4" /> : 'Save binding'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={removeGroup != null}
        onOpenChange={(open) => {
          if (!open && !deletePending && !removeConfirming) {
            setRemoveError(null)
            setRemoveGroup(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {removeGroup?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeCounts == null
                ? null
                : removeSubtreeDescription(removeCounts.groups, removeCounts.sites)}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {removeError != null ? (
            <p className="text-destructive text-sm" role="alert">
              {removeError}
            </p>
          ) : null}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletePending || removeConfirming}>
              Cancel
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deletePending || removeConfirming || removeGroup == null}
              onClick={() => {
                void confirmRemoveGroup()
              }}
            >
              {deletePending || removeConfirming ? 'Removing…' : 'Remove group'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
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
  unitPath,
  expandedIds,
  groupSubBySlug,
  groupDbBySlug,
  groupRollupBySlug,
  groupDriverBySlug,
  unitProjBySlug,
  hideMetrics,
  departedUnitSlugs,
  onRequestRemoveGroup,
  onDeleteUnit,
  onPatchUnit,
  onAddGroup,
  onAddSite,
  onEditBind,
  patchUnitPending,
  deletePending,
}: {
  node: GroupNode
  planSlug: string
  unitPath: (planSlug: string, unitSlug: string) => string
  expandedIds: readonly string[]
  groupSubBySlug: Map<string, VcpPlanGroupSubtotal>
  groupDbBySlug: Map<string, { dbNow: number; finalDB: number }>
  groupRollupBySlug: Map<string, GroupBreakoutRollup>
  groupDriverBySlug: Map<string, BreakoutDriverMetrics>
  unitProjBySlug: Map<string, VcpPlanUnitProjection>
  hideMetrics: boolean
  departedUnitSlugs?: ReadonlySet<string>
  onRequestRemoveGroup: (node: GroupNode) => void
  onDeleteUnit: (unitSlug: string) => void
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  onAddGroup: (parent: GroupNode) => void
  onAddSite: (parent: GroupNode) => void
  onEditBind: (unit: VcpPlanUnitResponse) => void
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
      label={<BreakoutNameLabel name={node.name} subtitle="Group" />}
      icon={open ? <FolderOpen /> : <Folder />}
      cells={
        hideMetrics ? (
          <BlankBreakoutCells showDeltaColumns />
        ) : (
          <BreakoutMetricsCells
            showDeltaColumns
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
        )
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
          onClick={() => onRequestRemoveGroup(node)}
          aria-label={`Remove group ${node.name}`}
          title="Remove group"
        >
          <Trash2 />
        </Button>
      </TreeItemActions>
      {node.units.map((u) => (
        <UnitTreeItem
          key={u.slug}
          unitPath={unitPath(planSlug, u.slug)}
          unit={u}
          hideMetrics={hideMetrics}
          projection={unitProjBySlug.get(u.slug) ?? null}
          departed={departedUnitSlugs?.has(u.slug) === true}
          onPatchUnit={onPatchUnit}
          patchUnitPending={patchUnitPending}
          onEditBind={() => onEditBind(u)}
          onDelete={() => onDeleteUnit(u.slug)}
          deleting={deletePending}
        />
      ))}
      {node.children.map((child) => (
        <GroupTreeItem
          key={child.slug}
          node={child}
          planSlug={planSlug}
          unitPath={unitPath}
          expandedIds={expandedIds}
          groupSubBySlug={groupSubBySlug}
          groupDbBySlug={groupDbBySlug}
          groupRollupBySlug={groupRollupBySlug}
          groupDriverBySlug={groupDriverBySlug}
          unitProjBySlug={unitProjBySlug}
          hideMetrics={hideMetrics}
          departedUnitSlugs={departedUnitSlugs}
          onRequestRemoveGroup={onRequestRemoveGroup}
          onDeleteUnit={onDeleteUnit}
          onPatchUnit={onPatchUnit}
          onAddGroup={onAddGroup}
          onAddSite={onAddSite}
          onEditBind={onEditBind}
          patchUnitPending={patchUnitPending}
          deletePending={deletePending}
        />
      ))}
    </TreeItem>
  )
}

function UnitTreeItem({
  unitPath,
  unit,
  hideMetrics,
  projection,
  departed,
  onPatchUnit,
  patchUnitPending,
  onEditBind,
  onDelete,
  deleting,
}: {
  unitPath: string
  unit: VcpPlanUnitResponse
  hideMetrics: boolean
  projection: VcpPlanUnitProjection | null
  departed?: boolean
  onPatchUnit: (unitSlug: string, body: PatchVcpPlanUnitRequest) => Promise<unknown>
  patchUnitPending: boolean
  onEditBind: () => void
  onDelete: () => void
  deleting: boolean
}) {
  return (
    <TreeItem
      id={`unit:${unit.slug}`}
      isLeaf
      icon={<MapPin />}
      label={
        <BreakoutNameLabel
          name={unit.label}
          subtitle={
            departed
              ? [unitScopeLabel(unit), 'Departed'].filter(Boolean).join(' · ')
              : (unitScopeLabel(unit) ?? undefined)
          }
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
        hideMetrics ? (
          <BlankBreakoutCells showDeltaColumns />
        ) : (
          <BreakoutMetricsCells
            showDeltaColumns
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
        )
      }
    >
      <TreeItemActions>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          onClick={onEditBind}
          aria-label={`Edit binding for ${unit.label}`}
          title="Edit binding"
        >
          <MapPin />
        </Button>
        <Button type="button" size="icon-sm" variant="ghost" asChild>
          <Link
            to={unitPath}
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
