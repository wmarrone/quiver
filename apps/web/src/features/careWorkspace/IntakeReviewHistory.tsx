import type { IntakeReviewWireHistoryEvent, ReferralTransitionAuditValue } from '@quiver/types'
import { formatDateTime } from '@/lib/format'

const EVENT_LABELS: Record<ReferralTransitionAuditValue, string> = {
  hold_recorded: 'Medical referral hold recorded',
  hold_edited: 'Medical referral hold updated',
  removed_entered_in_error: 'Referral hold removed (entered in error)',
  cleared_medical_clearance: 'Medical clearance received',
  cleared_prior_hold: 'Earlier referral hold cleared',
  intake_reviewed: 'Intake marked reviewed',
}

export interface IntakeReviewHistoryProps {
  history: readonly IntakeReviewWireHistoryEvent[]
}

/**
 * Append-only server-stamped intake review & referral hold history (QVR-222 AC 8, AC 15, BH222P-1).
 * Displays display names only (never numeric user IDs), including acting-as attribution when set.
 */
export function IntakeReviewHistory({ history }: IntakeReviewHistoryProps) {
  if (history.length === 0) return null

  return (
    <section
      className="flex flex-col gap-2 border-t pt-4"
      aria-label="Review and hold history"
      data-testid="intake-review-history"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">Review &amp; hold history</h3>
        <span className="text-muted-foreground text-xs">
          Showing most recent {history.length} events · Full record in audit log
        </span>
      </div>
      <ul className="flex flex-col gap-1.5 text-sm">
        {history.map((event, idx) => (
          <li
            key={`${event.eventType}-${event.occurredAt}-${idx}`}
            className="border-border bg-muted/20 flex flex-wrap items-baseline justify-between gap-2 rounded-md border px-3 py-1.5"
          >
            <span className="font-medium">{EVENT_LABELS[event.eventType]}</span>
            <span className="text-muted-foreground text-xs">
              {event.actorDisplayName}
              {event.actingAsDisplayName != null ? ` (acting as ${event.actingAsDisplayName})` : ''}
              {' · '}
              {formatDateTime(event.occurredAt)}
            </span>
          </li>
        ))}
      </ul>
    </section>
  )
}
