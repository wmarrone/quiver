import { Link } from 'react-router-dom'
import {
  hasUnreadableReferralHoldSection,
  resolveActiveReferralHoldState,
  type CareVisitWorkspaceResponse,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { liveCdrPatientDetail } from '@/lib/clinicalReview/liveCdrPatientDetail'
import { formatDate } from '@/lib/format'

export interface WorkspaceHeaderProps {
  patientSlug: string
  workspace: CareVisitWorkspaceResponse
  /** Navigates to the Intake step when an active current-visit intake hold is shown (QVR-222 AC 24). */
  onNavigateToIntake?: () => void
}

function formatPatientName(
  detail: ReturnType<typeof liveCdrPatientDetail>,
  isLoading: boolean,
): string {
  if (isLoading) return 'Loading patient…'
  if (detail == null) return 'Patient chart'
  if (detail.patient.displayFullName != null && detail.patient.displayFullName.trim().length > 0) {
    return detail.patient.displayFullName
  }
  const parts = [detail.patient.givenName, detail.patient.familyName].filter(
    (s): s is string => s != null && s.trim().length > 0,
  )
  return parts.length > 0 ? parts.join(' ') : 'Patient chart'
}

/**
 * Top context header for an Arrow Care visit workspace (QVR-268-AC2a, AC2e, BH268P-5, QVR-222 AC 24/25).
 * Hold badge renders first right after the visit type; unknown-status warning badges sit directly
 * to its right when current or earlier hold sections are unreadable and never block any step.
 */
export function WorkspaceHeader({
  patientSlug,
  workspace,
  onNavigateToIntake,
}: WorkspaceHeaderProps) {
  const patientQuery = useCdrPatient(patientSlug)
  const livePatient = liveCdrPatientDetail(patientQuery.data)
  const patientName = formatPatientName(livePatient, patientQuery.isLoading)
  const dobLabel =
    livePatient?.patient.dateOfBirth != null ? formatDate(livePatient.patient.dateOfBirth) : null

  const visitDateLabel =
    workspace.visitDate != null ? formatDate(workspace.visitDate) : 'Date unavailable'
  const visitTypeLabel = workspace.appointmentTypeName ?? 'Unmapped appointment type'

  const holdState = resolveActiveReferralHoldState(
    workspace.sections,
    workspace.visitDate,
    workspace.activePriorReferralHold,
  )
  const currentHoldUnreadable = hasUnreadableReferralHoldSection(workspace.sections)
  const showIntakeClearanceLink =
    holdState.active &&
    holdState.source === 'intake_hold' &&
    holdState.visitSlug == null &&
    onNavigateToIntake != null

  return (
    <header className="flex flex-col gap-2 border-b pb-4" data-testid="workspace-header">
      <div className="text-muted-foreground text-sm">
        <Link
          className="text-primary hover:underline"
          to={`/clinical-review/${encodeURIComponent(patientSlug)}`}
        >
          Back to patient
        </Link>
      </div>

      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <h1 className="text-2xl font-semibold tracking-tight">{patientName}</h1>
        {dobLabel != null ? (
          <span className="text-muted-foreground text-sm">DOB {dobLabel}</span>
        ) : null}
      </div>

      <div className="flex flex-wrap items-center gap-2 text-sm">
        <span className="font-medium">{visitDateLabel}</span>
        <span className="text-muted-foreground" aria-hidden>
          ·
        </span>
        <span data-testid="workspace-visit-type">{visitTypeLabel}</span>

        <div className="flex flex-wrap items-center gap-2" data-testid="workspace-hold-slot">
          {holdState.active ? (
            <Badge
              role="status"
              data-testid="referral-hold-badge"
              className="border-warning-border bg-warning-tint text-warning-foreground border"
            >
              {holdState.visitDate != null
                ? `Medical referral hold since ${formatDate(holdState.visitDate)}`
                : 'Medical referral hold'}
            </Badge>
          ) : null}

          {showIntakeClearanceLink ? (
            <button
              type="button"
              className="text-primary text-xs font-medium underline"
              onClick={onNavigateToIntake}
              data-testid="header-intake-clearance-link"
            >
              Record clearance on Intake
            </button>
          ) : null}

          {currentHoldUnreadable ? (
            <Badge
              role="status"
              data-testid="current-referral-hold-unknown-badge"
              className="border-warning-border bg-warning-tint text-warning-foreground border"
            >
              Referral hold status unknown
            </Badge>
          ) : null}

          {workspace.priorReferralHoldUnknown ? (
            <Badge
              role="status"
              data-testid="prior-referral-hold-unknown-badge"
              className="border-warning-border bg-warning-tint text-warning-foreground border"
            >
              Earlier referral status unknown
            </Badge>
          ) : null}
        </div>
      </div>

      {workspace.priorReferralHoldUnknown ? (
        <p
          className="text-warning-foreground text-xs"
          data-testid="prior-referral-hold-unknown-help"
        >
          We couldn&apos;t read the medical referral notes from an earlier visit. Check earlier
          visits before starting.
        </p>
      ) : null}
    </header>
  )
}
