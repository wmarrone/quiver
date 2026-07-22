import { IsNull, type DataSource } from 'typeorm'
import { isPracticeOrgTypeCode, ORG_TYPE_BY_KEY, RELATIONSHIP_CONTEXT_BY_KEY } from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'

const PORTFOLIO_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('portfolio')!.code
const HOLDING_CONTEXT_CODE = RELATIONSHIP_CONTEXT_BY_KEY.get('holding')!.code
const NETWORK_ORG_TYPE = ORG_TYPE_BY_KEY.get('network')!.code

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
   * Practice-typed orgs reachable downward via forward portfolio/holding edges.
   * Empty when `self` is itself a practice (or has no portfolio children).
   */
  practices: OpsScopeOrg[]
  /**
   * Org ids whose operational rows are visible in aggregated lists:
   * always includes `self.id`, plus every practice in `practices`.
   */
  scopeOrgIds: number[]
  /** True when `self` is a Network org (may author network-scoped rows). */
  canOwnNetworkScope: boolean
  /**
   * Count for nav gating: number of practice orgs in scope. When the effective org
   * is itself a practice, this is 1. When it is a network with no practices, 0.
   */
  operationalScopeOrgCount: number
}

/**
 * Resolves the operational (IWMS) scope for `effectiveOrgId`.
 *
 * Walks **forward** portfolio + holding edges (source → target) up to {@link MAX_DEPTH}
 * hops and collects practice-typed orgs. The mirror of
 * `resolveMasterDataScopeOrgIds` (which walks upward for practice-group master data).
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

  const practices = await collectDownwardPractices(dataSource, effectiveOrgId)
  practices.sort((a, b) => a.name.localeCompare(b.name))
  const practiceOrgIds = practices.map((p) => p.id)
  const scopeOrgIds = [self.id, ...practiceOrgIds.filter((id) => id !== self.id)]

  const canOwnNetworkScope = self.type === NETWORK_ORG_TYPE
  const operationalScopeOrgCount = isPracticeOrgTypeCode(self.type) ? 1 : practices.length

  return {
    self: selfOrg,
    practices,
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

async function collectDownwardPractices(
  dataSource: DataSource,
  startOrgId: number,
): Promise<OpsScopeOrg[]> {
  const relRepo = dataSource.getRepository(OrgRelationship)
  const orgRepo = dataSource.getRepository(Org)

  const visited = new Set<number>([startOrgId])
  const queue: Array<{ orgId: number; depth: number }> = [{ orgId: startOrgId, depth: 0 }]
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
