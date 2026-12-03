import { ApiError } from '@quiver/api-client'
import { P02_UNAIDED_RESULTS_SCREEN_ID, formatOlderResultBanner } from '@quiver/care-presenter'
import {
  resultsOutcomeSectionSchema,
  type UnaidedResultsCounselingDto,
  type UnaidedResultsEarClinical,
} from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { usePresenter } from '@/features/presenter'
import { formatDate } from '@/lib/format'
import { CounselingOutcomeForm } from './CounselingOutcomeForm'
import type { WorkspaceStepPanelProps } from './stepRegistry'
import { useUnaidedResults } from './useUnaidedResults'

function formatEarSummary(earLabel: string, ear: UnaidedResultsEarClinical): string {
  if (ear.pta4DbHl == null || ear.severityLabel == null) {
    return `${earLabel}: Unavailable`
  }
  const pta = Number.isInteger(ear.pta4DbHl) ? String(ear.pta4DbHl) : ear.pta4DbHl.toFixed(1)
  return `${earLabel}: ${pta} dB HL (${ear.severityLabel})`
}

function formatEarlierOptInLabel(measuredDate: string): string {
  const banner = formatOlderResultBanner(measuredDate)
  return `Present ${banner.charAt(0).toLowerCase()}${banner.slice(1)}`
}

function ProviderClinicalSummary({
  dto,
  presentEarlierAudiogram,
  onToggleEarlier,
}: {
  dto: UnaidedResultsCounselingDto
  presentEarlierAudiogram: boolean
  onToggleEarlier: (next: boolean) => void
}) {
  const { providerMeta } = dto
  const canOptInEarlier =
    dto.audiogramAvailable && !dto.measuredOnVisitDate && dto.measuredDate != null

  return (
    <div
      className="flex flex-col gap-3 rounded-md border p-3 text-sm"
      data-testid="unaided-clinical-summary"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium">
          {dto.measuredDate != null
            ? `Audiogram dated ${formatDate(dto.measuredDate)}`
            : 'Audiogram'}
        </span>
        <Badge variant={dto.measuredOnVisitDate ? 'secondary' : 'outline'}>
          {dto.measuredOnVisitDate ? 'Today' : 'Earlier visit'}
        </Badge>
        {providerMeta.binauralAsiPercent != null ? (
          <Badge variant="outline" data-testid="provider-asi-badge">
            ASI {providerMeta.binauralAsiPercent}%
          </Badge>
        ) : null}
        {providerMeta.binauralStrictSiiPercent != null ? (
          <span className="text-muted-foreground text-xs">
            ANSI SII {providerMeta.binauralStrictSiiPercent}% · Coverage{' '}
            {Math.round(providerMeta.binauralCoverage * 100)}%
          </span>
        ) : null}
      </div>

      <div className="grid gap-1 sm:grid-cols-2" data-testid="provider-ear-pta-summary">
        <div>{formatEarSummary('Left ear', providerMeta.perEarClinical.left)}</div>
        <div>{formatEarSummary('Right ear', providerMeta.perEarClinical.right)}</div>
      </div>

      {dto.splWithheld && providerMeta.withheldSplNote != null ? (
        <Alert variant="warning" data-testid="unaided-spl-warning">
          <AlertTitle>Some points withheld</AlertTitle>
          <AlertDescription>{providerMeta.withheldSplNote}</AlertDescription>
        </Alert>
      ) : null}

      {providerMeta.asymmetryFlag === true ? (
        <Badge
          variant="outline"
          className="border-warning-border bg-warning-tint text-warning-foreground w-fit border"
          data-testid="provider-asymmetry-warning"
        >
          Asymmetry detected — review audiogram
        </Badge>
      ) : providerMeta.asymmetryFlag === null ? (
        <p className="text-muted-foreground text-xs" data-testid="provider-asymmetry-unconfigured">
          Asymmetry check not set up yet. Review the audiogram.
        </p>
      ) : null}

      <p className="text-muted-foreground text-xs" data-testid="provider-intake-tieback">
        {providerMeta.intakeChiefConcern ?? 'No intake concern recorded in Arrow Care yet.'}
      </p>

      {providerMeta.asiIssues.length > 0 ? (
        <ul
          className="text-muted-foreground list-disc pl-5 text-xs"
          data-testid="provider-asi-issues"
        >
          {providerMeta.asiIssues.map((issue, idx) => (
            <li key={`${issue.code}-${idx}`}>{issue.message}</li>
          ))}
        </ul>
      ) : null}

      {canOptInEarlier ? (
        <label
          className="flex items-center gap-2 pt-1 text-sm font-medium"
          data-testid="present-earlier-toggle"
        >
          <input
            type="checkbox"
            checked={presentEarlierAudiogram}
            onChange={(e) => onToggleEarlier(e.target.checked)}
          />
          <span>{formatEarlierOptInLabel(dto.measuredDate!)}</span>
        </label>
      ) : null}
    </div>
  )
}

