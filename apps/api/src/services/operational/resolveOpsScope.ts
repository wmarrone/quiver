import { IsNull, type DataSource, type EntityManager } from 'typeorm'
import { isPracticeOrgTypeCode, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const SUPPORT_SERVICE_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('support_service')!.code
const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code
const SUPPORT_SERVICE_ORG_TYPE = ORG_TYPE_BY_KEY.get('support_service')!.code

/** Max hops matching CrossOrgAccessResolver (network-of-networks + practice). */
const MAX_DEPTH = 5

type Db = DataSource | EntityManager

export type OpsScopeOrg = {
  id: number
  slug: string
  name: string
  type: number
}

export type OpsScopeResolution = {
  /** The caller's effective org. */
  self: OpsScopeOrg
  /**
   * Practice-typed orgs reachable downward via forward portfolio/holding edges,
   * or via a Support Service edge (direct practice, or a client Network then portfolio/holding).
   * Empty when `self` is itself a practice (or has no downward children).
   */
  practices: OpsScopeOrg[]
  /**
   * Networks that are direct Support Service targets of `self`.
   * Used so Support Service lists can include network-owned IWMS rows, and so
   * `networkWide` writes can target a single coverage Network.
   */
  coverageNetworks: OpsScopeOrg[]
  /**
   * Org ids whose operational rows are visible in aggregated lists:
   * always includes `self.id`, plus coverage Networks, plus every practice in `practices`.
   */
  scopeOrgIds: number[]
  /**
   * True when the caller may author network-scoped rows: `self` is a Network, or a
   * Support Service with exactly one coverage Network (write-target assigns that Network
   * as owner — the Support Service org never owns the row).
   */
  canOwnNetworkScope: boolean
  /**
   * Count for nav gating: number of practice orgs in scope. When the effective org
   * is itself a practice, this is 1. When it is a network / support service with no
   * practices, 0.
   */
  operationalScopeOrgCount: number
}

/**
 * Resolves the operational (IWMS) scope for `effectiveOrgId`.
 *
 * Walks **forward** portfolio + holding edges (source → target) up to {@link MAX_DEPTH}
 * hops and collects practice-typed orgs. Also walks **forward** Support Service edges
 * from `self`: a practice target is included directly; a Network target is a coverage
 * Network and continues through portfolio/holding (remaining depth).
 *
 * The mirror of `resolveMasterDataScopeOrgIds` (which walks upward for practice-group
 * master data). Stakeholder edges are ignored.
 *
 * For a plain practice org the practice set is empty and `scopeOrgIds` is `[self]`,
 * so list/write behavior matches the pre-portfolio-scoping single-org model.
 */
export async function resolveOpsScope(
  db: Db,
  effectiveOrgId: number,
): Promise<OpsScopeResolution | null> {
  const orgRepo = db.getRepository(Org)
  const self = await orgRepo.findOne({
    where: { id: effectiveOrgId, deactivatedAt: IsNull() },
  })
  if (self == null) {
    return null
  }

  const selfOrg: OpsScopeOrg = {
    id: self.id,
    slug: self.slug,
    name: self.name,
    type: self.type,
  }

  const practicesById = new Map<number, OpsScopeOrg>()
  for (const p of await collectDownwardPractices(db, effectiveOrgId, 0)) {
    practicesById.set(p.id, p)
  }

  const coverageNetworks =
    self.type === SUPPORT_SERVICE_ORG_TYPE
      ? await collectSupportServiceCoverage(db, effectiveOrgId, practicesById)
      : []
  coverageNetworks.sort((a, b) => a.name.localeCompare(b.name))

  const practices = [...practicesById.values()]
  practices.sort((a, b) => a.name.localeCompare(b.name))

  const extraIds = [
    ...coverageNetworks.map((n) => n.id),
    ...practices.map((p) => p.id),
  ].filter((id) => id !== self.id)
  const scopeOrgIds = [self.id, ...[...new Set(extraIds)]]

  const canOwnNetworkScope = self.type === NETWORK_ORG_TYPE || coverageNetworks.length === 1
  const operationalScopeOrgCount = isPracticeOrgTypeCode(self.type) ? 1 : practices.length

  return {
    self: selfOrg,
    practices,
    coverageNetworks,
    scopeOrgIds,
    canOwnNetworkScope,
    operationalScopeOrgCount,
  }
}

/**
 * Convenience: just the org ids for `WHERE org_id IN (...)` list queries.
 * Returns `[effectiveOrgId]` when the org is missing/deactivated (callers should
 * still get empty results rather than throwing).
 */
export async function resolveOpsScopeOrgIds(
  db: Db,
  effectiveOrgId: number,
): Promise<number[]> {
  const resolved = await resolveOpsScope(db, effectiveOrgId)
  if (resolved == null) {
    return [effectiveOrgId]
  }
  return resolved.scopeOrgIds
}

/**
 * Forward Support Service edges from `startOrgId`. Practice targets are added to
 * `practicesById`. Network targets are returned as coverage Networks and walked
 * for portfolio/holding practices (depth 1 already consumed by the SS hop).
 */
async function collectSupportServiceCoverage(
  db: Db,
  startOrgId: number,
  practicesById: Map<number, OpsScopeOrg>,
): Promise<OpsScopeOrg[]> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)
  const edges = await relRepo.find({
    where: {
      sourceOrgId: startOrgId,
      context: SUPPORT_SERVICE_CONTEXT_CODE,
      deactivatedAt: IsNull(),
    },
  })

  const coverageById = new Map<number, OpsScopeOrg>()

  for (const edge of edges) {
    const next = await orgRepo.findOne({
      where: { id: edge.targetOrgId, deactivatedAt: IsNull() },
    })
    if (next == null) {
      continue
    }

    if (isPracticeOrgTypeCode(next.type)) {
      practicesById.set(next.id, {
        id: next.id,
        slug: next.slug,
        name: next.name,
        type: next.type,
      })
      continue
    }

    if (next.type === NETWORK_ORG_TYPE) {
      coverageById.set(next.id, {
        id: next.id,
        slug: next.slug,
        name: next.name,
        type: next.type,
      })
      for (const p of await collectDownwardPractices(db, next.id, 1)) {
        practicesById.set(p.id, p)
      }
    }
  }

  return [...coverageById.values()]
}

