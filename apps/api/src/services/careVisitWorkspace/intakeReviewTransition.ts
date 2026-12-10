import {
  extractResultsOutcomeStatus,
  INTAKE_REVIEW_HISTORY_MAX_EVENTS,
  intakeReviewPatchSectionSchema,
  intakeReviewStoredSectionSchema,
  type IntakeReviewPatchSection,
  type IntakeReviewStoredHistoryEvent,
  type IntakeReviewStoredSection,
  type ReferralTransitionAuditValue,
} from '@quiver/types'
import { FALLBACK_ACTOR_DISPLAY_NAME } from './actorDisplayNames'
import {
  checkClearanceActorPermission,
  checkEnteredInErrorLock,
  rejectMissingRemovalReason,
} from './referralRemovalRules'
import {
  formatReferralTransitionAudit,
  type SectionTransitionContext,
  type SectionTransitionDecision,
} from './sectionTransitionRegistry'

type Rejection = Extract<SectionTransitionDecision, { kind: 'rejected' }>

function reject(status: 400 | 403, code: Rejection['code'], message: string): Rejection {
  return { kind: 'rejected', status, code, message }
}

async function verifyEchoedHistory(
  prevHistory: readonly IntakeReviewStoredHistoryEvent[],
  incomingHistory: NonNullable<IntakeReviewPatchSection['history']>,
  ctx: SectionTransitionContext,
): Promise<Rejection | null> {
  if (incomingHistory.length !== prevHistory.length) {
    return reject(
      400,
      'HISTORY_APPEND_ONLY_VIOLATION',
      'Intake review history is append-only and earlier events cannot be dropped or modified.',
    )
  }
  const hasDisplayCheck = incomingHistory.some((evt) => evt.actorDisplayName !== undefined)
  const names =
    hasDisplayCheck && ctx.resolveActorDisplayNames != null
      ? await ctx.resolveActorDisplayNames(prevHistory.map((e) => e.actorUserId))
      : null

  for (let i = 0; i < prevHistory.length; i += 1) {
    const prevEvt = prevHistory[i]!
    const inEvt = incomingHistory[i]!
    if (inEvt.eventType !== prevEvt.eventType || inEvt.occurredAt !== prevEvt.occurredAt) {
      return reject(
        400,
        'HISTORY_APPEND_ONLY_VIOLATION',
        'Intake review history is append-only and earlier events cannot be dropped or modified.',
      )
    }
    if (inEvt.actorDisplayName !== undefined && names != null) {
      const expectedName = names.get(prevEvt.actorUserId) ?? FALLBACK_ACTOR_DISPLAY_NAME
      if (inEvt.actorDisplayName !== expectedName) {
        return reject(
          400,
          'HISTORY_APPEND_ONLY_VIOLATION',
          'Intake review history is append-only and earlier events cannot be dropped or modified.',
        )
      }
    }
  }
  return null
}

async function resolveActiveUnclaimedPriorHoldSlug(
  ctx: SectionTransitionContext,
): Promise<string | null> {
  const resultsAlreadyCleared =
    ctx.otherSectionsRaw?.resultsOutcome != null &&
    extractResultsOutcomeStatus(ctx.otherSectionsRaw.resultsOutcome).referralHoldCleared === true
  if (resultsAlreadyCleared) return null
  return ctx.getActivePriorHoldVisitSlug()
}

interface HoldTransitionOutput {
  readonly nextHold: IntakeReviewStoredSection['hold']
  readonly transitions: ReferralTransitionAuditValue[]
  readonly clearedPriorHoldVisitSlug?: string
}

