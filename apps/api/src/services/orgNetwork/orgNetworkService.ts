import { In, IsNull, type DataSource } from 'typeorm'
import type {
  OrgNetworkAccessEntry,
  OrgNetworkQuery,
  OrgNetworkResponse,
  OrgRelationshipResponse,
  OrgResponse,
} from '@quiver/types'
import { Org } from '../../entities/Org'
import { OrgRelationship } from '../../entities/OrgRelationship'
import { resolveMergedOrgAdmission } from '../authz/mergedOrgAdmission'
import { ORG_NETWORK_MAX_DEPTH } from '../orgs/orgNetworkDepth'
import { VcpOrgRollupService } from '../vcp/vcpOrgRollupService'

export { ORG_NETWORK_MAX_DEPTH }

function orgToResponse(o: Org): OrgResponse {
  return {
    id: o.id,
    slug: o.slug,
    name: o.name,
    type: o.type,
    isHipaaCe: o.isHipaaCe,
    ehrSystem: o.ehrSystem,
    ehrPracticeId: o.ehrPracticeId,
    isPracticeGroup: o.isPracticeGroup,
    deactivatedAt: o.deactivatedAt != null ? o.deactivatedAt.toISOString() : null,
    createdAt: o.createdAt.toISOString(),
    updatedAt: o.updatedAt.toISOString(),
  }
}

function relToResponse(
  r: OrgRelationship,
  slugById: ReadonlyMap<number, string>,
): OrgRelationshipResponse {
  return {
    id: r.id,
    slug: r.slug,
    sourceOrgId: r.sourceOrgId,
    targetOrgId: r.targetOrgId,
    sourceOrgSlug: slugById.get(r.sourceOrgId) ?? '',
    targetOrgSlug: slugById.get(r.targetOrgId) ?? '',
    context: r.context,
    isHipaaBa: r.isHipaaBa,
    metadata: r.metadata,
    deactivatedAt: r.deactivatedAt != null ? r.deactivatedAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  }
}

function relationshipMatchesFilters(
  r: OrgRelationship,
  contextCodes: number[] | undefined,
  hipaaBaOnly: boolean,
): boolean {
  if (hipaaBaOnly && !r.isHipaaBa) {
    return false
  }
  if (contextCodes != null && contextCodes.length > 0 && !contextCodes.includes(r.context)) {
    return false
  }
  return true
}

export class OrgNetworkService {
  constructor(private readonly dataSource: DataSource) {}

  async getWholeNetwork(query: OrgNetworkQuery): Promise<OrgNetworkResponse> {
    const orgRepo = this.dataSource.getRepository(Org)
    const orgWhere = query.includeDeactivated ? {} : { deactivatedAt: IsNull() }
    const orgs = await orgRepo.find({ where: orgWhere, order: { id: 'ASC' } })

    const relRepo = this.dataSource.getRepository(OrgRelationship)
    const relWhere = query.includeDeactivated ? {} : { deactivatedAt: IsNull() }
    const relRows = await relRepo.find({ where: relWhere, order: { id: 'ASC' } })
    const orgIds = new Set(orgs.map((o) => o.id))
    const slugById = new Map(orgs.map((o) => [o.id, o.slug]))
    const relationships = relRows
      .filter(
        (r) =>
          relationshipMatchesFilters(r, query.contextCodes, query.hipaaBaOnly) &&
          (query.includeDeactivated || (orgIds.has(r.sourceOrgId) && orgIds.has(r.targetOrgId))),
      )
      .map((r) => relToResponse(r, slugById))

    const orgResponses = orgs.map(orgToResponse)
    const accessByOrgSlug = await this.buildAccessOverlay(
      query.perspectiveSlug,
      orgResponses,
      query.includeDeactivated,
    )

    return {
      orgs: orgResponses,
      relationships,
      ...(accessByOrgSlug != null ? { accessByOrgSlug } : {}),
    }
  }

