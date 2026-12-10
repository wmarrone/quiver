import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { intakeReviewWireSectionSchema, type IntakeReviewWireSection } from '@quiver/types'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { QueryError } from '@/components/common/QueryError'
import { IntakeSnapshotHeader } from '@/components/clinicalReview/PatientIntake/IntakeSnapshotHeader'
import { usePatientVisitIntake } from '@/hooks/usePatientIntake'
import { IntakeConsentsBlock } from './IntakeConsentsBlock'
import { IntakeDemographicDifferences } from './IntakeDemographicDifferences'
import { IntakeHoldPanel } from './IntakeHoldPanel'
import { IntakeRedFlagCallout } from './IntakeRedFlagCallout'
import { IntakeReviewHistory } from './IntakeReviewHistory'
import type { WorkspaceStepPanelProps } from './stepRegistry'

function parseSavedWireSection(raw: unknown): IntakeReviewWireSection | null {
  if (raw == null) return null
  const parsed = intakeReviewWireSectionSchema.safeParse(raw)
  return parsed.success ? parsed.data : null
}

/**
 * Arrow Care Intake step panel (QVR-222 AC 1–26).
 * Reads the visit-level intake snapshot ONLY via `usePatientVisitIntake` (never the chart read),
 * omits the DSSI-11 screener surface (AC 12), and wires staff review & referral hold controls.
 */
export function IntakeStepPanel({
  patientSlug,
  visitSlug,
  workspace,
  saving,
  onSaveSection,
}: WorkspaceStepPanelProps) {
  const intakeQuery = usePatientVisitIntake(patientSlug, visitSlug, true)
  const savedSection = useMemo(
    () =>
      workspace.sections.intakeReview.unreadable === true
        ? null
        : parseSavedWireSection(workspace.sections.intakeReview.data),
    [workspace.sections.intakeReview.unreadable, workspace.sections.intakeReview.data],
  )

  const intakeData = intakeQuery.data
  const snapshot = intakeData?.status === 'connected' ? intakeData.snapshot : null
  const fullFormHref =
    snapshot != null
      ? `/clinical-review/${encodeURIComponent(patientSlug)}?intake=${encodeURIComponent(snapshot.snapshotSlug)}#patient-intake`
      : `/clinical-review/${encodeURIComponent(patientSlug)}#patient-intake`

  return (
    <div className="flex flex-col gap-5" data-testid="intake-step-panel">
      {intakeQuery.isLoading ? (
        <div className="flex flex-col gap-3" data-testid="intake-step-loading">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-24 w-full" />
        </div>
      ) : intakeQuery.isError ? (
        <QueryError
          message="Could not load the patient intake for this visit."
          onRetry={() => void intakeQuery.refetch()}
        />
      ) : intakeData?.status === 'not_connected' ? (
        <p className="text-muted-foreground text-sm" data-testid="intake-not-connected">
          Intake not connected
        </p>
      ) : snapshot == null ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2"
          data-testid="intake-no-snapshot"
        >
          <p className="text-muted-foreground text-sm">No intake on file for this visit.</p>
          <Link className="text-primary text-sm underline" to={fullFormHref}>
            Open full form
          </Link>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3">
            <IntakeSnapshotHeader
              snapshot={snapshot}
              latestSubmittedAt={intakeData?.latestSubmittedAt ?? null}
              showDssi11Notice={false}
            />
            <div>
              <Link
                className="text-primary text-sm font-medium underline"
                to={fullFormHref}
                data-testid="intake-open-full-form-link"
              >
                Open full form
              </Link>
            </div>
          </div>

          <IntakeRedFlagCallout
            answers={snapshot.answers}
            conceptVerification={snapshot.conceptVerification}
          />

          <IntakeDemographicDifferences
            discrepanciesChecked={intakeData?.discrepanciesChecked ?? false}
            discrepancies={snapshot.discrepancies}
            answers={snapshot.answers}
            recordValues={
              intakeData?.status === 'connected' ? intakeData.discrepancyRecordValues : undefined
            }
          />

          <IntakeConsentsBlock consents={snapshot.importedConsents} />
        </>
      )}

      <IntakeHoldPanel
        workspace={workspace}
        snapshot={snapshot}
        saving={saving}
        onSaveSection={(payload) => onSaveSection(payload)}
      />

      {savedSection != null ? <IntakeReviewHistory history={savedSection.history} /> : null}
    </div>
  )
}
