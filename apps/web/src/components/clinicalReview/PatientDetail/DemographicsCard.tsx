import { RawPayloadTrigger } from '@/components/clinicalReview/PatientDetail/RawPayloadTrigger'
import { formatDate } from '@/lib/format'
import type { CdrPatientLiveDetailResponse } from '@quiver/types'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div>
      <dt className="text-muted-foreground text-xs">{label}</dt>
      <dd className="text-sm">{value ?? '—'}</dd>
    </div>
  )
}

export function DemographicsCard({ data }: { data: CdrPatientLiveDetailResponse }) {
  const p = data.patient
  const clinicLabel =
    data.preferredClinic?.name ??
    (p.preferredClinicEhrId != null ? `Unknown clinic (EHR id: ${p.preferredClinicEhrId})` : null)
  const providerLabel =
    data.preferredProvider?.fullName ??
    (p.preferredProviderEhrId != null
      ? `Unknown provider (EHR id: ${p.preferredProviderEhrId})`
      : null)

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4 space-y-0">
        <CardTitle>Demographics</CardTitle>
        <RawPayloadTrigger
          title="Patient raw payload"
          recordLabel={p.displayFullName ?? p.ehrId ?? 'Patient'}
          recordSlug={p.slug}
          rawPayloadAccess={data.rawPayloadAccess}
          latestCapture={data.latestCapture}
        />
      </CardHeader>
      <CardContent>
        <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="Given name" value={p.givenName} />
          <Field label="Family name" value={p.familyName} />
          <Field label="Preferred name" value={p.preferredName} />
          <Field
            label="Date of birth"
            value={p.dateOfBirth != null ? formatDate(p.dateOfBirth) : null}
          />
          <Field label="Sex" value={p.sex} />
          <Field label="Gender" value={p.gender} />
          <Field label="Email" value={p.email} />
          <Field label="Phone" value={p.phone} />
          <Field
            label="Address"
            value={
              [p.addressLine1, p.city, p.state, p.postalCode].filter(Boolean).join(', ') || null
            }
          />
          <Field label="Preferred clinic" value={clinicLabel} />
          <Field label="Preferred provider" value={providerLabel} />
          <Field label="EHR id" value={p.ehrId} />
        </dl>
      </CardContent>
    </Card>
  )
}