  async getSubgraph(
    focusOrgSlug: string,
    query: OrgNetworkQuery,
  ): Promise<OrgNetworkResponse | null> {
    const orgRepo = this.dataSource.getRepository(Org)
    const focusWhere = query.includeDeactivated
      ? { slug: focusOrgSlug }
      : { slug: focusOrgSlug, deactivatedAt: IsNull() }
    const focusOrg = await orgRepo.findOne({ where: focusWhere })
    if (focusOrg == null) {
      return null
    }

    const depth = Math.min(query.depth, ORG_NETWORK_MAX_DEPTH)
    const relRepo = this.dataSource.getRepository(OrgRelationship)
    const relWhere = query.includeDeactivated ? {} : { deactivatedAt: IsNull() }
    const allRels = await relRepo.find({ where: relWhere, order: { id: 'ASC' } })
    const filteredRels = allRels.filter((r) =>
      relationshipMatchesFilters(r, query.contextCodes, query.hipaaBaOnly),
    )
    const activeOrgIds = query.includeDeactivated
      ? null
      : new Set(
          (
            await orgRepo.find({
              where: { deactivatedAt: IsNull() },
              select: ['id'],
            })
          ).map((o) => o.id),
        )

    const visitedOrgIds = new Set<number>([focusOrg.id])
    const includedRelIds = new Set<number>()
    let frontier = new Set<number>([focusOrg.id])

    for (let d = 0; d < depth && frontier.size > 0; d++) {
      const nextFrontier = new Set<number>()
      for (const rel of filteredRels) {
        for (const orgId of frontier) {
          let neighbor: number | null = null
          if (rel.sourceOrgId === orgId) {
            neighbor = rel.targetOrgId
          } else if (rel.targetOrgId === orgId) {
            neighbor = rel.sourceOrgId
          }
          if (neighbor == null) {
            continue
          }
          if (activeOrgIds != null && !activeOrgIds.has(neighbor)) {
            continue
          }
          includedRelIds.add(rel.id)
          if (!visitedOrgIds.has(neighbor)) {
            visitedOrgIds.add(neighbor)
            nextFrontier.add(neighbor)
          }
        }
      }
      frontier = nextFrontier
    }

    const orgs = await orgRepo.find({
      where: { id: In([...visitedOrgIds]) },
      order: { id: 'ASC' },
    })
    let orgResponses = orgs.map(orgToResponse)
    if (!query.includeDeactivated) {
      orgResponses = orgResponses.filter((o) => o.deactivatedAt == null)
    }

    const returnedOrgIds = new Set(orgResponses.map((o) => o.id))
    const slugById = new Map(orgResponses.map((o) => [o.id, o.slug]))
    const relationships = filteredRels
      .filter(
        (r) =>
          includedRelIds.has(r.id) &&
          returnedOrgIds.has(r.sourceOrgId) &&
          returnedOrgIds.has(r.targetOrgId),
      )
      .map((r) => relToResponse(r, slugById))

    const accessByOrgSlug = await this.buildAccessOverlay(
      query.perspectiveSlug,
      orgResponses,
      query.includeDeactivated,
    )

    return {
      orgs: orgResponses,
      relationships,
      ...(accessByOrgSlug != null ? { accessByOrgSlug } : {}),
    }
  }

  private async buildAccessOverlay(
    perspectiveSlug: string | undefined,
    orgs: OrgResponse[],
    includeDeactivated: boolean,
  ): Promise<Record<string, OrgNetworkAccessEntry> | undefined> {
    if (perspectiveSlug == null || perspectiveSlug === '') {
      return undefined
    }
    const orgRepo = this.dataSource.getRepository(Org)
    const perspectiveOrg = await orgRepo.findOne({
      where: includeDeactivated
        ? { slug: perspectiveSlug }
        : { slug: perspectiveSlug, deactivatedAt: IsNull() },
    })
    if (perspectiveOrg == null) {
      return undefined
    }

    const overlay: Record<string, OrgNetworkAccessEntry> = {}
    const financialTree = await new VcpOrgRollupService(this.dataSource).authorizedFinancialTree(
      perspectiveOrg.id,
      { isAdmin: true },
    )
    for (const target of orgs) {
      if (target.id === perspectiveOrg.id) {
        continue
      }
      const resolved = await resolveMergedOrgAdmission(this.dataSource, {
        sourceOrgId: perspectiveOrg.id,
        targetOrgId: target.id,
        isAdmin: true,
        isPlatformAdmin: false,
        tree: financialTree,
      })
      const entry = resolved.admission
      if (entry == null) {
        continue
      }
      overlay[target.slug] = {
        accessLevel: entry.accessLevel,
        canAccessPhi: entry.canAccessPhi,
      }
    }
    return overlay
  }
}

export function createOrgNetworkService(dataSource: DataSource): OrgNetworkService {
  return new OrgNetworkService(dataSource)
}
