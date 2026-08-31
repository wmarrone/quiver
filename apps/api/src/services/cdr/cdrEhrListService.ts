import type { DataSource } from 'typeorm'
import type {
  CdrEhrListManagedCarePlanRow,
  CdrEhrListReferralSourceRow,
  CdrEhrListsResponse,
  CdrEhrListTagRow,
} from '@quiver/types'
import { CdrManagedCarePlan } from '../../entities/CdrManagedCarePlan'
import { CdrReferralSource } from '../../entities/CdrReferralSource'
import { CdrTag } from '../../entities/CdrTag'

function isoOrNull(d: Date | null): string | null {
  return d != null ? d.toISOString() : null
}

function cmpStr(a: string | null | undefined, b: string | null | undefined): number {
  return (a ?? '').localeCompare(b ?? '', 'en')
}

function tagToRow(tag: CdrTag): CdrEhrListTagRow {
  return {
    slug: tag.slug,
    name: tag.name,
    ehrId: tag.ehrId,
    color: tag.color,
    tooltip: tag.tooltip,
    tagType: tag.tagType,
    verified: tag.verified,
    deactivatedAt: isoOrNull(tag.deactivatedAt),
  }
}

function planToRow(plan: CdrManagedCarePlan): CdrEhrListManagedCarePlanRow {
  return {
    slug: plan.slug,
    name: plan.name,
    ehrId: plan.ehrId,
    managedCareProviderEhrId: plan.managedCareProviderEhrId,
    managedCareProviderName: plan.managedCareProviderName,
    deactivatedAt: isoOrNull(plan.deactivatedAt),
  }
}

function sortTags(rows: CdrTag[]): CdrEhrListTagRow[] {
  return [...rows]
    .sort((a, b) => cmpStr(a.tagType, b.tagType) || cmpStr(a.name, b.name) || cmpStr(a.slug, b.slug))
    .map(tagToRow)
}

function sortPlans(rows: CdrManagedCarePlan[]): CdrEhrListManagedCarePlanRow[] {
  return [...rows]
    .sort(
      (a, b) =>
        cmpStr(a.managedCareProviderName, b.managedCareProviderName) ||
        cmpStr(a.name, b.name) ||
        cmpStr(a.slug, b.slug),
    )
    .map(planToRow)
}

/** Exported for the parent-then-child order test (must not be global name sort). */
export function sortReferralsParentThenChild(
  rows: CdrReferralSource[],
): CdrEhrListReferralSourceRow[] {
  const byEhrId = new Map<string, CdrReferralSource>()
  for (const row of rows) {
    if (row.ehrId != null && row.ehrId.length > 0) {
      byEhrId.set(row.ehrId, row)
    }
  }

  const childrenByParent = new Map<string, CdrReferralSource[]>()
  const roots: CdrReferralSource[] = []
  for (const row of rows) {
    const parentId = row.parentEhrId
    if (parentId != null && parentId.length > 0 && byEhrId.has(parentId)) {
      const kids = childrenByParent.get(parentId) ?? []
      kids.push(row)
      childrenByParent.set(parentId, kids)
    } else {
      roots.push(row)
    }
  }

  const byNameSlug = (a: CdrReferralSource, b: CdrReferralSource) =>
    cmpStr(a.name, b.name) || cmpStr(a.slug, b.slug)
  roots.sort(byNameSlug)
  for (const kids of childrenByParent.values()) {
    kids.sort(byNameSlug)
  }

  const emitted = new Set<string>()
  const out: CdrEhrListReferralSourceRow[] = []

  function emit(row: CdrReferralSource): void {
    const key = row.ehrId ?? row.slug
    if (emitted.has(key)) {
      return
    }
    emitted.add(key)
    const parent = row.parentEhrId != null ? byEhrId.get(row.parentEhrId) : undefined
    out.push({
      slug: row.slug,
      name: row.name,
      ehrId: row.ehrId,
      parentEhrId: row.parentEhrId,
      parentName: parent?.name ?? null,
      deactivatedAt: isoOrNull(row.deactivatedAt),
    })
    const kids = row.ehrId != null ? (childrenByParent.get(row.ehrId) ?? []) : []
    for (const kid of kids) {
      emit(kid)
    }
  }

  for (const root of roots) {
    emit(root)
  }
  for (const row of rows) {
    emit(row)
  }
  return out
}

export class CdrEhrListService {
  constructor(private readonly dataSource: DataSource) {}

  async listForOrg(orgId: number): Promise<CdrEhrListsResponse> {
    const [tags, plans, referrals] = await Promise.all([
      this.dataSource.getRepository(CdrTag).find({ where: { orgId } }),
      this.dataSource.getRepository(CdrManagedCarePlan).find({ where: { orgId } }),
      this.dataSource.getRepository(CdrReferralSource).find({ where: { orgId } }),
    ])
    return {
      tags: sortTags(tags),
      managedCarePlans: sortPlans(plans),
      referralSources: sortReferralsParentThenChild(referrals),
    }
  }
}

export function createCdrEhrListService(dataSource: DataSource): CdrEhrListService {
  return new CdrEhrListService(dataSource)
}
