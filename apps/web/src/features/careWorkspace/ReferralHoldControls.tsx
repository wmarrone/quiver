import {
  RESULTS_OUTCOME_REASONS_BY_OUTCOME,
  RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS,
  type ReferralRemovedReason,
} from '@quiver/types'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { formatDate } from '@/lib/format'

/**
 * Single shared source of truth for Arrow Care referral hold & removal controls
 * shared by the Intake step (QVR-222) and the Results step (QVR-224).
 *
 * Keeps one copy of the removal prompt, entered-in-error/clearance labels,
 * carried-hold clearance label formatter, closed referral reason list, and
 * 1000-character note control (AC 26).
 */
export const REFERRAL_REMOVAL_PROMPT_LEGEND = 'Why is the referral being removed?'
export const REFERRAL_REMOVAL_ENTERED_IN_ERROR_LABEL = 'Referral entered in error'
export const REFERRAL_REMOVAL_CLEARANCE_RECEIVED_LABEL = 'Medical clearance received'

export const REFERRAL_CONTROL_SELECT_CLS =
  'border-input bg-background ring-offset-background focus-visible:ring-ring shadow-xs flex h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2'

export const MEDICAL_REFERRAL_REASON_OPTIONS = RESULTS_OUTCOME_REASONS_BY_OUTCOME.medicalReferral

export function formatPriorHoldClearanceLabel(visitDate: string | null | undefined): string {
  if (visitDate != null && visitDate.length > 0) {
    return `Medical clearance received for the referral on ${formatDate(visitDate)}`
  }
  return REFERRAL_REMOVAL_CLEARANCE_RECEIVED_LABEL
}

export interface ReferralRemovalFieldsetProps {
  idPrefix: string
  hasLaterVisitTakenPlace: boolean
  removalChoice: ReferralRemovedReason | null
  saving: boolean
  canClearReferralHold?: boolean
  onSelect: (reason: ReferralRemovedReason) => void
}

export function ReferralRemovalFieldset({
  idPrefix,
  hasLaterVisitTakenPlace,
  removalChoice,
  saving,
  canClearReferralHold = true,
  onSelect,
}: ReferralRemovalFieldsetProps) {
  const disabled = saving || !canClearReferralHold
  return (
    <fieldset
      className="border-warning-border bg-warning-tint/40 flex flex-col gap-2 rounded-md border p-3"
      data-testid="referral-removal-prompt"
    >
      <legend className="px-1 text-sm font-medium">{REFERRAL_REMOVAL_PROMPT_LEGEND}</legend>
      {!canClearReferralHold ? (
        <p className="text-muted-foreground text-xs" data-testid="referral-clearance-restricted">
          You do not have permission to clear a referral hold or mark one entered in error.
        </p>
      ) : null}
      {!hasLaterVisitTakenPlace ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name={`${idPrefix}-removal-reason`}
            value="entered_in_error"
            checked={removalChoice === 'entered_in_error'}
            onChange={() => onSelect('entered_in_error')}
            disabled={disabled}
          />
          <span>{REFERRAL_REMOVAL_ENTERED_IN_ERROR_LABEL}</span>
        </label>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name={`${idPrefix}-removal-reason`}
          value="clearance_received"
          checked={removalChoice === 'clearance_received'}
          onChange={() => onSelect('clearance_received')}
          disabled={disabled}
        />
        <span>{REFERRAL_REMOVAL_CLEARANCE_RECEIVED_LABEL}</span>
      </label>
    </fieldset>
  )
}

export interface ReferralReasonSelectProps {
  id: string
  label?: string
  value: string | null
  disabled: boolean
  onChange: (reasonCode: string | null) => void
  testId?: string
}

export function ReferralReasonSelect({
  id,
  label = 'Reason',
  value,
  disabled,
  onChange,
  testId = 'referral-reason-select',
}: ReferralReasonSelectProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        className={REFERRAL_CONTROL_SELECT_CLS}
        value={value ?? ''}
        onChange={(e) => onChange(e.target.value || null)}
        disabled={disabled}
        data-testid={testId}
      >
        <option value="">Select a reason…</option>
        {MEDICAL_REFERRAL_REASON_OPTIONS.map((opt) => (
          <option key={opt.code} value={opt.code}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  )
}

export interface ReferralNoteFieldProps {
  id: string
  label: string
  value: string
  required: boolean
  disabled: boolean
  missingMessage?: string | null
  onChange: (value: string) => void
  inputTestId?: string
  counterTestId?: string
}

export function ReferralNoteField({
  id,
  label,
  value,
  required,
  disabled,
  missingMessage,
  onChange,
  inputTestId = 'referral-note-input',
  counterTestId = 'referral-note-counter',
}: ReferralNoteFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <Label htmlFor={id}>
          {label}
          {required ? ' (required)' : ' (optional)'}
        </Label>
        <span className="text-muted-foreground text-xs" data-testid={counterTestId}>
          {value.length} / {RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS}
        </span>
      </div>
      <Textarea
        id={id}
        value={value}
        maxLength={RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS}
        rows={3}
        onChange={(e) => onChange(e.target.value)}
        disabled={disabled}
        aria-required={required}
        data-testid={inputTestId}
      />
      {missingMessage != null ? (
        <p className="text-destructive text-xs" role="alert">
          {missingMessage}
        </p>
      ) : null}
    </div>
  )
}
