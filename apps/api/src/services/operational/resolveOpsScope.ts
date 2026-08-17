import { IsNull, type DataSource } from 'typeorm'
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
  dataSource: DataSource,
  effectiveOrgId: number,
): Promise<OpsScopeResolution | null> {
  const orgRepo = dataSource.getRepository(Org)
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
  for (const p of await collectDownwardPractices(dataSource, effectiveOrgId, 0)) {
    practicesById.set(p.id, p)
  }

  const coverageNetworks =
    self.type === SUPPORT_SERVICE_ORG_TYPE
      ? await collectSupportServiceCoverage(dataSource, effectiveOrgId, practicesById)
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
  dataSource: DataSource,
  effectiveOrgId: number,
): Promise<number[]> {
  const resolved = await resolveOpsScope(dataSource, effectiveOrgId)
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
  dataSource: DataSource,
  startOrgId: number,
  practicesById: Map<number, OpsScopeOrg>,
): Promise<OpsScopeOrg[]> {
  const relRepo = dataSource.getRepository(OrgRelationship)
  const orgRepo = dataSource.getRepository(Org)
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
      for (const p of await collectDownwardPractices(dataSource, next.id, 1)) {
        practicesById.set(p.id, p)
      }
    }
  }

  return [...coverageById.values()]
}

async function collectDownwardPractices(
  dataSource: DataSource,
  startOrgId: number,
  startDepth: number,
): Promise<OpsScopeOrg[]> {
  const relRepo = dataSource.getRepository(OrgRelationship)
  const orgRepo = dataSource.getRepository(Org)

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
