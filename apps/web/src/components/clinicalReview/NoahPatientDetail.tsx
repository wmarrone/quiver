import { QueryError } from '@/components/common/QueryError'
import { NoahActionReadable } from '@/components/clinicalReview/NoahActionReadable'
import { NoahPatientRecordCard } from '@/components/clinicalReview/NoahPatientRecordCard'
import { NoahRecordTree } from '@/components/clinicalReview/NoahRecordTree'
import { useNoahPatient } from '@/hooks/useNoahClinicalReview'
import { formatDateTime } from '@/lib/format'
import type { NoahClinicalReviewAction } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { useId, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'

type NoahPatientDetailProps = {
  patientSlug: string
  basePath?: string
}

export function NoahPatientDetail({
  patientSlug,
  basePath = '/clinical-review',
}: NoahPatientDetailProps) {
  const detailQuery = useNoahPatient(patientSlug)
  if (detailQuery.isError) {
    return (
      <QueryError
        message="Failed to load this Noah patient."
        onRetry={() => void detailQuery.refetch()}
      />
    )
  }
  if (detailQuery.isLoading || detailQuery.data == null) {
    return (
      <div className="flex flex-col gap-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
      </div>
    )
  }
  const { patient, record, sessions } = detailQuery.data
  const name =
    patient.displayFullName ?? [patient.givenName, patient.familyName].filter(Boolean).join(' ')
  const actionCount = sessions.reduce((sum, session) => sum + session.actions.length, 0)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link className="text-primary text-sm hover:underline" to={`${basePath}/noah`}>
          ← Back to Noah patients
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">
          {name.length > 0 ? name : 'Noah patient'}
        </h1>
        <Link
          className="text-primary text-sm hover:underline"
          to={`${basePath}/${encodeURIComponent(patient.slug)}`}
        >
          Open clinical chart
        </Link>
      </div>
      <NoahPatientRecordCard record={record} />
      <Card>
        <CardHeader>
          <CardTitle>Sessions and actions</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-6">
          {actionCount === 0 ? (
            <p className="text-muted-foreground text-sm">No stored actions for this patient.</p>
          ) : (
            sessions.map((session) => (
              <section key={session.sessionId ?? 'none'} className="flex flex-col gap-3">
                <h2 className="text-sm font-medium">
                  {session.sessionId != null ? `Session ${session.sessionId}` : 'No session'}
                </h2>
                {session.actions.map((action) => (
                  <ActionRow
                    key={action.captureSlug}
                    patientSlug={patient.slug}
                    chartPath={`${basePath}/${encodeURIComponent(patient.slug)}`}
                    action={action}
                  />
                ))}
              </section>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function ActionRow({
  patientSlug,
  chartPath,
  action,
}: {
  patientSlug: string
  chartPath: string
  action: NoahClinicalReviewAction
}) {
  return (
    <article className="rounded-md border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-medium">{action.label}</h3>
        <time className="text-muted-foreground text-xs" dateTime={action.actionDate ?? undefined}>
          {formatDateTime(action.actionDate)}
        </time>
      </div>
      {action.omittedField === true ? (
        <p className="text-muted-foreground mt-2 text-sm">A stored field was too large to keep.</p>
      ) : null}
      <NoahActionReadable
        patientSlug={patientSlug}
        captureSlug={action.captureSlug}
        chartPath={chartPath}
      />
      <RecordStructure>
        <NoahRecordTree patientSlug={patientSlug} action={action} />
      </RecordStructure>
    </article>
  )
}

/** The QVR-210 outline, unchanged, collapsed under the readable view. */
function RecordStructure({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const regionId = useId()
  return (
    <div className="mt-1">
      <Button
        type="button"
        variant="link"
        size="sm"
        className="text-muted-foreground h-auto px-0"
        aria-expanded={open}
        aria-controls={regionId}
        onClick={() => setOpen((value) => !value)}
      >
        Record structure
      </Button>
      {open ? <div id={regionId}>{children}</div> : null}
    </div>
  )
}
