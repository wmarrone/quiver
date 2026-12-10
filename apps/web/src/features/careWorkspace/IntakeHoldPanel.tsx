import { useEffect, useId, useMemo, useState, type FormEvent } from 'react'
import { ApiError } from '@quiver/api-client'
import {
  reasonCodeRequiresSummaryNote,
  type CareVisitWorkspaceResponse,
  type ImportedIntakeSnapshotDto,
  type IntakeReviewPatchSection,
  type ReferralRemovedReason,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Button } from '@quiver/core-ui/components/ui/button'
import { formatDateTime } from '@/lib/format'
import {
  IntakeHoldForm,
  StaffReviewRow,
  buildCurrentPatchHold,
  isMedicalReasonCode,
  medicalReasonLabel,
  parseResultsClearedPriorHold,
  parseSavedIntakeReview,
} from './IntakeHoldForm'
import { ReferralRemovalFieldset, formatPriorHoldClearanceLabel } from './ReferralHoldControls'

export interface IntakeHoldPanelProps {
  workspace: CareVisitWorkspaceResponse
  snapshot: ImportedIntakeSnapshotDto | null
  saving: boolean
  onSaveSection: (payload: IntakeReviewPatchSection) => Promise<void>
}

/**
 * Staff intake review & medical referral hold controls (QVR-222 AC 6–10, 14–16, 22–23, 26).
 * Shares removal prompt, closed reason list, carried-hold label, and 1000-char note control
 * with QVR-224 via `ReferralHoldControls.tsx`. Never sends client timestamps, user IDs, or history.
 */
