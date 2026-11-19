import { QueryError } from '@/components/common/QueryError'
import { useNoahPatient } from '@/hooks/useNoahClinicalReview'
import { formatDate, formatDateTime } from '@/lib/format'
import type { NoahClinicalReviewAction, NoahEsPublicValue } from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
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
  const { patient, sessions } = detailQuery.data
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
      <Card>
        <CardHeader>
          <CardTitle>Demographics</CardTitle>
        </CardHeader>
        <CardContent>
          <dl className="grid gap-2 sm:grid-cols-2">
            <Field label="Date of birth" value={formatDate(patient.dateOfBirth)} />
            <Field label="Email" value={patient.email} />
            <Field label="Phone" value={patient.phone} />
            <Field
              label="Address"
              value={
                [
                  patient.addressLine1,
                  patient.addressLine2,
                  patient.city,
                  patient.state,
                  patient.postalCode,
                  patient.country,
                ]
                  .filter((part) => part != null && part.length > 0)
                  .join(', ') || null
              }
            />
          </dl>
        </CardContent>
      </Card>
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
                  <ActionRow key={action.captureSlug} action={action} />
                ))}
              </section>
            ))
          )}
        </CardContent>
      </Card>
    </div>
  )
}

function Field({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{value != null && value.length > 0 ? value : '—'}</dd>
    </div>
  )
}

function ActionRow({ action }: { action: NoahClinicalReviewAction }) {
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
      {action.parseRejections?.map((rejection, index) => (
        <p
          key={`${rejection.reason}-${rejection.byteSize}-${index}`}
          className="text-muted-foreground mt-2 text-sm"
        >
          Parse rejected: {rejection.reason} ({rejection.byteSize} bytes).
        </p>
      ))}
      {action.presentation === 'stub' ? (
        <p className="text-muted-foreground mt-2 text-sm">
          {action.stubReason === 'private' ? 'Private data, not displayed.' : 'Not displayed.'}
        </p>
      ) : (
        <div className="mt-2">
          {action.shortened === true ? (
            <p className="text-muted-foreground mb-2 text-sm">The public document was shortened.</p>
          ) : null}
          {action.publicDocument != null ? <PublicTree value={action.publicDocument} /> : null}
        </div>
      )}
    </article>
  )
}

function PublicTree({ value }: { value: NoahEsPublicValue }) {
  if (value == null || typeof value !== 'object') {
    return <span className="text-sm">{value == null ? '—' : String(value)}</span>
  }
  if (Array.isArray(value)) {
    return (
      <ul className="list-disc pl-4">
        {value.map((item, index) => (
          <li key={index}>
            <PublicTree value={item} />
          </li>
        ))}
      </ul>
    )
  }
  return (
    <dl className="grid gap-1">
      {Object.entries(value).map(([key, child]) => (
        <div key={key}>
          <dt className="text-muted-foreground text-xs">{key}</dt>
          <dd>
            <PublicTree value={child} />
          </dd>
        </div>
      ))}
    </dl>
  )
}
