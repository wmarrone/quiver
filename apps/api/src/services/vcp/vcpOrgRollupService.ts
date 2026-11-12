import { IsNull, type DataSource } from 'typeorm'
import { isPracticeOrgTypeCode, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import type { CrossOrgAccessLevel } from '../authz/CrossOrgAccessResolver'
import { accessAlongEdge, leastPermissive, morePermissive } from '../authz/crossOrgPolicy'
import { collectDownwardPractices } from '../operational/resolveOpsScope'

const STAKEHOLDER_CONTEXT = RELATIONSHIP_CONTEXT_BY_KEY.get('stakeholder')!.code
const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const SUPPORT_SERVICE_ORG_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code

export type PracticeOrgRollup = {
  orgIds: number[]
  orgSlugs: string[]
}

export type FinancialTreeNode = {
  orgId: number
  canAccessPhi: boolean
  /**
   * True when this node was reached only by a stakeholder edge.
   * Required: a node built without the flag must not be treated as writable.
   * The tree builder sets it from the stakeholder-reach set, the same fact it
   * uses for `canAccessPhi`. The write rule reads this flag.
   */
  stakeholderOnly: boolean
  accessLevel: CrossOrgAccessLevel
  /** Nearest practice-group ancestor. Null hangs the practice on the organization root. */
  practiceGroupParentId: number | null
}

export type AuthorizedFinancialTree = {
  orgIds: number[]
  orgSlugs: string[]
  /** Practices plus every network the walk expanded, including the focus when it is a member. */
  switchTargetIds: number[]
  parentByPracticeId: ReadonlyMap<number, number | null>
  nodesByOrgId: ReadonlyMap<number, FinancialTreeNode>
  /** First-reach children inside this home walk. A switch slices with these links. */
  childIds: ReadonlyMap<number, readonly number[]>
}

export class FinancialTreePlacementError extends Error {
  constructor() {
    super('A practice has two practice-group parents')
    this.name = 'FinancialTreePlacementError'
  }
}

/**
 * When the general resolver and the financial tree disagree, the tree decides
 * `canAccessPhi`. A grant that already exists keeps its access level.
 * Returns null when neither path admits the target.
 */
export function mergeFinancialEntry(
  grant: { canAccessPhi: boolean; accessLevel: CrossOrgAccessLevel } | null,
  financial: FinancialTreeNode | null,
): { canAccessPhi: boolean; accessLevel: CrossOrgAccessLevel } | null {
  if (grant == null && financial == null) return null
  if (financial != null) {
    return {
      canAccessPhi: financial.canAccessPhi,
      accessLevel: grant?.accessLevel ?? financial.accessLevel,
    }
  }
  return { canAccessPhi: grant!.canAccessPhi, accessLevel: grant!.accessLevel }
}

export class VcpOrgRollupService {
  constructor(private readonly dataSource: DataSource) {}

  async resolvePracticeOrgs(
    focusOrgId: number,
    homeOrgId = focusOrgId,
    opts?: { isAdmin?: boolean; operatorGrant?: boolean },
  ): Promise<PracticeOrgRollup> {
    const tree = await this.financialTreeForViewer(homeOrgId, focusOrgId, opts)
    return { orgIds: tree.orgIds, orgSlugs: tree.orgSlugs }
  }

  /**
   * Financial membership for a caller whose home org is `homeOrgId` and whose
   * effective org is `viewOrgId`. The set is the home tree, narrowed to the
   * view org and its descendants in that same walk. Stakeholder targets of
   * the view org are not added, and a view org outside the home tree is empty.
   * A non-impersonating operator who was already admitted to that view reads
   * the view org's own tree. An investor or customer session does not.
   */
  async financialTreeForViewer(
    homeOrgId: number,
    viewOrgId: number,
    opts?: { isAdmin?: boolean; operatorGrant?: boolean },
  ): Promise<AuthorizedFinancialTree> {
    const home = await this.authorizedFinancialTree(homeOrgId, { isAdmin: opts?.isAdmin })
    if (viewOrgId === homeOrgId) return home
    if (!home.nodesByOrgId.has(viewOrgId)) {
      if (opts?.operatorGrant === true) {
        return this.authorizedFinancialTree(viewOrgId, { isAdmin: opts.isAdmin })
      }
      return emptyTree()
    }
    return sliceFinancialTree(home, viewOrgId)
  }

  /**
   * Uncapped financial tree for the focus org. Forward portfolio and holding,
   * plus stakeholder targets this focus sources, then those targets' portfolio
   * and holding descendants. Stops at a support-service organization.
   * Portfolio and holding are recorded first. Callers cannot reverse that order.
   */
  async authorizedFinancialTree(
    focusOrgId: number,
    opts?: { isAdmin?: boolean },
  ): Promise<AuthorizedFinancialTree> {
    return loadAuthorizedFinancialTree(this.dataSource, focusOrgId, {
      isAdmin: opts?.isAdmin === true,
    })
  }
}

/**
 * Same walk as {@link VcpOrgRollupService.authorizedFinancialTree}.
 * The service method always records portfolio and holding first.
 * `stakeholderBeforePortfolio` is the other recording order, for a test that
 * links children after the stakeholder edge is already restricted.
 */
export async function loadAuthorizedFinancialTree(
  dataSource: DataSource,
  focusOrgId: number,
  opts?: { isAdmin?: boolean; stakeholderBeforePortfolio?: boolean },
): Promise<AuthorizedFinancialTree> {
  const empty = emptyTree()
  const focus = await dataSource.getRepository(Org).findOne({
    where: { id: focusOrgId, deactivatedAt: IsNull() },
  })
  if (focus == null) return empty

  if (isPracticeOrgTypeCode(focus.type)) {
    return treeFromPractice(focus)
  }
  if (focus.type === SUPPORT_SERVICE_ORG_TYPE) return empty

  const isAdmin = opts?.isAdmin === true
  const parents = new Map<number, number | null>()
  const networkGroup = new Map<number, number | null>()
  const stakeholderOnly = new Set<number>()
  const levelByOrg = new Map<number, CrossOrgAccessLevel>()
  const practices = new Map<number, { id: number; slug: string }>()
  const switchIds = new Set<number>([focus.id])
  const childIds = new Map<number, number[]>()
  const linkChild = (parentId: number, childId: number): void => {
    const list = childIds.get(parentId)
    if (list == null) {
      childIds.set(parentId, [childId])
      return
    }
    if (!list.includes(childId)) list.push(childId)
  }

  const notePath = (orgId: number, viaStakeholder: boolean): void => {
    applyFinancialReach({ restricted: stakeholderOnly, childIds }, orgId, viaStakeholder)
  }

  const noteLevel = (orgId: number, level: CrossOrgAccessLevel): void => {
    const prev = levelByOrg.get(orgId)
    levelByOrg.set(orgId, prev == null ? level : morePermissive(prev, level))
  }

  const noteParent = (practiceId: number, parent: number | null): void => {
    const prev = parents.get(practiceId)
    if (prev === undefined || prev === parent) {
      parents.set(practiceId, parent)
      return
    }
    throw new FinancialTreePlacementError()
  }

  const noteEdge = (org: Org, edge: OrgRelationship, groupParentId: number | null): void => {
    if (!isPracticeOrgTypeCode(org.type)) {
      const prevGroup = networkGroup.get(org.id)
      if (prevGroup !== undefined && prevGroup !== groupParentId) {
        throw new FinancialTreePlacementError()
      }
      networkGroup.set(org.id, groupParentId)
    }
    const hop = accessAlongEdge(
      edge.sourceOrgId,
      org.id,
      edge.sourceOrgId,
      edge.targetOrgId,
      edge.context,
      edge.isHipaaBa === true,
      isAdmin,
    )
    if (hop != null) {
      const parentLevel = levelByOrg.get(edge.sourceOrgId)
      noteLevel(org.id, parentLevel == null ? hop : leastPermissive(parentLevel, hop))
    }
    switchIds.add(org.id)
    // Link first. A parent that is already restricted then walks this child.
    // Marking the child before the link leaves it out of that walk.
    linkChild(edge.sourceOrgId, org.id)
    if (stakeholderOnly.has(edge.sourceOrgId)) {
      applyFinancialReach({ restricted: stakeholderOnly, childIds }, edge.sourceOrgId, true)
    }
    if (isPracticeOrgTypeCode(org.type)) {
      practices.set(org.id, { id: org.id, slug: org.slug })
      noteParent(org.id, groupParentId)
    }
  }

  const walk = async (root: Org, viaStakeholder: boolean): Promise<void> => {
    notePath(root.id, viaStakeholder)
    switchIds.add(root.id)
    await collectDownwardPractices(dataSource, root.id, 0, {
      maxDepth: null,
      initialGroupParentId: root.isPracticeGroup === true ? root.id : null,
      onPractice: (org, info) => noteEdge(org, info.edge, info.groupParentId),
      onNetwork: (org, info) => noteEdge(org, info.edge, info.groupParentId),
    })
  }

  const recordStakeholder = async (): Promise<void> => {
    const stakeholderEdges = await dataSource.getRepository(OrgRelationship).find({
      where: {
        sourceOrgId: focus.id,
        context: STAKEHOLDER_CONTEXT,
        deactivatedAt: IsNull(),
      },
    })
    for (const edge of stakeholderEdges) {
      if (edge.isHipaaBa === true) continue
      const target = await dataSource.getRepository(Org).findOne({
        where: { id: edge.targetOrgId, deactivatedAt: IsNull() },
      })
      if (target == null) continue
      linkChild(focus.id, target.id)
      if (isPracticeOrgTypeCode(target.type)) {
        notePath(target.id, true)
        noteLevel(target.id, 'read')
        noteParent(target.id, null)
        practices.set(target.id, { id: target.id, slug: target.slug })
        switchIds.add(target.id)
        continue
      }
      if (target.type !== NETWORK_ORG_TYPE) continue
      noteLevel(target.id, 'read')
      await walk(target, true)
    }
  }

  if (opts?.stakeholderBeforePortfolio === true) {
    await recordStakeholder()
    await walk(focus, false)
  } else {
    await walk(focus, false)
    await recordStakeholder()
  }

  const sorted = [...practices.values()].sort((a, b) => a.id - b.id)
  const nodes = new Map<number, FinancialTreeNode>()
  for (const orgId of switchIds) {
    nodes.set(orgId, {
      orgId,
      canAccessPhi: !stakeholderOnly.has(orgId),
      stakeholderOnly: stakeholderOnly.has(orgId),
      accessLevel: levelByOrg.get(orgId) ?? (isAdmin ? 'full' : 'read'),
      practiceGroupParentId: parents.get(orgId) ?? null,
    })
  }
  return {
    orgIds: sorted.map((practice) => practice.id),
    orgSlugs: sorted.map((practice) => practice.slug),
    switchTargetIds: [...switchIds].sort((a, b) => a - b),
    parentByPracticeId: parents,
    nodesByOrgId: nodes,
    childIds,
  }
}

export type FinancialReach = {
  restricted: Set<number>
  childIds: ReadonlyMap<number, readonly number[]>
}

/**
 * A stakeholder reach sticks to the node and to descendants already linked,
 * whichever edge was recorded first. Call it again after a later child link.
 * A portfolio reach does not clear it. The sourcing org is not marked here,
 * so an aggregate stays unrestricted.
 */
export function applyFinancialReach(
  reach: FinancialReach,
  orgId: number,
  viaStakeholder: boolean,
): void {
  if (!viaStakeholder) return
  const seen = new Set<number>()
  const restrict = (id: number): void => {
    if (seen.has(id)) return
    seen.add(id)
    reach.restricted.add(id)
    for (const child of reach.childIds.get(id) ?? []) restrict(child)
  }
  restrict(orgId)
}

function emptyTree(): AuthorizedFinancialTree {
  return {
    orgIds: [],
    orgSlugs: [],
    switchTargetIds: [],
    parentByPracticeId: new Map(),
    nodesByOrgId: new Map(),
    childIds: new Map(),
  }
}

export function sliceFinancialTree(
  tree: AuthorizedFinancialTree,
  viewOrgId: number,
): AuthorizedFinancialTree {
  if (!tree.nodesByOrgId.has(viewOrgId)) return emptyTree()
  const keep = new Set<number>()
  const pending = [viewOrgId]
  while (pending.length > 0) {
    const id = pending.pop()
    if (id == null || keep.has(id)) continue
    keep.add(id)
    for (const child of tree.childIds.get(id) ?? []) pending.push(child)
  }
  const orgIds = tree.orgIds.filter((id) => keep.has(id))
  const parents = new Map<number, number | null>()
  for (const [practiceId, parentId] of tree.parentByPracticeId) {
    if (!keep.has(practiceId)) continue
    // A parent outside this slice is cleared on purpose. Callers see the practice
    // at the top of the view they kept, not a parent that view does not include.
    parents.set(practiceId, parentId != null && keep.has(parentId) ? parentId : null)
  }
  const nodes = new Map<number, FinancialTreeNode>()
  const children = new Map<number, readonly number[]>()
  for (const id of keep) {
    const node = tree.nodesByOrgId.get(id)
    if (node != null) nodes.set(id, node)
    children.set(
      id,
      (tree.childIds.get(id) ?? []).filter((child) => keep.has(child)),
    )
  }
  return {
    orgIds,
    orgSlugs: orgIds.map((id) => tree.orgSlugs[tree.orgIds.indexOf(id)] ?? ''),
    switchTargetIds: tree.switchTargetIds.filter((id) => keep.has(id)),
    parentByPracticeId: parents,
    nodesByOrgId: nodes,
    childIds: children,
  }
}

/**
 * A practice focus is that practice viewing itself, so PHI stays on.
 * A caller who switched in must read the tree from their home org: this
 * short-circuit does not remember the stakeholder path that reached here.
 */
function treeFromPractice(focus: Org): AuthorizedFinancialTree {
  const nodes = new Map<number, FinancialTreeNode>([
    [
      focus.id,
      {
        orgId: focus.id,
        canAccessPhi: true,
        stakeholderOnly: false,
        accessLevel: 'full',
        practiceGroupParentId: null,
      },
    ],
  ])
  return {
    orgIds: [focus.id],
    orgSlugs: [focus.slug],
    switchTargetIds: [focus.id],
    parentByPracticeId: new Map([[focus.id, null]]),
    nodesByOrgId: nodes,
    childIds: new Map(),
  }
}

export function createVcpOrgRollupService(dataSource: DataSource): VcpOrgRollupService {
  return new VcpOrgRollupService(dataSource)
}