async function evaluateHoldTransition(
  prevHold: IntakeReviewStoredSection['hold'],
  incoming: IntakeReviewPatchSection,
  ctx: SectionTransitionContext,
): Promise<{ ok: true; value: HoldTransitionOutput } | { ok: false; rejection: Rejection }> {
  const { actor, nowIso, clearancePolicyMode } = ctx
  const nextInput = incoming.hold

  if (prevHold.kind === 'none') {
    if (nextInput.kind === 'none') {
      return { ok: true, value: { nextHold: { kind: 'none' }, transitions: [] } }
    }
    if (nextInput.kind === 'held') {
      return {
        ok: true,
        value: {
          nextHold: {
            kind: 'held',
            reasonCode: nextInput.reasonCode,
            note: nextInput.note,
            recordedAt: nowIso,
            recordedByUserId: actor.homeUserId,
            recordedActingAsUserId: actor.actingAsUserId,
            updatedAt: nowIso,
            updatedByUserId: actor.homeUserId,
            updatedActingAsUserId: actor.actingAsUserId,
          },
          transitions: ['hold_recorded'],
        },
      }
    }
    if (nextInput.kind === 'cleared') {
      const priorHoldSlug = await resolveActiveUnclaimedPriorHoldSlug(ctx)
      if (priorHoldSlug == null) {
        return {
          ok: false,
          rejection: reject(
            400,
            'NO_ACTIVE_HOLD_TO_CLEAR',
            'There is no active referral hold to clear.',
          ),
        }
      }
      const forbidden = checkClearanceActorPermission(actor, clearancePolicyMode)
      if (forbidden != null) return { ok: false, rejection: forbidden }
      return {
        ok: true,
        value: {
          nextHold: {
            kind: 'cleared',
            clearedSource: 'prior_visit_hold',
            clearedPriorHoldVisitSlug: priorHoldSlug,
            clearedAt: nowIso,
            clearedByUserId: actor.homeUserId,
            clearedActingAsUserId: actor.actingAsUserId,
          },
          transitions: ['cleared_prior_hold'],
          clearedPriorHoldVisitSlug: priorHoldSlug,
        },
      }
    }
    return {
      ok: false,
      rejection: reject(400, 'INVALID_HOLD_TRANSITION', 'Invalid intake referral hold transition.'),
    }
  }

  if (prevHold.kind === 'held') {
    if (nextInput.kind === 'held') {
      const changed =
        nextInput.reasonCode !== prevHold.reasonCode || nextInput.note !== prevHold.note
      if (!changed) {
        return { ok: true, value: { nextHold: prevHold, transitions: [] } }
      }
      return {
        ok: true,
        value: {
          nextHold: {
            ...prevHold,
            reasonCode: nextInput.reasonCode,
            note: nextInput.note,
            updatedAt: nowIso,
            updatedByUserId: actor.homeUserId,
            updatedActingAsUserId: actor.actingAsUserId,
          },
          transitions: ['hold_edited'],
        },
      }
    }
    if (nextInput.kind === 'none') {
      return { ok: false, rejection: rejectMissingRemovalReason() }
    }
    if (nextInput.kind === 'removed_in_error') {
      const forbidden = checkClearanceActorPermission(actor, clearancePolicyMode)
      if (forbidden != null) return { ok: false, rejection: forbidden }
      const locked = await checkEnteredInErrorLock(ctx.getHasLaterVisitTakenPlace)
      if (locked != null) return { ok: false, rejection: locked }
      return {
        ok: true,
        value: {
          nextHold: {
            kind: 'removed_in_error',
            removedAt: nowIso,
            removedByUserId: actor.homeUserId,
            removedActingAsUserId: actor.actingAsUserId,
          },
          transitions: ['removed_entered_in_error'],
        },
      }
    }
    // nextInput.kind === 'cleared' (T4 / X3)
    const forbidden = checkClearanceActorPermission(actor, clearancePolicyMode)
    if (forbidden != null) return { ok: false, rejection: forbidden }
    const priorHoldSlug = await resolveActiveUnclaimedPriorHoldSlug(ctx)
    const transitions: ReferralTransitionAuditValue[] =
      priorHoldSlug != null
        ? ['cleared_medical_clearance', 'cleared_prior_hold']
        : ['cleared_medical_clearance']
    return {
      ok: true,
      value: {
        nextHold: {
          kind: 'cleared',
          clearedSource: priorHoldSlug != null ? 'both' : 'this_visit_hold',
          clearedPriorHoldVisitSlug: priorHoldSlug,
          clearedAt: nowIso,
          clearedByUserId: actor.homeUserId,
          clearedActingAsUserId: actor.actingAsUserId,
        },
        transitions,
        ...(priorHoldSlug != null ? { clearedPriorHoldVisitSlug: priorHoldSlug } : {}),
      },
    }
  }

  // prevHold.kind === 'cleared' or 'removed_in_error'
  if (nextInput.kind === 'held') {
    return {
      ok: true,
      value: {
        nextHold: {
          kind: 'held',
          reasonCode: nextInput.reasonCode,
          note: nextInput.note,
          recordedAt: nowIso,
          recordedByUserId: actor.homeUserId,
          recordedActingAsUserId: actor.actingAsUserId,
          updatedAt: nowIso,
          updatedByUserId: actor.homeUserId,
          updatedActingAsUserId: actor.actingAsUserId,
        },
        transitions: ['hold_recorded'],
      },
    }
  }
  if (nextInput.kind === prevHold.kind && incoming.markReviewed === true) {
    return { ok: true, value: { nextHold: prevHold, transitions: [] } }
  }
  if (prevHold.kind === 'removed_in_error' && nextInput.kind === 'cleared') {
    const priorHoldSlug = await resolveActiveUnclaimedPriorHoldSlug(ctx)
    if (priorHoldSlug == null) {
      return {
        ok: false,
        rejection: reject(
          400,
          'NO_ACTIVE_HOLD_TO_CLEAR',
          'There is no active referral hold to clear.',
        ),
      }
    }
    const forbidden = checkClearanceActorPermission(actor, clearancePolicyMode)
    if (forbidden != null) return { ok: false, rejection: forbidden }
    return {
      ok: true,
      value: {
        nextHold: {
          kind: 'cleared',
          clearedSource: 'prior_visit_hold',
          clearedPriorHoldVisitSlug: priorHoldSlug,
          clearedAt: nowIso,
          clearedByUserId: actor.homeUserId,
          clearedActingAsUserId: actor.actingAsUserId,
        },
        transitions: ['cleared_prior_hold'],
        clearedPriorHoldVisitSlug: priorHoldSlug,
      },
    }
  }
  if (nextInput.kind === 'cleared') {
    return {
      ok: false,
      rejection: reject(
        400,
        'NO_ACTIVE_HOLD_TO_CLEAR',
        'There is no active referral hold to clear.',
      ),
    }
  }
  return {
    ok: false,
    rejection: reject(400, 'INVALID_HOLD_TRANSITION', 'Invalid intake referral hold transition.'),
  }
}