export function IntakeHoldPanel({
  workspace,
  snapshot,
  saving,
  onSaveSection,
}: IntakeHoldPanelProps) {
  const idPrefix = useId()
  const envelope = workspace.sections.intakeReview
  const unreadable = envelope.unreadable === true
  const saved = useMemo(
    () => (unreadable ? null : parseSavedIntakeReview(envelope.data)),
    [unreadable, envelope.data],
  )
  const resultsClearedPriorHold = useMemo(
    () => parseResultsClearedPriorHold(workspace.sections.resultsOutcome.data),
    [workspace.sections.resultsOutcome.data],
  )

  const [reasonCode, setReasonCode] = useState<string | null>(
    saved?.hold.kind === 'held' ? saved.hold.reasonCode : null,
  )
  const [note, setNote] = useState<string>(saved?.hold.kind === 'held' ? saved.hold.note : '')
  const [showRemovalPrompt, setShowRemovalPrompt] = useState(false)
  const [removalChoice, setRemovalChoice] = useState<ReferralRemovedReason | null>(null)
  const [submitError, setSubmitError] = useState<string | null>(null)

  useEffect(() => {
    setReasonCode(saved?.hold.kind === 'held' ? saved.hold.reasonCode : null)
    setNote(saved?.hold.kind === 'held' ? saved.hold.note : '')
    setShowRemovalPrompt(false)
    setRemovalChoice(null)
    setSubmitError(null)
  }, [saved, workspace.visitSlug, envelope.version])

  if (unreadable) {
    return (
      <Alert variant="warning" data-testid="intake-review-unreadable-notice">
        <AlertTitle>Intake review could not be read</AlertTitle>
        <AlertDescription>
          Hold status for this step is unknown. Writes to this step are blocked until repaired;
          other steps on this visit remain usable.
        </AlertDescription>
      </Alert>
    )
  }

  const canClear = workspace.capabilities?.canClearReferralHold ?? false
  const canRemoveInError = workspace.capabilities?.canRemoveReferralInError ?? false
  const hasLaterVisitTakenPlace = workspace.hasLaterVisitTakenPlace ?? true
  const isHeld = saved?.hold.kind === 'held'
  const intakeClearedPriorAlready =
    saved?.hold.kind === 'cleared' &&
    (saved.hold.clearedSource === 'prior_visit_hold' || saved.hold.clearedSource === 'both')
  const hasActivePriorHold =
    workspace.activePriorReferralHold != null &&
    !resultsClearedPriorHold &&
    !intakeClearedPriorAlready

  const validReason = isMedicalReasonCode(reasonCode)
  const noteRequired = validReason && reasonCodeRequiresSummaryNote(reasonCode)
  const noteMissing = noteRequired && note.trim().length === 0
  const canSaveHold = !saving && validReason && !noteMissing

  async function submitPatch(payload: IntakeReviewPatchSection) {
    setSubmitError(null)
    try {
      await onSaveSection(payload)
    } catch (err) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') return
      setSubmitError(
        err instanceof ApiError
          ? (err.detail ?? err.message)
          : 'Could not save intake review changes. Please try again.',
      )
    }
  }

  async function handleHoldSubmit(e: FormEvent) {
    e.preventDefault()
    if (!canSaveHold || !isMedicalReasonCode(reasonCode)) return
    await submitPatch({
      schemaVersion: 1,
      hold: { kind: 'held', reasonCode, note: note.trim() },
      review: null,
    })
  }

  async function handleConfirmRemoval() {
    if (removalChoice == null) return
    const nextHold: IntakeReviewPatchSection['hold'] =
      removalChoice === 'entered_in_error' ? { kind: 'removed_in_error' } : { kind: 'cleared' }
    await submitPatch({ schemaVersion: 1, hold: nextHold, review: null })
  }

  async function handleMarkReviewed() {
    await submitPatch({
      schemaVersion: 1,
      hold: buildCurrentPatchHold(saved),
      markReviewed: true,
      review:
        snapshot != null
          ? { snapshotSlug: snapshot.snapshotSlug, snapshotVersion: snapshot.snapshotVersion ?? 1 }
          : null,
    })
  }

  const removalActionAllowed =
    removalChoice === 'entered_in_error'
      ? canRemoveInError && !hasLaterVisitTakenPlace
      : removalChoice === 'clearance_received'
        ? canClear
        : false

  return (
    <section
      className="flex flex-col gap-4 border-t pt-4"
      aria-label="Intake review and referral hold"
      data-testid="intake-hold-panel"
    >
      <StaffReviewRow
        review={saved?.review ?? null}
        saving={saving}
        onMarkReviewed={() => void handleMarkReviewed()}
      />

      {hasActivePriorHold && !isHeld ? (
        <div
          className="border-warning-border bg-warning-tint/40 flex flex-wrap items-center justify-between gap-3 rounded-md border p-3"
          data-testid="intake-prior-hold-banner"
        >
          <p className="text-sm">
            {formatPriorHoldClearanceLabel(workspace.activePriorReferralHold?.visitDate)}
          </p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={saving || !canClear}
            onClick={() =>
              void submitPatch({ schemaVersion: 1, hold: { kind: 'cleared' }, review: null })
            }
            data-testid="intake-clear-prior-hold-button"
          >
            Record medical clearance
          </Button>
        </div>
      ) : null}

      {isHeld && saved?.hold.kind === 'held' ? (
        <div className="flex flex-col gap-3 rounded-md border p-3" data-testid="intake-active-hold">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold">
                Active medical referral hold: {medicalReasonLabel(saved.hold.reasonCode)}
              </p>
              <p className="text-muted-foreground text-xs">
                Recorded by {saved.hold.recordedByDisplayName}
                {saved.hold.recordedActingAsDisplayName != null
                  ? ` (acting as ${saved.hold.recordedActingAsDisplayName})`
                  : ''}{' '}
                · Updated {formatDateTime(saved.hold.updatedAt)}
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={() => setShowRemovalPrompt((prev) => !prev)}
              data-testid="intake-toggle-removal-button"
            >
              {showRemovalPrompt ? 'Cancel removal' : 'Clear or remove hold'}
            </Button>
          </div>

          {showRemovalPrompt ? (
            <div className="flex flex-col gap-2">
              {hasActivePriorHold ? (
                <p
                  className="text-muted-foreground text-xs"
                  data-testid="intake-x3-dual-clear-note"
                >
                  Recording medical clearance will clear both this visit&apos;s hold and the earlier
                  referral hold.
                </p>
              ) : null}
              <ReferralRemovalFieldset
                idPrefix={idPrefix}
                hasLaterVisitTakenPlace={hasLaterVisitTakenPlace}
                removalChoice={removalChoice}
                saving={saving}
                canClearReferralHold={canClear || canRemoveInError}
                onSelect={setRemovalChoice}
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={saving || !removalActionAllowed}
                  onClick={() => void handleConfirmRemoval()}
                  data-testid="intake-confirm-removal-button"
                >
                  Confirm
                </Button>
              </div>
            </div>
          ) : (
            <IntakeHoldForm
              idPrefix={idPrefix}
              submitLabel="Update referral hold"
              reasonCode={reasonCode}
              note={note}
              noteRequired={noteRequired}
              noteMissing={noteMissing}
              saving={saving}
              canSave={canSaveHold}
              onReasonChange={(next) => {
                setReasonCode(next)
                setSubmitError(null)
              }}
              onNoteChange={(next) => {
                setNote(next)
                setSubmitError(null)
              }}
              onSubmit={(e) => void handleHoldSubmit(e)}
            />
          )}
        </div>
      ) : (
        <IntakeHoldForm
          idPrefix={idPrefix}
          heading="Record a medical referral hold"
          submitLabel="Record referral hold"
          reasonCode={reasonCode}
          note={note}
          noteRequired={noteRequired}
          noteMissing={noteMissing}
          saving={saving}
          canSave={canSaveHold}
          onReasonChange={(next) => {
            setReasonCode(next)
            setSubmitError(null)
          }}
          onNoteChange={(next) => {
            setNote(next)
            setSubmitError(null)
          }}
          onSubmit={(e) => void handleHoldSubmit(e)}
          testId="intake-new-hold-form"
        />
      )}

      {submitError != null ? (
        <Alert variant="destructive" data-testid="intake-hold-submit-error">
          <AlertTitle>Could not save intake review</AlertTitle>
          <AlertDescription>{submitError}</AlertDescription>
        </Alert>
      ) : null}
    </section>
  )
}
