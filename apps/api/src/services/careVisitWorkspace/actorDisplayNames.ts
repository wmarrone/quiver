import type {
  IntakeReviewStoredSection,
  IntakeReviewWireHistoryEvent,
  IntakeReviewWireSection,
} from '@quiver/types'
import { In, type DataSource, type EntityManager } from 'typeorm'
import { User } from '../../entities/User'

export const FALLBACK_ACTOR_DISPLAY_NAME = 'Staff member'

function formatUserDisplayName(user: {
  firstName: string | null
  lastName: string | null
}): string {
  const full = [user.firstName, user.lastName]
    .map((part) => (part != null ? part.trim() : ''))
    .filter((part) => part.length > 0)
    .join(' ')
  return full.length > 0 ? full : FALLBACK_ACTOR_DISPLAY_NAME
}

/**
 * Resolves staff display names from the `user` PK (`id`) in one batched query (QVR-222 §3.2).
 * Missing, blank, or deactivated users fall back gracefully to `FALLBACK_ACTOR_DISPLAY_NAME`
 * without failing GET or exposing numeric IDs.
 */
export async function resolveActorDisplayNamesWithManager(
  em: EntityManager,
  userIds: readonly number[],
): Promise<Map<number, string>> {
  const uniqueIds = [...new Set(userIds.filter((id) => Number.isInteger(id) && id > 0))]
  const map = new Map<number, string>()
  if (uniqueIds.length === 0) return map

  const users = await em.getRepository(User).find({
    where: { id: In(uniqueIds) },
    select: { id: true, firstName: true, lastName: true },
  })
  for (const user of users) {
    map.set(user.id, formatUserDisplayName(user))
  }
  return map
}

export async function resolveActorDisplayNames(
  dataSource: DataSource,
  userIds: readonly number[],
): Promise<Map<number, string>> {
  return resolveActorDisplayNamesWithManager(dataSource.manager, userIds)
}

export function collectIntakeReviewActorIds(stored: IntakeReviewStoredSection): number[] {
  const ids: number[] = []
  const push = (id: number | null | undefined) => {
    if (typeof id === 'number' && Number.isInteger(id) && id > 0) ids.push(id)
  }
  if (stored.hold.kind === 'held') {
    push(stored.hold.recordedByUserId)
    push(stored.hold.recordedActingAsUserId)
    push(stored.hold.updatedByUserId)
    push(stored.hold.updatedActingAsUserId)
  } else if (stored.hold.kind === 'cleared') {
    push(stored.hold.clearedByUserId)
    push(stored.hold.clearedActingAsUserId)
  } else if (stored.hold.kind === 'removed_in_error') {
    push(stored.hold.removedByUserId)
    push(stored.hold.removedActingAsUserId)
  }
  if (stored.review != null) {
    push(stored.review.reviewedByUserId)
    push(stored.review.reviewedActingAsUserId)
  }
  for (const evt of stored.history) {
    push(evt.actorUserId)
    push(evt.actingAsUserId)
  }
  return ids
}

function lookupName(map: ReadonlyMap<number, string>, userId: number): string {
  return map.get(userId) ?? FALLBACK_ACTOR_DISPLAY_NAME
}

function lookupNullableName(
  map: ReadonlyMap<number, string>,
  userId: number | null,
): string | null {
  return userId == null ? null : lookupName(map, userId)
}

/**
 * Hydrates a stored `intakeReview` row into its wire DTO, resolving both real and acted-as
 * display names and stripping every numeric user ID (BH222P-1, BH222P-5, AGENTS.md #1).
 */
export function hydrateIntakeReviewForWire(
  stored: IntakeReviewStoredSection,
  names: ReadonlyMap<number, string>,
): IntakeReviewWireSection {
  const hold: IntakeReviewWireSection['hold'] =
    stored.hold.kind === 'none'
      ? { kind: 'none' }
      : stored.hold.kind === 'held'
        ? {
            kind: 'held',
            reasonCode: stored.hold.reasonCode,
            note: stored.hold.note,
            recordedAt: stored.hold.recordedAt,
            recordedByDisplayName: lookupName(names, stored.hold.recordedByUserId),
            recordedActingAsDisplayName: lookupNullableName(
              names,
              stored.hold.recordedActingAsUserId,
            ),
            updatedAt: stored.hold.updatedAt,
            updatedByDisplayName: lookupName(names, stored.hold.updatedByUserId),
            updatedActingAsDisplayName: lookupNullableName(
              names,
              stored.hold.updatedActingAsUserId,
            ),
          }
        : stored.hold.kind === 'cleared'
          ? {
              kind: 'cleared',
              clearedSource: stored.hold.clearedSource,
              clearedPriorHoldVisitSlug: stored.hold.clearedPriorHoldVisitSlug,
              clearedAt: stored.hold.clearedAt,
              clearedByDisplayName: lookupName(names, stored.hold.clearedByUserId),
              clearedActingAsDisplayName: lookupNullableName(
                names,
                stored.hold.clearedActingAsUserId,
              ),
            }
          : {
              kind: 'removed_in_error',
              removedAt: stored.hold.removedAt,
              removedByDisplayName: lookupName(names, stored.hold.removedByUserId),
              removedActingAsDisplayName: lookupNullableName(
                names,
                stored.hold.removedActingAsUserId,
              ),
            }

  const review: IntakeReviewWireSection['review'] =
    stored.review == null
      ? null
      : {
          snapshotSlug: stored.review.snapshotSlug,
          snapshotVersion: stored.review.snapshotVersion,
          reviewedAt: stored.review.reviewedAt,
          reviewedByDisplayName: lookupName(names, stored.review.reviewedByUserId),
          reviewedActingAsDisplayName: lookupNullableName(
            names,
            stored.review.reviewedActingAsUserId,
          ),
        }

  const history: IntakeReviewWireHistoryEvent[] = stored.history.map((evt) => ({
    eventType: evt.eventType,
    occurredAt: evt.occurredAt,
    actorDisplayName: lookupName(names, evt.actorUserId),
    actingAsDisplayName: lookupNullableName(names, evt.actingAsUserId),
  }))

  return {
    schemaVersion: stored.schemaVersion,
    hold,
    review,
    history,
  }
}
