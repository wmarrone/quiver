import { In, IsNull, type DataSource } from 'typeorm'
import {
  type ArchimedesPlannerBreakoutNode,
  type ArchimedesPlannerBreakoutResponse,
  type VcpActualsHorizon,
} from '@quiver/types'
import { Location } from '../../entities/Location'
import { OperatingUnit } from '../../entities/OperatingUnit'
import { Org } from '../../entities/Org'
import { DEFAULT_INPUTS } from '../archimedes/defaults'
import { hydrateArchimedesFromPlannerActuals } from '../archimedes/hydrateFromPlannerActuals'
import { isGroupOperatingUnit } from '../operational/expandOperatingUnit'
import { resolveOpsContainmentGraph } from '../operational/resolveOpsScope'
import {
  buildOrgScopeTree,
  practiceNodeId,
  unattributedNodeId,
} from '../orgScope/buildOrgScopeTree'
import { UNATTRIBUTED_LOCATION_ID } from './vcpAttributedLocation'
import {
  getLocationPrimitiveSlicesFromSnapshot,
  locationSliceKey,
  type LocationSliceKey,
} from './vcpPlannerMetricSnapshot'
import {
  assemblePlannerActuals,
  emptyPrimitives,
  gatherPlannerPrimitives,
  mergePrimitives,
  monthKeysForWindow,
  primitivesHaveActivity,
  type PlannerPrimitives,
} from './vcpPlannerPrimitives'
import { trailingMonthWindow } from './vcpTrailingWindow'
import { VcpOrgRollupService } from './vcpOrgRollupService'

export const PLANNER_BREAKOUT_ROOT_ID = 'root'
export const PLANNER_BREAKOUT_ROOT_NAME = 'Total'

type SliceRef = { orgId: number; locationId: number }

type MutableTreeNode = {
  id: string
  kind: ArchimedesPlannerBreakoutNode['kind']
  name: string
  parentId: string | null
  slug: string | null
  sliceRefs: SliceRef[]
  childIds: string[]
}

function mergeSliceRefs(
  slices: Map<LocationSliceKey, PlannerPrimitives>,
  refs: readonly SliceRef[],
  monthKeys: string[],
): PlannerPrimitives {
  let merged = emptyPrimitives(monthKeys)
  for (const ref of refs) {
    const key = locationSliceKey(ref.orgId, ref.locationId)
    const slice = slices.get(key)
    if (slice != null) {
      merged = mergePrimitives(merged, slice)
    }
  }
  return merged
}

function countLocationLeaves(node: MutableTreeNode, nodes: Map<string, MutableTreeNode>): number {
  if (node.kind === 'location' || node.kind === 'unattributed') {
    return node.sliceRefs.length > 0 ? 1 : 0
  }
  let count = 0
  for (const childId of node.childIds) {
    const child = nodes.get(childId)
    if (child != null) count += countLocationLeaves(child, nodes)
  }
  return count
}

function promoteSingleTopLevelChild(nodes: Map<string, MutableTreeNode>): void {
  const root = nodes.get(PLANNER_BREAKOUT_ROOT_ID)
  if (root == null || root.childIds.length !== 1) return
  const onlyChildId = root.childIds[0]!
  const onlyChild = nodes.get(onlyChildId)
  if (onlyChild == null) return
  nodes.delete(PLANNER_BREAKOUT_ROOT_ID)
  onlyChild.parentId = null
  for (const node of nodes.values()) {
    if (node.parentId === PLANNER_BREAKOUT_ROOT_ID) {
      node.parentId = onlyChildId
    }
  }
}

function pruneEmptyNodes(nodes: Map<string, MutableTreeNode>): void {
  let changed = true
  while (changed) {
    changed = false
    for (const [id, node] of [...nodes.entries()]) {
      if (node.kind === 'root') continue
      const hasLeaves =
        node.kind === 'location' || node.kind === 'unattributed'
          ? node.sliceRefs.length > 0
          : node.childIds.length > 0
      if (hasLeaves) continue
      const parent = node.parentId != null ? nodes.get(node.parentId) : null
      if (parent != null) {
        parent.childIds = parent.childIds.filter((cid) => cid !== id)
      }
      nodes.delete(id)
      changed = true
    }
  }
}

