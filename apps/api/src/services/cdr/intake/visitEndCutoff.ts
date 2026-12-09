import { resolveCivilTimeZone, wallPartsInZone, wallToUtc } from '../../time/civilDate'

export type VisitCutoffInput = {
  readonly endedAt: Date | null
  readonly scheduledEndAt: Date | null
  readonly startedAt: Date | null
  readonly scheduledAt: Date | null
  readonly visitAnchorAt: Date | null
}

/**
 * Resolve the visit-end cutoff instant for selecting an intake snapshot for a
 * historical or same-day visit (FLO221P-4):
 *
 * 1. `visit.endedAt ?? visit.scheduledEndAt` when present.
 * 2. Otherwise end of the visit's local calendar day (`23:59:59.999`) in the
 *    location's civil time zone (or `CIVIL_FALLBACK_TIME_ZONE`).
 */
export function resolveVisitEndCutoff(
  visit: VisitCutoffInput,
  locationTimeZone?: string | null,
): Date | null {
  if (visit.endedAt != null) return visit.endedAt
  if (visit.scheduledEndAt != null) return visit.scheduledEndAt

  const anchor = visit.startedAt ?? visit.scheduledAt ?? visit.visitAnchorAt
  if (anchor == null) return null

  const tz = resolveCivilTimeZone(locationTimeZone)
  const wall = wallPartsInZone(anchor, tz)
  const minute2359 = wallToUtc(wall.year, wall.month, wall.day, 23, 59, tz)
  return new Date(minute2359.getTime() + 59_999)
}

export type SnapshotForVisitSelection = {
  readonly id: string
  readonly sunoSubmissionId: string
  readonly snapshotVersion: number
  readonly submittedAt: Date
  readonly visitId: string | null
}

/**
 * Pick the snapshot shown for a given visit (FLO221P-4):
 *
 * - If any snapshot is explicitly linked to `visitId`: pick the latest linked
 *   version with `submittedAt <= cutoff` (or latest linked version when cutoff
 *   is null); if all linked versions were revised after `cutoff`, fall back to
 *   v1 (lowest `snapshotVersion`) of the linked submission so the explicit link
 *   is never hidden.
 * - Otherwise: pick the latest patient snapshot with `submittedAt <= cutoff`.
 */
export function selectSnapshotForVisit<T extends SnapshotForVisitSelection>(input: {
  readonly snapshots: readonly T[]
  readonly visitId: string
  readonly cutoff: Date | null
}): T | null {
  const { snapshots, visitId, cutoff } = input
  if (snapshots.length === 0) return null

  const byNewest = (a: T, b: T): number => {
    const diff = b.submittedAt.getTime() - a.submittedAt.getTime()
    if (diff !== 0) return diff
    return b.snapshotVersion - a.snapshotVersion
  }

  const explicitlyLinked = snapshots.filter((s) => s.visitId === visitId)
  if (explicitlyLinked.length > 0) {
    if (cutoff == null) {
      return [...explicitlyLinked].sort(byNewest)[0] ?? null
    }
    const atOrBefore = explicitlyLinked
      .filter((s) => s.submittedAt.getTime() <= cutoff.getTime())
      .sort(byNewest)
    if (atOrBefore.length > 0) return atOrBefore[0] ?? null

    // Linked submission was edited after visit end — fall back to v1 of the linked submission.
    const linkedSubIds = new Set(explicitlyLinked.map((s) => s.sunoSubmissionId))
    const v1Candidates = snapshots
      .filter((s) => linkedSubIds.has(s.sunoSubmissionId))
      .sort((a, b) => a.snapshotVersion - b.snapshotVersion)
    return v1Candidates[0] ?? null
  }

  if (cutoff == null) {
    return [...snapshots].sort(byNewest)[0] ?? null
  }
  const eligible = snapshots
    .filter((s) => s.submittedAt.getTime() <= cutoff.getTime())
    .sort(byNewest)
  return eligible[0] ?? null
}
