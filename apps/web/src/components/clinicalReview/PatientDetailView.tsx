import { DemographicsCard } from '@/components/clinicalReview/PatientDetail/DemographicsCard'
import { DevicesCard } from '@/components/clinicalReview/PatientDetail/DevicesCard'
import { InvoicesCard } from '@/components/clinicalReview/PatientDetail/InvoicesCard'
import { PaymentsCard } from '@/components/clinicalReview/PatientDetail/PaymentsCard'
import { MeasuresCard } from '@/components/clinicalReview/PatientDetail/MeasuresCard'
import { PoliciesCard } from '@/components/clinicalReview/PatientDetail/PoliciesCard'
import { VisitsCard } from '@/components/clinicalReview/PatientDetail/VisitsCard'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link } from 'react-router-dom'

type PatientDetailViewProps = {
  patientSlug: string
  backPath?: string
  appointmentsListPath?: string
  invoicesListPath?: string
  paymentsListPath?: string
}

export function PatientDetailView({
  patientSlug,
  backPath = '/clinical-review',
  appointmentsListPath = '/clinical-review/appointments',
  invoicesListPath = '/clinical-review/invoices',
  paymentsListPath = '/clinical-review/payments',
}: PatientDetailViewProps) {
  const detailQuery = useCdrPatient(patientSlug)
  const sessionQuery = useSessionQuery()
  const showSyncClinicalMeasures = isOperatorSession(
    sessionQuery.data?.principal,
    sessionQuery.data?.impersonation ?? null,
  )

  if (detailQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Patient not found.
      </p>
    )
  }

  const data = detailQuery.data
  const joinedName =
    data != null ? [data.patient.givenName, data.patient.familyName].filter(Boolean).join(' ') : ''
  const name =
    data != null
      ? (data.patient.displayFullName ?? (joinedName.length > 0 ? joinedName : '—'))
      : null

  return (
    <div className="flex flex-col gap-4">
      <div data-slug={patientSlug}>
        <Link className="text-primary text-sm hover:underline" to={backPath}>
          ← Back to patients
        </Link>
        {name != null ? (
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">{name}</h1>
        ) : (
          <Skeleton className="mt-2 h-8 w-64" />
        )}
      </div>
      {data != null ? <DemographicsCard data={data} /> : <Skeleton className="h-40 w-full" />}
      {data != null ? <PoliciesCard data={data} /> : <Skeleton className="h-24 w-full" />}
      <VisitsCard
        key={`${patientSlug}-visits`}
        patientSlug={patientSlug}
        appointmentsListPath={appointmentsListPath}
      />
      <InvoicesCard
        key={`${patientSlug}-invoices`}
        patientSlug={patientSlug}
        invoicesListPath={invoicesListPath}
      />
      <PaymentsCard
        key={`${patientSlug}-payments`}
        patientSlug={patientSlug}
        paymentsListPath={paymentsListPath}
        invoicesBasePath={invoicesListPath.replace(/\/invoices\/?$/, '/invoices')}
      />
      <DevicesCard
        key={`${patientSlug}-devices`}
        patientSlug={patientSlug}
        invoicesListPath={invoicesListPath}
      />
      {data != null ? (
        <MeasuresCard data={data} showSyncClinicalMeasures={showSyncClinicalMeasures} />
      ) : (
        <Skeleton className="h-40 w-full" />
      )}
    </div>
  )
}