export class VcpPlannerBreakoutService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly rollupService: VcpOrgRollupService,
  ) {}

  async getBreakout(
    focusOrgId: number,
    horizon: VcpActualsHorizon,
    grantedLocationIds: number[] | null,
    asOf: Date = new Date(),
    homeOrgId = focusOrgId,
    opts?: { operatorGrant?: boolean },
  ): Promise<ArchimedesPlannerBreakoutResponse> {
    const window = trailingMonthWindow(horizon, asOf)
    const monthKeys = monthKeysForWindow(window)
    const rollup = await this.rollupService.resolvePracticeOrgs(focusOrgId, homeOrgId, {
      operatorGrant: opts?.operatorGrant === true,
    })
    const containment = await resolveOpsContainmentGraph(this.dataSource, focusOrgId)

    if (rollup.orgIds.length === 0) {
      return {
        nodes: [],
        periodStart: window.periodStart,
        periodEnd: window.periodEnd,
        practiceOrgCount: 0,
        actualsHorizon: horizon,
        source: 'live',
      }
    }

    const practiceOrgs = await this.dataSource.getRepository(Org).find({
      where: { id: In(rollup.orgIds), deactivatedAt: IsNull() },
      select: ['id', 'slug', 'name', 'type', 'isPracticeGroup'],
    })

    const grantedSet = grantedLocationIds != null ? new Set(grantedLocationIds) : null

    const allLocations = await this.dataSource.getRepository(Location).find({
      where: { orgId: In(rollup.orgIds), deactivatedAt: IsNull() },
      select: ['id', 'slug', 'name', 'orgId', 'operatingUnitId'],
    })
    const scopedLocations =
      grantedSet == null ? allLocations : allLocations.filter((loc) => grantedSet.has(loc.id))

    const practiceOrgIds = practiceOrgs.filter((o) => o.isPracticeGroup !== true).map((o) => o.id)

    const operatingUnits =
      practiceOrgIds.length === 0
        ? []
        : await this.dataSource.getRepository(OperatingUnit).find({
            where: { orgId: In(practiceOrgIds), deactivatedAt: IsNull() },
          })

    const leafUnits: OperatingUnit[] = []
    for (const unit of operatingUnits) {
      if (!(await isGroupOperatingUnit(this.dataSource, unit))) {
        leafUnits.push(unit)
      }
    }

    const containmentPracticeById = new Map(containment.practices.map((p) => [p.id, p]))
    const containmentNetworkById = new Map(containment.networks.map((n) => [n.id, n]))
    const structure = buildOrgScopeTree({
      root: {
        id: PLANNER_BREAKOUT_ROOT_ID,
        kind: 'root',
        name: PLANNER_BREAKOUT_ROOT_NAME,
        slug: null,
        orgId: null,
      },
      networks: containment.networks.map((network) => ({
        orgId: network.id,
        slug: network.slug,
        name: network.name,
        parentOrgId:
          network.parentOrgId != null && containmentNetworkById.has(network.parentOrgId)
            ? network.parentOrgId
            : null,
      })),
      practices: practiceOrgs.map((org) => {
        const contained = containmentPracticeById.get(org.id)
        const parentOrgId =
          contained?.parentOrgId != null && containmentNetworkById.has(contained.parentOrgId)
            ? contained.parentOrgId
            : null
        return { orgId: org.id, slug: org.slug, name: org.name, parentOrgId }
      }),
      operatingUnits: leafUnits.flatMap((unit) =>
        unit.slug == null
          ? []
          : [{ id: unit.id, slug: unit.slug, name: unit.name, orgId: unit.orgId }],
      ),
      locations: scopedLocations.flatMap((loc) =>
        loc.slug == null
          ? []
          : [
              {
                id: loc.id,
                slug: loc.slug,
                name: loc.name,
                orgId: loc.orgId,
                operatingUnitId: loc.operatingUnitId,
              },
            ],
      ),
    })
    const nodes = new Map<string, MutableTreeNode>()
    for (const node of structure) {
      nodes.set(node.id, {
        id: node.id,
        kind: node.kind === 'granted_locations' ? 'root' : node.kind,
        name: node.name,
        parentId: node.parentId,
        slug: node.slug,
        sliceRefs:
          node.kind === 'location' && node.orgId != null && node.locationId != null
            ? [{ orgId: node.orgId, locationId: node.locationId }]
            : [],
        childIds: [],
      })
    }
    for (const node of structure) {
      if (node.parentId == null) continue
      nodes.get(node.parentId)?.childIds.push(node.id)
    }

    const neededKeys: LocationSliceKey[] = []
    for (const node of nodes.values()) {
      for (const ref of node.sliceRefs) {
        neededKeys.push(locationSliceKey(ref.orgId, ref.locationId))
      }
    }

    const uniqueNeeded = [...new Set(neededKeys)]

    const optionalKeys: LocationSliceKey[] =
      grantedSet == null
        ? practiceOrgs.map((o) => locationSliceKey(o.id, UNATTRIBUTED_LOCATION_ID))
        : []

    let slices: Map<LocationSliceKey, PlannerPrimitives>
    let source: 'snapshot' | 'live'

    const snapshotResult = await getLocationPrimitiveSlicesFromSnapshot(
      this.dataSource,
      rollup.orgIds,
      horizon,
      { neededKeys: uniqueNeeded, optionalKeys },
      asOf,
    )

    if (snapshotResult.ok) {
      slices = snapshotResult.slices
      source = 'snapshot'
    } else {
      console.warn(
        `[vcp-planner] breakout snapshot miss; falling back to live CDR ` +
          JSON.stringify({
            focusOrgId,
            orgIds: rollup.orgIds,
            horizon,
            missReason: snapshotResult.missReason,
          }),
      )
      slices = new Map()
      for (const orgId of rollup.orgIds) {
        const gathered = await gatherPlannerPrimitives(this.dataSource, {
          orgIds: [orgId],
          window,
        })
        for (const [locationId, primitives] of gathered.byLocation) {
          slices.set(locationSliceKey(orgId, locationId), primitives)
        }
      }
      source = 'live'
    }

    for (const org of practiceOrgs) {
      const unattributedKey = locationSliceKey(org.id, UNATTRIBUTED_LOCATION_ID)
      const unattributedSlice = slices.get(unattributedKey)
      if (unattributedSlice == null || !primitivesHaveActivity(unattributedSlice)) {
        continue
      }
      if (grantedSet != null) {
        continue
      }
      const practiceNode = nodes.get(practiceNodeId(org.slug))
      if (practiceNode == null) continue
      const unId = unattributedNodeId(org.slug)
      const unNode: MutableTreeNode = {
        id: unId,
        kind: 'unattributed',
        name: 'Unattributed',
        parentId: practiceNode.id,
        slug: null,
        sliceRefs: [{ orgId: org.id, locationId: UNATTRIBUTED_LOCATION_ID }],
        childIds: [],
      }
      nodes.set(unNode.id, unNode)
      practiceNode.childIds.push(unId)
    }

    const foldNode = (nodeId: string): PlannerPrimitives => {
      const node = nodes.get(nodeId)
      if (node == null) return emptyPrimitives(monthKeys)
      if (node.sliceRefs.length > 0) {
        return mergeSliceRefs(slices, node.sliceRefs, monthKeys)
      }
      let merged = emptyPrimitives(monthKeys)
      for (const childId of node.childIds) {
        merged = mergePrimitives(merged, foldNode(childId))
      }
      return merged
    }

    promoteSingleTopLevelChild(nodes)
    pruneEmptyNodes(nodes)

    const responseNodes: ArchimedesPlannerBreakoutNode[] = []
    for (const node of nodes.values()) {
      const primitives = foldNode(node.id)
      const actuals = assemblePlannerActuals(primitives, {
        horizon,
        computedAt: asOf.toISOString(),
        window,
        practiceOrgCount: rollup.orgIds.length,
        practiceOrgSlugs: rollup.orgSlugs,
      })
      const { inputs, pulledKeys, calibration } = hydrateArchimedesFromPlannerActuals(
        actuals,
        DEFAULT_INPUTS,
      )
      responseNodes.push({
        id: node.id,
        kind: node.kind,
        name: node.name,
        parentId: node.parentId,
        slug: node.slug,
        locationCount: countLocationLeaves(node, nodes),
        hydratedBase: inputs,
        pulledKeys,
        calibration,
      })
    }

    responseNodes.sort((a, b) => {
      if (a.parentId === b.parentId) return a.name.localeCompare(b.name)
      return a.id.localeCompare(b.id)
    })

    return {
      nodes: responseNodes,
      periodStart: window.periodStart,
      periodEnd: window.periodEnd,
      practiceOrgCount: rollup.orgIds.length,
      actualsHorizon: horizon,
      source,
    }
  }
}

export function createVcpPlannerBreakoutService(dataSource: DataSource): VcpPlannerBreakoutService {
  return new VcpPlannerBreakoutService(dataSource, new VcpOrgRollupService(dataSource))
}