async function evaluateReviewStamp(
  prevReview: IntakeReviewStoredSection['review'],
  incoming: IntakeReviewPatchSection,
  ctx: SectionTransitionContext,
): Promise<
  | { ok: true; nextReview: IntakeReviewStoredSection['review']; stamped: boolean }
  | { ok: false; rejection: Rejection }
> {
  if (incoming.markReviewed !== true) {
    return { ok: true, nextReview: prevReview, stamped: false }
  }
  const snapshotSlug = incoming.review?.snapshotSlug ?? null
  const snapshotVersion = incoming.review?.snapshotVersion ?? null
  if ((snapshotSlug == null) !== (snapshotVersion == null)) {
    return {
      ok: false,
      rejection: reject(400, 'INVALID_INTAKE_SNAPSHOT', 'Invalid intake snapshot reference.'),
    }
  }
  if (snapshotSlug != null && snapshotVersion != null) {
    const owned =
      ctx.verifyPatientIntakeSnapshot != null
        ? await ctx.verifyPatientIntakeSnapshot(snapshotSlug, snapshotVersion)
        : false
    if (!owned) {
      return {
        ok: false,
        rejection: reject(400, 'INVALID_INTAKE_SNAPSHOT', 'Invalid intake snapshot reference.'),
      }
    }
  }
  return {
    ok: true,
    stamped: true,
    nextReview: {
      snapshotSlug,
      snapshotVersion,
      reviewedAt: ctx.nowIso,
      reviewedByUserId: ctx.actor.homeUserId,
      reviewedActingAsUserId: ctx.actor.actingAsUserId,
    },
  }
}

/**
 * Atomic in-transaction transition validator for `intakeReview` (QVR-222 Section 4a:
 * T1–T10, X1–X4, BH222S-1..8, BH222P-1..5).
 */
export async function validateIntakeReviewTransition(
  ctx: SectionTransitionContext,
): Promise<SectionTransitionDecision> {
  let prev: IntakeReviewStoredSection | null = null
  if (ctx.previousRaw != null) {
    const parsedPrev = intakeReviewStoredSectionSchema.safeParse(ctx.previousRaw)
    if (!parsedPrev.success) {
      return reject(
        400,
        'SECTION_UNREADABLE',
        'The saved intake review section cannot be read. Contact an operator to repair this section before saving.',
      )
    }
    prev = parsedPrev.data
  }

  const parsedNext = intakeReviewPatchSectionSchema.safeParse(ctx.nextPayload)
  if (!parsedNext.success) {
    return reject(
      400,
      'INVALID_SECTION_PAYLOAD',
      parsedNext.error.issues[0]?.message ?? 'Invalid intake review payload.',
    )
  }
  const incoming = parsedNext.data
  const prevHistory = prev?.history ?? []

  if (incoming.history !== undefined) {
    const historyRejection = await verifyEchoedHistory(prevHistory, incoming.history, ctx)
    if (historyRejection != null) return historyRejection
  }

  const holdResult = await evaluateHoldTransition(prev?.hold ?? { kind: 'none' }, incoming, ctx)
  if (!holdResult.ok) return holdResult.rejection

  const reviewResult = await evaluateReviewStamp(prev?.review ?? null, incoming, ctx)
  if (!reviewResult.ok) return reviewResult.rejection

  const transitions: ReferralTransitionAuditValue[] = [...holdResult.value.transitions]
  if (reviewResult.stamped) {
    transitions.push('intake_reviewed')
  }

  const appendedEvents: IntakeReviewStoredHistoryEvent[] = transitions
    .map((eventType) => ({
      eventType,
      occurredAt: ctx.nowIso,
      actorUserId: ctx.actor.homeUserId,
      actingAsUserId: ctx.actor.actingAsUserId,
    }))
    .reverse()

  const nextHistory = [...appendedEvents, ...prevHistory].slice(0, INTAKE_REVIEW_HISTORY_MAX_EVENTS)

  const payloadToStore: IntakeReviewStoredSection = {
    schemaVersion: 1,
    hold: holdResult.value.nextHold,
    review: reviewResult.nextReview,
    history: nextHistory,
  }

  const referralTransition = formatReferralTransitionAudit(transitions)
  return {
    kind: 'ok',
    payloadToStore,
    ...(referralTransition != null ? { referralTransition } : {}),
    ...(holdResult.value.clearedPriorHoldVisitSlug != null
      ? { clearedPriorHoldVisitSlug: holdResult.value.clearedPriorHoldVisitSlug }
      : {}),
  }
}
