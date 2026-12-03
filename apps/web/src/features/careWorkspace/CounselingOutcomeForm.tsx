import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { ApiError } from '@quiver/api-client'
import {
  RESULTS_COUNSELING_OUTCOMES,
  RESULTS_OUTCOME_REASONS_BY_OUTCOME,
  RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS,
  reasonCodeRequiresSummaryNote,
  resultsOutcomeSectionSchema,
  type CareVisitWorkspaceResponse,
  type ReferralRemovedReason,
  type ResultsCounselingOutcome,
  type ResultsOutcomeSection,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { formatDate } from '@/lib/format'

const OUTCOME_LABELS: Record<ResultsCounselingOutcome, string> = {
  proceedsToRecommendation: 'Proceeds to recommendation',
  deferred: 'Deferred',
  declined: 'Declined',
  medicalReferral: 'Medical referral',
  noAidsRecommended: 'No aids recommended',
}

export interface CounselingOutcomeFormProps {
  workspace: CareVisitWorkspaceResponse
  saving: boolean
  onSaveSection: (payload: ResultsOutcomeSection) => Promise<void>
}

function parseSavedOutcome(raw: unknown): ResultsOutcomeSection | null {
  if (raw == null) return null
  const parsed = resultsOutcomeSectionSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

function buildPayload(args: {
  outcome: ResultsCounselingOutcome
  reasonCode: string | null
  summaryNote: string
  medicalClearanceReceived: boolean
  isRemovingSavedReferral: boolean
  removalChoice: ReferralRemovedReason | null
  savedReferralRemovedReason: ReferralRemovedReason | null
}): ResultsOutcomeSection | null {
  const trimmedNote = args.summaryNote.trim()
  const noteOrNull = trimmedNote.length > 0 ? trimmedNote : null
  const referralRemovedReason: ReferralRemovedReason | null =
    args.outcome === 'medicalReferral'
      ? null
      : args.isRemovingSavedReferral
        ? args.removalChoice
        : args.savedReferralRemovedReason
  const medicalClearanceReceived =
    args.outcome === 'medicalReferral' || args.isRemovingSavedReferral
      ? false
      : args.medicalClearanceReceived

  const candidate = {
    schemaVersion: 1 as const,
    outcome: args.outcome,
    reasonCode: args.outcome === 'proceedsToRecommendation' ? null : args.reasonCode,
    summaryNote: noteOrNull,
    medicalClearanceReceived,
    referralRemovedReason,
  }
  const parsed = resultsOutcomeSectionSchema.safeParse(candidate)
  return parsed.success ? parsed.data : null
}

const SELECT_CLS =
  'border-input bg-background ring-offset-background focus-visible:ring-ring shadow-xs flex h-9 w-full rounded-md border px-3 py-1 text-sm focus-visible:outline-none focus-visible:ring-2'

function ReferralRemovalFieldset(props: {
  idPrefix: string
  hasLaterVisitTakenPlace: boolean
  removalChoice: ReferralRemovedReason | null
  saving: boolean
  onSelect: (reason: ReferralRemovedReason) => void
}) {
  return (
    <fieldset
      className="border-warning-border bg-warning-tint/40 flex flex-col gap-2 rounded-md border p-3"
      data-testid="referral-removal-prompt"
    >
      <legend className="px-1 text-sm font-medium">Why is the referral being removed?</legend>
      {!props.hasLaterVisitTakenPlace ? (
        <label className="flex items-center gap-2 text-sm">
          <input
            type="radio"
            name={`${props.idPrefix}-removal-reason`}
            value="entered_in_error"
            checked={props.removalChoice === 'entered_in_error'}
            onChange={() => props.onSelect('entered_in_error')}
            disabled={props.saving}
          />
          <span>Referral entered in error</span>
        </label>
      ) : null}
      <label className="flex items-center gap-2 text-sm">
        <input
          type="radio"
          name={`${props.idPrefix}-removal-reason`}
          value="clearance_received"
          checked={props.removalChoice === 'clearance_received'}
          onChange={() => props.onSelect('clearance_received')}
          disabled={props.saving}
        />
        <span>Medical clearance received</span>
      </label>
    </fieldset>
  )
}

/**
 * Single writer for the Arrow Care `resultsOutcome` workspace section (QVR-224).
 * Implements FLO224P-1 closed reason lists, FLO224P-6 carried-forward clearance checkbox,
 * FLO224P-7 / FLO224P-7a referral removal prompt and same-day/past later-visit lock, and
 * Bob d8047d9a #1 marker persistence across subsequent note edits.
 */
export function CounselingOutcomeForm({
  workspace,
  saving,
  onSaveSection,
}: CounselingOutcomeFormProps) {
  const idPrefix = useId()
  const envelope = workspace.sections.resultsOutcome
  const saved = useMemo(() => parseSavedOutcome(envelope.data), [envelope.data])

  const [outcome, setOutcome] = useState<ResultsCounselingOutcome | ''>(saved?.outcome ?? '')
  const [reasonCode, setReasonCode] = useState<string | null>(saved?.reasonCode ?? null)
  const [summaryNote, setSummaryNote] = useState<string>(saved?.summaryNote ?? '')
  const [medicalClearanceReceived, setMedicalClearanceReceived] = useState<boolean>(
    saved?.medicalClearanceReceived ?? false,
  )
  const [removalChoice, setRemovalChoice] = useState<ReferralRemovedReason | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    setOutcome(saved?.outcome ?? '')
    setReasonCode(saved?.reasonCode ?? null)
    setSummaryNote(saved?.summaryNote ?? '')
    setMedicalClearanceReceived(saved?.medicalClearanceReceived ?? false)
    setRemovalChoice(null)
    setSubmitError(null)
  }, [saved, workspace.visitSlug, envelope.version])

  const reasonOptions = outcome === '' ? [] : RESULTS_OUTCOME_REASONS_BY_OUTCOME[outcome]
  const isRemovingSavedReferral =
    saved?.outcome === 'medicalReferral' && outcome !== '' && outcome !== 'medicalReferral'
  // Fail closed when an older API omits hasLaterVisitTakenPlace during a rolling deploy.
  const hasLaterVisitTakenPlace = workspace.hasLaterVisitTakenPlace ?? true
  const showPriorHoldCheckbox =
    workspace.activePriorReferralHold != null && !isRemovingSavedReferral
  const outcomeMissing = outcome === ''
  const reasonInClosedList =
    reasonCode != null && reasonOptions.some((opt) => opt.code === reasonCode)
  const reasonMissing = reasonOptions.length > 0 && !reasonInClosedList
  const noteRequired = reasonInClosedList && reasonCodeRequiresSummaryNote(reasonCode)
  const noteMissing = noteRequired && summaryNote.trim().length === 0
  const removalMissing = isRemovingSavedReferral && removalChoice == null
  const canSubmit =
    !saving && !outcomeMissing && !reasonMissing && !noteMissing && !removalMissing

  function handleOutcomeChange(nextOutcome: ResultsCounselingOutcome | '') {
    setOutcome(nextOutcome)
    setReasonCode(null)
    if (nextOutcome === 'medicalReferral') {
      setMedicalClearanceReceived(false)
      setRemovalChoice(null)
    }
    setSubmitError(null)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (outcome === '' || !canSubmit) return
    const payload = buildPayload({
      outcome,
      reasonCode,
      summaryNote,
      medicalClearanceReceived,
      isRemovingSavedReferral,
      removalChoice,
      savedReferralRemovedReason: saved?.referralRemovedReason ?? null,
    })
    if (payload == null) {
      setSubmitError('Please complete all required outcome fields before saving.')
      return
    }
    setSubmitError(null)
    try {
      await onSaveSection(payload)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') return
      setSubmitError(
        err instanceof ApiError
          ? (err.detail ?? err.message)
          : 'Could not save the counseling outcome. Please try again.',
      )
    }
  }

  const priorHoldLabel =
    workspace.activePriorReferralHold?.visitDate != null
      ? `Medical clearance received for the referral on ${formatDate(workspace.activePriorReferralHold.visitDate)}`
      : 'Medical clearance received'

  return (
    <form
      className="flex flex-col gap-4 border-t pt-4"
      onSubmit={(e) => void handleSubmit(e)}
      data-testid="counseling-outcome-form"
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`${idPrefix}-outcome`}>Counseling outcome</Label>
        <select
          id={`${idPrefix}-outcome`}
          className={SELECT_CLS}
          value={outcome}
          onChange={(e) => handleOutcomeChange(e.target.value as ResultsCounselingOutcome | '')}
          disabled={saving}
          data-testid="outcome-select"
        >
          <option value="">Select an outcome…</option>
          {RESULTS_COUNSELING_OUTCOMES.map((key) => (
            <option key={key} value={key}>
              {OUTCOME_LABELS[key]}
            </option>
          ))}
        </select>
      </div>

      {reasonOptions.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <Label htmlFor={`${idPrefix}-reason`}>Reason</Label>
          <select
            id={`${idPrefix}-reason`}
            className={SELECT_CLS}
            value={reasonCode ?? ''}
            onChange={(e) => {
              setReasonCode(e.target.value || null)
              setSubmitError(null)
            }}
            disabled={saving}
            data-testid="outcome-reason-select"
          >
            <option value="">Select a reason…</option>
            {reasonOptions.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
      ) : null}

      {isRemovingSavedReferral ? (
        <ReferralRemovalFieldset
          idPrefix={idPrefix}
          hasLaterVisitTakenPlace={hasLaterVisitTakenPlace}
          removalChoice={removalChoice}
          saving={saving}
          onSelect={setRemovalChoice}
        />
      ) : null}

      {showPriorHoldCheckbox ? (
        <label
          className="flex items-center gap-2 text-sm"
          data-testid="prior-referral-clearance-checkbox"
        >
          <input
            type="checkbox"
            checked={medicalClearanceReceived}
            disabled={saving || outcome === 'medicalReferral'}
            onChange={(e) => setMedicalClearanceReceived(e.target.checked)}
          />
          <span>{priorHoldLabel}</span>
        </label>
      ) : null}

      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <Label htmlFor={`${idPrefix}-note`}>
            Summary note{noteRequired ? ' (required)' : ' (optional)'}
          </Label>
          <span className="text-muted-foreground text-xs" data-testid="outcome-note-counter">
            {summaryNote.length} / {RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS}
          </span>
        </div>
        <Textarea
          id={`${idPrefix}-note`}
          value={summaryNote}
          maxLength={RESULTS_OUTCOME_SUMMARY_NOTE_MAX_CHARS}
          rows={3}
          onChange={(e) => {
            setSummaryNote(e.target.value)
            setSubmitError(null)
          }}
          disabled={saving}
          aria-required={noteRequired}
          data-testid="outcome-summary-note"
        />
        {noteMissing ? (
          <p className="text-destructive text-xs" role="alert">
            A summary note is required when selecting Other or Other medical concern.
          </p>
        ) : null}
      </div>

      {submitError != null ? (
        <Alert variant="destructive" data-testid="outcome-submit-error">
          <AlertTitle>Could not save outcome</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}

      <div className="flex justify-end">
        <Button type="submit" disabled={!canSubmit} data-testid="outcome-save-button">
          {saving ? 'Saving…' : 'Save outcome'}
        </Button>
      </div>
    </form>
  )
}
