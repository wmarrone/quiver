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
  invoicesListPath?: string
  paymentsListPath?: string
}

export function PatientDetailView({
  patientSlug,
  backPath = '/clinical-review',
  invoicesListPath = '/clinical-review/invoices',
  paymentsListPath = '/clinical-review/payments',
}: PatientDetailViewProps) {
  const detailQuery = useCdrPatient(patientSlug)
  const sessionQuery = useSessionQuery()
  const showSyncClinicalMeasures = isOperatorSession(
    sessionQuery.data?.principal,
    sessionQuery.data?.impersonation ?? null,
  )

  if (detailQuery.isLoading) {
    return <Skeleton className="h-96 w-full" />
  }

  if (detailQuery.isError || detailQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Patient not found.
      </p>
    )
  }

  const data = detailQuery.data
  const joinedName = [data.patient.givenName, data.patient.familyName].filter(Boolean).join(' ')
  const name = data.patient.displayFullName ?? (joinedName.length > 0 ? joinedName : '—')

  return (
    <div className="flex flex-col gap-4">
      <div data-slug={data.patient.slug}>
        <Link className="text-primary text-sm hover:underline" to={backPath}>
          ← Back to patients
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{name}</h1>
      </div>
      <DemographicsCard data={data} />
      <PoliciesCard data={data} />
      <VisitsCard data={data} />
      <InvoicesCard data={data} invoicesListPath={invoicesListPath} />
      <PaymentsCard
        data={data}
        paymentsListPath={paymentsListPath}
        invoicesBasePath={invoicesListPath.replace(/\/invoices\/?$/, '/invoices')}
      />
      <DevicesCard data={data} />
      <MeasuresCard data={data} showSyncClinicalMeasures={showSyncClinicalMeasures} />
    </div>
  )
}