async function collectDownwardPractices(
  db: Db,
  startOrgId: number,
  startDepth: number,
): Promise<OpsScopeOrg[]> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)

  const visited = new Set<number>([startOrgId])
  const queue: Array<{ orgId: number; depth: number }> = [
    { orgId: startOrgId, depth: startDepth },
  ]
  const practicesById = new Map<number, OpsScopeOrg>()

  while (queue.length > 0) {
    const { orgId, depth } = queue.shift()!
    if (depth >= MAX_DEPTH) {
      continue
    }

    const edges = await relRepo.find({
      where: [
        { sourceOrgId: orgId, context: PORTFOLIO_CONTEXT_CODE, deactivatedAt: IsNull() },
        { sourceOrgId: orgId, context: HOLDING_CONTEXT_CODE, deactivatedAt: IsNull() },
      ],
    })

    for (const edge of edges) {
      const nextId = edge.targetOrgId
      if (visited.has(nextId)) {
        continue
      }
      visited.add(nextId)

      const next = await orgRepo.findOne({
        where: { id: nextId, deactivatedAt: IsNull() },
      })
      if (next == null) {
        continue
      }

      if (isPracticeOrgTypeCode(next.type)) {
        practicesById.set(next.id, {
          id: next.id,
          slug: next.slug,
          name: next.name,
          type: next.type,
        })
        // Practices are leaves for IWMS portfolio purposes; do not traverse further.
        continue
      }

      // Holding into another network: continue BFS.
      if (next.type === NETWORK_ORG_TYPE) {
        queue.push({ orgId: next.id, depth: depth + 1 })
      }
    }
  }

  return [...practicesById.values()]
}

export type ContainmentOrgNode = {
  id: number
  slug: string
  name: string
  type: number
  /** Parent network org id, or null when the node attaches to the synthetic planner root. */
  parentOrgId: number | null
}

export type OpsContainmentGraph = {
  /** Network orgs encountered on directed portfolio/holding walks (intermediate tiers included). */
  networks: ContainmentOrgNode[]
  /** Practices on those walks, with their containing network when one exists. */
  practices: ContainmentOrgNode[]
}

/**
 * Directed containment graph for planner breakout arrangement.
 *
 * Walks the same forward portfolio/holding edges as {@link resolveOpsScope} and
 * records **network** orgs plus **practice** orgs with parent edges. Support
 * Service coverage practices are included but never parented under the SS org.
 *
 * Does not change {@link OpsScopeResolution} — IWMS callers keep the flat shape.
 */
