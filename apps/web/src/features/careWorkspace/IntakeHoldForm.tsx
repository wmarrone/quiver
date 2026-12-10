import type { FormEvent } from 'react'
import {
  MEDICAL_REFERRAL_REASON_CODES,
  intakeReviewWireSectionSchema,
  resultsOutcomeSectionSchema,
  type IntakeReviewPatchSection,
  type IntakeReviewWireSection,
  type MedicalReferralReasonCode,
} from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { formatDateTime } from '@/lib/format'
import {
  MEDICAL_REFERRAL_REASON_OPTIONS,
  ReferralNoteField,
  ReferralReasonSelect,
} from './ReferralHoldControls'

export function isMedicalReasonCode(value: string | null): value is MedicalReferralReasonCode {
  return value != null && (MEDICAL_REFERRAL_REASON_CODES as readonly string[]).includes(value)
}

export function parseSavedIntakeReview(raw: unknown): IntakeReviewWireSection | null {
  if (raw == null) return null
  const parsed = intakeReviewWireSectionSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

export function parseResultsClearedPriorHold(raw: unknown): boolean {
  if (raw == null) return false
  const parsed = resultsOutcomeSectionSchema.safeParse(raw)
  return parsed.success && parsed.data.medicalClearanceReceived
}

export function medicalReasonLabel(code: MedicalReferralReasonCode): string {
  return MEDICAL_REFERRAL_REASON_OPTIONS.find((opt) => opt.code === code)?.label ?? code
}

export function buildCurrentPatchHold(
  saved: IntakeReviewWireSection | null,
): IntakeReviewPatchSection['hold'] {
  if (saved == null) return { kind: 'none' }
  if (saved.hold.kind === 'held') {
    return { kind: 'held', reasonCode: saved.hold.reasonCode, note: saved.hold.note }
  }
  return { kind: saved.hold.kind }
}

export interface IntakeHoldFormProps {
  idPrefix: string
  heading?: string
  submitLabel: string
  reasonCode: string | null
  note: string
  noteRequired: boolean
  noteMissing: boolean
  saving: boolean
  canSave: boolean
  onReasonChange: (reasonCode: string | null) => void
  onNoteChange: (note: string) => void
  onSubmit: (e: FormEvent) => void
  testId?: string
}

/**
 * Shared form body for recording or updating an Arrow Care Intake referral hold
 * (QVR-222 AC 6, AC 14, AC 26). Uses `ReferralReasonSelect` and `ReferralNoteField`
 * from `ReferralHoldControls.tsx` so reason list and 1000-char cap have one source.
 */
export function IntakeHoldForm({
  idPrefix,
  heading,
  submitLabel,
  reasonCode,
  note,
  noteRequired,
  noteMissing,
  saving,
  canSave,
  onReasonChange,
  onNoteChange,
  onSubmit,
  testId,
}: IntakeHoldFormProps) {
  return (
    <form
      className={
        heading != null ? 'flex flex-col gap-3 rounded-md border p-3' : 'flex flex-col gap-3'
      }
      onSubmit={onSubmit}
      data-testid={testId}
    >
      {heading != null ? <p className="text-sm font-semibold">{heading}</p> : null}
      <ReferralReasonSelect
        id={`${idPrefix}-hold-reason`}
        value={reasonCode}
        disabled={saving}
        onChange={onReasonChange}
        testId="intake-hold-reason-select"
      />
      <ReferralNoteField
        id={`${idPrefix}-hold-note`}
        label="Hold note"
        value={note}
        required={noteRequired}
        disabled={saving}
        missingMessage={
          noteMissing ? 'A note is required when selecting Other medical concern.' : null
        }
        onChange={onNoteChange}
        inputTestId="intake-hold-note"
        counterTestId="intake-hold-note-counter"
      />
      <div className="flex justify-end">
        <Button type="submit" disabled={!canSave} data-testid="intake-save-hold-button">
          {saving ? 'Saving…' : submitLabel}
        </Button>
      </div>
    </form>
  )
}

export function StaffReviewRow(props: {
  review: IntakeReviewWireSection['review']
  saving: boolean
  onMarkReviewed: () => void
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div>
        <h3 className="text-sm font-semibold">Staff review</h3>
        {props.review != null ? (
          <p className="text-muted-foreground text-xs" data-testid="intake-reviewed-stamp">
            Reviewed {formatDateTime(props.review.reviewedAt)} by{' '}
            {props.review.reviewedByDisplayName}
            {props.review.reviewedActingAsDisplayName != null
              ? ` (acting as ${props.review.reviewedActingAsDisplayName})`
              : ''}
          </p>
        ) : (
          <p className="text-muted-foreground text-xs">Not yet marked reviewed.</p>
        )}
      </div>
      <Button
        type="button"
        variant="outline"
        disabled={props.saving}
        onClick={props.onMarkReviewed}
        data-testid="mark-intake-reviewed-button"
      >
        {props.saving ? 'Saving…' : 'Mark intake reviewed'}
      </Button>
    </div>
  )
}
