import { IsNull, Not, type DataSource, type EntityManager } from 'typeorm'
import { RptProviderLocationAssignment } from '../../entities/RptProviderLocationAssignment'

export function assignmentRangesOverlap(
  aStart: string,
  aEnd: string | null,
  bStart: string,
  bEnd: string | null,
): boolean {
  const aLast = aEnd ?? '9999-12-31'
  const bLast = bEnd ?? '9999-12-31'
  return aStart <= bLast && bStart <= aLast
}

export async function findOverlappingAssignment(args: {
  dataSource: DataSource | EntityManager
  orgId: number
  locationId: number
  cdrEhrUserId: number
  effectiveStart: string
  effectiveEnd: string | null
  excludeSlug?: string
}): Promise<RptProviderLocationAssignment | null> {
  const repo = args.dataSource.getRepository(RptProviderLocationAssignment)
  const existing = await repo.find({
    where: {
      orgId: args.orgId,
      locationId: args.locationId,
      cdrEhrUserId: args.cdrEhrUserId,
      deactivatedAt: IsNull(),
      ...(args.excludeSlug != null ? { slug: Not(args.excludeSlug) } : {}),
    },
  })
  return (
    existing.find((row) =>
      assignmentRangesOverlap(
        args.effectiveStart,
        args.effectiveEnd,
        row.effectiveStart,
        row.effectiveEnd,
      ),
    ) ?? null
  )
}