export async function resolveOpsContainmentGraph(
  db: Db,
  effectiveOrgId: number,
): Promise<OpsContainmentGraph> {
  const orgRepo = db.getRepository(Org)
  const self = await orgRepo.findOne({
    where: { id: effectiveOrgId, deactivatedAt: IsNull() },
  })
  if (self == null) {
    return { networks: [], practices: [] }
  }

  const networksById = new Map<number, ContainmentOrgNode>()
  const practicesById = new Map<number, ContainmentOrgNode>()

  if (self.type === NETWORK_ORG_TYPE) {
    registerNetworkNode(networksById, self, null)
  } else if (isPracticeOrgTypeCode(self.type)) {
    registerPracticeNode(practicesById, self, null)
  }

  await walkContainmentDown(
    db,
    effectiveOrgId,
    self.type === NETWORK_ORG_TYPE ? self.id : null,
    0,
    networksById,
    practicesById,
    new Set([effectiveOrgId]),
  )

  if (self.type === SUPPORT_SERVICE_ORG_TYPE) {
    await walkSupportServiceContainment(db, effectiveOrgId, networksById, practicesById)
  }

  const networks = [...networksById.values()].sort((a, b) => a.name.localeCompare(b.name))
  const practices = [...practicesById.values()].sort((a, b) => a.name.localeCompare(b.name))
  return { networks, practices }
}

async function walkSupportServiceContainment(
  db: Db,
  startOrgId: number,
  networksById: Map<number, ContainmentOrgNode>,
  practicesById: Map<number, ContainmentOrgNode>,
): Promise<void> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)
  const edges = await relRepo.find({
    where: {
      sourceOrgId: startOrgId,
      context: SUPPORT_SERVICE_CONTEXT_CODE,
      deactivatedAt: IsNull(),
    },
  })

  for (const edge of edges) {
    const next = await orgRepo.findOne({
      where: { id: edge.targetOrgId, deactivatedAt: IsNull() },
    })
    if (next == null) continue

    if (isPracticeOrgTypeCode(next.type)) {
      registerPracticeNode(practicesById, next, null)
      continue
    }

    if (next.type === NETWORK_ORG_TYPE) {
      registerNetworkNode(networksById, next, null)
      await walkContainmentDown(
        db,
        next.id,
        next.id,
        1,
        networksById,
        practicesById,
        new Set([startOrgId, next.id]),
      )
    }
  }
}

function registerNetworkNode(
  networksById: Map<number, ContainmentOrgNode>,
  org: Org,
  parentOrgId: number | null,
): void {
  if (org.type !== NETWORK_ORG_TYPE) return
  const existing = networksById.get(org.id)
  if (existing != null) {
    if (existing.parentOrgId == null && parentOrgId != null) {
      existing.parentOrgId = parentOrgId
    }
    return
  }
  networksById.set(org.id, {
    id: org.id,
    slug: org.slug,
    name: org.name,
    type: org.type,
    parentOrgId,
  })
}

function registerPracticeNode(
  practicesById: Map<number, ContainmentOrgNode>,
  org: Org,
  parentOrgId: number | null,
): void {
  if (!isPracticeOrgTypeCode(org.type)) return
  const existing = practicesById.get(org.id)
  if (existing != null) {
    if (existing.parentOrgId == null && parentOrgId != null) {
      existing.parentOrgId = parentOrgId
    }
    return
  }
  practicesById.set(org.id, {
    id: org.id,
    slug: org.slug,
    name: org.name,
    type: org.type,
    parentOrgId,
  })
}

async function walkContainmentDown(
  db: Db,
  startOrgId: number,
  parentNetworkOrgId: number | null,
  startDepth: number,
  networksById: Map<number, ContainmentOrgNode>,
  practicesById: Map<number, ContainmentOrgNode>,
  visited: Set<number>,
): Promise<void> {
  const relRepo = db.getRepository(OrgRelationship)
  const orgRepo = db.getRepository(Org)

  const queue: Array<{ orgId: number; parentNetworkId: number | null; depth: number }> = [
    { orgId: startOrgId, parentNetworkId: parentNetworkOrgId, depth: startDepth },
  ]

  while (queue.length > 0) {
    const { orgId, parentNetworkId, depth } = queue.shift()!
    if (depth >= MAX_DEPTH) continue

    const edges = await relRepo.find({
      where: [
        { sourceOrgId: orgId, context: PORTFOLIO_CONTEXT_CODE, deactivatedAt: IsNull() },
        { sourceOrgId: orgId, context: HOLDING_CONTEXT_CODE, deactivatedAt: IsNull() },
      ],
    })

    for (const edge of edges) {
      const nextId = edge.targetOrgId
      if (visited.has(nextId)) continue
      visited.add(nextId)

      const next = await orgRepo.findOne({
        where: { id: nextId, deactivatedAt: IsNull() },
      })
      if (next == null) continue

      if (isPracticeOrgTypeCode(next.type)) {
        registerPracticeNode(practicesById, next, parentNetworkId)
        continue
      }

      if (next.type === NETWORK_ORG_TYPE) {
        registerNetworkNode(networksById, next, parentNetworkId)
        queue.push({ orgId: next.id, parentNetworkId: next.id, depth: depth + 1 })
      }
    }
  }
}
