import {
  DSSI11_UNAVAILABLE_STAFF_MESSAGE,
  DSSI11_WITHHELD_STAFF_MESSAGE,
  type Dssi11Outcome,
  type ImportedIntakeSnapshotDto,
} from '@quiver/types'
import { formatDate, formatDateTime } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'

type IntakeSnapshotHeaderProps = {
  snapshot: ImportedIntakeSnapshotDto
  /**
   * Latest submission timestamp across all of this patient's snapshots, or null
   * when none is newer. Both the chart view (from `allSnapshots[0]`) and the
   * visit workspace (from the visit-intake read) supply this single source of truth.
   */
  latestSubmittedAt?: string | null
  allSnapshots?: readonly ImportedIntakeSnapshotDto[]
  selectedIndex?: number
  onSelectIndex?: (index: number) => void
  /**
   * Controls whether the DSSI-11 screener notice is rendered. Defaults to `true`
   * for the patient chart (QVR-45) and is set to `false` on the Arrow Care
   * Intake step (QVR-222 AC 12 / Bob #3).
   */
  showDssi11Notice?: boolean
}

function Dssi11OutcomeNotice({ outcome }: { outcome: Dssi11Outcome }) {
  if (outcome.status === 'scored') {
    return (
      <div className="bg-muted/40 rounded-md px-3 py-2 text-sm">
        <span className="font-medium">DSSI-11 score: </span>
        <span className="tabular-nums">{outcome.score}</span>
        {outcome.band != null ? <span> ({outcome.band})</span> : null}
        <span className="text-muted-foreground ml-2 text-xs">
          {outcome.provenance.moduleName}@{outcome.provenance.moduleVersion}
        </span>
      </div>
    )
  }
  if (outcome.status === 'withheld') {
    return (
      <p
        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
        role="status"
      >
        {DSSI11_WITHHELD_STAFF_MESSAGE}
      </p>
    )
  }
  return <p className="text-muted-foreground text-sm">{DSSI11_UNAVAILABLE_STAFF_MESSAGE}</p>
}

export function IntakeSnapshotHeader({
  snapshot,
  latestSubmittedAt,
  allSnapshots,
  selectedIndex = 0,
  onSelectIndex,
  showDssi11Notice = true,
}: IntakeSnapshotHeaderProps) {
  const resolvedLatestSubmittedAt =
    latestSubmittedAt !== undefined ? latestSubmittedAt : (allSnapshots?.[0]?.submittedAt ?? null)
  const isOlderByIndex = allSnapshots != null && selectedIndex > 0 && allSnapshots[0] != null
  const isOlderByDate =
    resolvedLatestSubmittedAt != null &&
    Date.parse(resolvedLatestSubmittedAt) > Date.parse(snapshot.submittedAt)
  const isOlderSnapshot = (isOlderByIndex || isOlderByDate) && resolvedLatestSubmittedAt != null
  const isUpdatedInSuno = (snapshot.snapshotVersion ?? 1) > 1
  const missingLabels = snapshot.completeness.missingRequired.map((item) => item.label)

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-base font-medium">As of {formatDate(snapshot.submittedAt)}</p>
            <Badge variant="outline">Read-only</Badge>
            <Badge variant="secondary">Imported from Suno</Badge>
            {isUpdatedInSuno ? <Badge variant="outline">Updated in Suno</Badge> : null}
          </div>
          <p className="text-muted-foreground mt-1 text-xs">
            Imported {formatDateTime(snapshot.importedAt)} · Source: Suno form{' '}
            {snapshot.sourceFormId} · Template {snapshot.definitionSlug} v
            {snapshot.definitionVersion} · Mapping {snapshot.mappingVersion}
          </p>
          {snapshot.header.submittedName != null || snapshot.header.submittedEmail != null ? (
            <p className="text-muted-foreground mt-1 text-xs">
              Submitted by{' '}
              {[snapshot.header.submittedName, snapshot.header.submittedEmail]
                .filter((part): part is string => part != null && part.length > 0)
                .join(' · ')}
            </p>
          ) : null}
        </div>

        {allSnapshots != null && allSnapshots.length > 1 && onSelectIndex != null ? (
          <label className="flex items-center gap-2 text-sm">
            <span className="text-muted-foreground">Submission</span>
            <select
              aria-label="Intake submission"
              className="border-input bg-background h-8 rounded-md border px-2 text-sm"
              value={String(selectedIndex)}
              onChange={(event) => {
                const next = Number.parseInt(event.target.value, 10)
                if (Number.isFinite(next)) onSelectIndex(next)
              }}
            >
              {allSnapshots.map((item, index) => (
                <option key={item.snapshotSlug} value={String(index)}>
                  Submitted {formatDate(item.submittedAt)}
                  {(item.snapshotVersion ?? 1) > 1 ? ' · Updated in Suno' : ''}
                  {index === 0 ? ' (latest)' : ''}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      {isOlderSnapshot ? (
        <p
          className="rounded-md border border-blue-500/40 bg-blue-500/10 px-3 py-2 text-sm text-blue-900 dark:text-blue-200"
          role="status"
        >
          Older intake. Latest submitted {formatDate(resolvedLatestSubmittedAt)}.
        </p>
      ) : null}

      {snapshot.completeness.status === 'incomplete' && missingLabels.length > 0 ? (
        <p
          className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
          role="status"
        >
          Incomplete: missing {missingLabels.join(', ')}
        </p>
      ) : null}

      {showDssi11Notice ? <Dssi11OutcomeNotice outcome={snapshot.dssi11} /> : null}
    </div>
  )
}