/**
 * Arrow Care `results` step panel (QVR-224).
 * Reads exclusively from the single `unaidedResultsStore` owner shared with P02, shows
 * provider-only clinical metadata strictly off the wall, displays FLO224P-7 recorded markers,
 * and embeds the single-writer `CounselingOutcomeForm`.
 */
export function ResultsStepPanel({
  patientSlug,
  visitSlug,
  workspace,
  saving,
  onSaveSection,
}: WorkspaceStepPanelProps) {
  const {
    status,
    dto,
    error,
    isRefreshing,
    presentEarlierAudiogram,
    refresh,
    setPresentEarlierAudiogram,
  } = useUnaidedResults(patientSlug, visitSlug)
  const presenter = usePresenter()

  const matchingSessionOpen =
    presenter.session != null &&
    presenter.session.patientSlug === patientSlug &&
    presenter.session.visitSlug === visitSlug

  const parsedOutcome = resultsOutcomeSectionSchema.safeParse(
    workspace.sections.resultsOutcome.data,
  )
  const savedOutcome = parsedOutcome.success ? parsedOutcome.data : null

  const isForbidden = error instanceof ApiError && error.status === 403

  return (
    <div className="flex flex-col gap-4" data-testid="results-step-panel">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm font-medium">Unaided hearing results</div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isRefreshing}
            onClick={() => void refresh()}
            data-testid="refresh-unaided-results"
          >
            {isRefreshing ? 'Refreshing…' : 'Refresh results'}
          </Button>
          {matchingSessionOpen ? (
            <Button
              type="button"
              size="sm"
              onClick={() => presenter.show(P02_UNAIDED_RESULTS_SCREEN_ID)}
              data-testid="show-p02-on-display"
            >
              Show Your Results on display
            </Button>
          ) : null}
        </div>
      </div>

      {status === 'loading' && dto == null ? (
        <div className="flex flex-col gap-2" data-testid="unaided-results-loading">
          <Skeleton className="h-6 w-48" />
          <Skeleton className="h-20 w-full" />
        </div>
      ) : null}

      {error != null && dto == null ? (
        <Alert
          variant={isForbidden ? 'warning' : 'destructive'}
          data-testid="unaided-results-error"
        >
          <AlertTitle>
            {isForbidden ? 'Access restricted' : 'Could not load unaided results'}
          </AlertTitle>
          <AlertDescription>
            {isForbidden
              ? 'Clinical review PHI access is required to view unaided audiogram results.'
              : 'Try refreshing results once the audiogram is available.'}
          </AlertDescription>
        </Alert>
      ) : null}

      {dto != null && !dto.audiogramAvailable ? (
        <div
          className="flex flex-col gap-2 rounded-md border p-3 text-sm"
          data-testid="unaided-results-empty"
        >
          <p className="text-muted-foreground">
            No unaided air-conduction audiogram in dB HL is available for this visit yet.
          </p>
          {dto.splWithheld && dto.providerMeta.withheldSplNote != null ? (
            <Alert variant="warning" data-testid="unaided-spl-warning">
              <AlertTitle>Audiogram points withheld</AlertTitle>
              <AlertDescription>{dto.providerMeta.withheldSplNote}</AlertDescription>
            </Alert>
          ) : null}
        </div>
      ) : null}

      {dto != null && dto.audiogramAvailable ? (
        <ProviderClinicalSummary
          dto={dto}
          presentEarlierAudiogram={presentEarlierAudiogram}
          onToggleEarlier={setPresentEarlierAudiogram}
        />
      ) : null}

      {savedOutcome?.referralRemovedReason === 'entered_in_error' ? (
        <p
          className="text-muted-foreground text-xs font-medium"
          data-testid="referral-removed-marker"
        >
          Referral removed: entered in error
        </p>
      ) : null}

      {savedOutcome?.referralRemovedReason === 'clearance_received' ||
      savedOutcome?.medicalClearanceReceived === true ? (
        <p
          className="text-muted-foreground text-xs font-medium"
          data-testid="medical-clearance-marker"
        >
          Medical clearance received
        </p>
      ) : null}

      <CounselingOutcomeForm
        workspace={workspace}
        saving={saving}
        onSaveSection={async (payload) => {
          await onSaveSection(payload)
        }}
      />
    </div>
  )
}
