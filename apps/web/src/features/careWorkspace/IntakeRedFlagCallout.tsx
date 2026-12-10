import {
  evaluateIntakeRedFlags,
  type IntakeRedFlagItem,
  type IntakeVerificationState,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'

export interface IntakeRedFlagCalloutProps {
  answers: Record<string, unknown>
  conceptVerification: Record<string, IntakeVerificationState>
}

function formatFlagBadge(item: IntakeRedFlagItem): string {
  switch (item.status) {
    case 'flagged':
      return item.conceptKey === 'hearing_onset_pattern' ? 'Sudden' : 'Yes'
    case 'unsure':
      return 'Unsure'
    case 'unanswered':
      return 'Unanswered'
    case 'not_available':
    case 'unknown':
      return 'Not available'
    case 'clear':
      return 'No'
  }
}

/**
 * Displays patient-reported medical red flags from the intake snapshot (QVR-222 AC 4, AC 13, AC 21,
 * Flo Fold-in E). Never creates a referral hold automatically and never reads unverified or
 * unrecognized values as clear.
 */
export function IntakeRedFlagCallout({ answers, conceptVerification }: IntakeRedFlagCalloutProps) {
  const result = evaluateIntakeRedFlags(answers, conceptVerification)
  const attentionItems = [...result.flaggedItems, ...result.unsureItems]
  const nonClearOther = [...result.unavailableItems, ...result.unansweredItems]

  if (attentionItems.length === 0 && nonClearOther.length === 0) {
    return (
      <section
        className="border-border bg-muted/20 rounded-md border px-3 py-2 text-sm"
        aria-label="Medical red flags"
        data-testid="intake-red-flag-clear"
      >
        <p className="font-medium">No medical red flags reported on this intake.</p>
      </section>
    )
  }

  return (
    <section
      className="flex flex-col gap-2"
      aria-label="Medical red flags"
      data-testid="intake-red-flag-callout"
    >
      {attentionItems.length > 0 ? (
        <Alert variant="warning" data-testid="intake-red-flag-alert">
          <AlertTitle>Medical red flags reported</AlertTitle>
          <AlertDescription className="flex flex-col gap-2">
            <p className="text-xs">
              Review these intake responses with the patient. Recording a medical referral hold
              below is always a staff decision.
            </p>
            <ul className="flex flex-col gap-1 text-sm">
              {attentionItems.map((item) => (
                <li key={item.conceptKey} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{item.label}</span>
                  <Badge variant="outline">{formatFlagBadge(item)}</Badge>
                </li>
              ))}
            </ul>
          </AlertDescription>
        </Alert>
      ) : null}

      {nonClearOther.length > 0 ? (
        <div
          className="border-border bg-muted/30 flex flex-col gap-1 rounded-md border px-3 py-2 text-sm"
          role="status"
          data-testid="intake-red-flag-unavailable"
        >
          <p className="font-medium">Some red-flag questions need manual check</p>
          <ul className="text-muted-foreground flex flex-col gap-1 text-xs">
            {nonClearOther.map((item) => (
              <li key={item.conceptKey} className="flex flex-wrap items-center gap-2">
                <span>{item.label}</span>
                <Badge variant="secondary">{formatFlagBadge(item)}</Badge>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  )
}
