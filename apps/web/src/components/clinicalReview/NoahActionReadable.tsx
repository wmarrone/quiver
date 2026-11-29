import { NoahNotDisplayedRow } from '@/components/clinicalReview/NoahNotDisplayedRow'
import {
  NoahReadableCellText,
  NoahReadableTable,
} from '@/components/clinicalReview/NoahReadableTable'
import { useNoahActionReadable } from '@/hooks/useNoahClinicalReview'
import type { NoahReadableOutcome, NoahReadableSection } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { useId, useState } from 'react'
import { Link } from 'react-router-dom'

const POINTER_TEXT = {
  audiogram: 'Shown on the audiogram chart and speech table in the clinical chart.',
  real_ear: 'Shown on the real-ear views in the clinical chart.',
} as const

const ENCRYPTED_PART_TEXT =
  'Encrypted. Part of this record is stored in a private section Quiver does not read.'

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`
}

function Section({ section, chartPath }: { section: NoahReadableSection; chartPath?: string }) {
  switch (section.kind) {
    case 'fields':
      return (
        <section className="flex flex-col gap-1">
          <h4 className="text-sm font-medium">{section.title}</h4>
          <dl className="grid gap-2 sm:grid-cols-2">
            {section.rows.map((row, index) => (
              <div key={`${row.label}-${index}`}>
                <dt className="text-muted-foreground text-xs">{row.label}</dt>
                <dd className="text-sm">
                  <NoahReadableCellText cell={row.cell} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )
    case 'table':
      return <NoahReadableTable section={section} />
    case 'pointer':
      return (
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span>{POINTER_TEXT[section.surface]}</span>
          {chartPath != null ? (
            <Link className="text-primary hover:underline" to={chartPath}>
              Open clinical chart
            </Link>
          ) : null}
        </p>
      )
    case 'notice':
      return <p className="text-sm">{ENCRYPTED_PART_TEXT}</p>
  }
}

function Outcome({ outcome, chartPath }: { outcome: NoahReadableOutcome; chartPath?: string }) {
  if (outcome.kind === 'not_displayed') return <NoahNotDisplayedRow reason={outcome.reason} />
  const { unregistered, unparsed } = outcome.notShown
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs font-medium">{outcome.title}</p>
      {outcome.sections.length === 0 ? <NoahNotDisplayedRow reason="empty" /> : null}
      {outcome.sections.map((section, index) => (
        <Section key={`${section.kind}-${index}`} section={section} chartPath={chartPath} />
      ))}
      {unregistered > 0 ? (
        <p className="text-muted-foreground text-xs">
          {plural(unregistered, 'recorded field is', 'recorded fields are')} not shown.
        </p>
      ) : null}
      {unparsed > 0 ? (
        <p className="text-muted-foreground text-xs">
          {plural(unparsed, 'recorded value', 'recorded values')} could not be read.
        </p>
      ) : null}
    </div>
  )
}

/** The readable view of one action. Loads only once the clinician opens it. */
export function NoahActionReadable({
  patientSlug,
  captureSlug,
  chartPath,
}: {
  patientSlug: string
  captureSlug: string
  chartPath?: string
}) {
  const [open, setOpen] = useState(false)
  const regionId = useId()
  const query = useNoahActionReadable(patientSlug, captureSlug, open)
  return (
    <div className="mt-2 flex flex-col gap-2">
      <div>
        <Button
          type="button"
          variant="link"
          size="sm"
          className="h-auto px-0"
          aria-expanded={open}
          aria-controls={regionId}
          onClick={() => setOpen((value) => !value)}
        >
          {open ? 'Hide readable view' : 'Show readable view'}
        </Button>
      </div>
      {open ? (
        <div id={regionId}>
          {query.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading…</p>
          ) : query.isError ? (
            <div role="alert" className="flex items-center gap-2 text-sm">
              <span>The readable view could not be loaded.</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void query.refetch()}
              >
                Retry
              </Button>
            </div>
          ) : query.data != null ? (
            <Outcome outcome={query.data.outcome} chartPath={chartPath} />
          ) : null}
        </div>
      ) : null}
    </div>
  )
}
