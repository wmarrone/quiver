import { DemographicsCard } from '@/components/clinicalReview/PatientDetail/DemographicsCard'
import { DevicesCard } from '@/components/clinicalReview/PatientDetail/DevicesCard'
import { InvoicesCard } from '@/components/clinicalReview/PatientDetail/InvoicesCard'
import { PaymentsCard } from '@/components/clinicalReview/PatientDetail/PaymentsCard'
import { MeasuresCard } from '@/components/clinicalReview/PatientDetail/MeasuresCard'
import { NoahDeletedSection } from '@/components/clinicalReview/NoahDeletedSection'
import { PatientIntakeSection } from '@/components/clinicalReview/PatientIntake/PatientIntakeSection'
import { PoliciesCard } from '@/components/clinicalReview/PatientDetail/PoliciesCard'
import { VisitsCard } from '@/components/clinicalReview/PatientDetail/VisitsCard'
import { SessionSummary, StartDisplayButton } from '@/features/presenter'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { useNoahDeletedGranted } from '@/hooks/useNoahDeleted'
import { useSessionQuery } from '@/hooks/useSession'
import { isOperatorSession } from '@/lib/platformAdmin'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link, Navigate, useLocation } from 'react-router-dom'

type PatientDetailViewProps = {
  patientSlug: string
  backPath?: string
  appointmentsListPath?: string
  invoicesListPath?: string
  paymentsListPath?: string
}

function survivorPath(pathname: string, survivorSlug: string): string {
  const parts = pathname.split('/')
  parts[parts.length - 1] = encodeURIComponent(survivorSlug)
  return parts.join('/')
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
  const location = useLocation()
  const deletedGranted = useNoahDeletedGranted()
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
  if (data?.kind === 'merged') {
    return (
      <Navigate
        to={`${survivorPath(location.pathname, data.mergedIntoPatientSlug)}${location.search}`}
        replace
      />
    )
  }

  const live = data?.kind === 'patient' ? data : null
  const joinedName =
    live != null ? [live.patient.givenName, live.patient.familyName].filter(Boolean).join(' ') : ''
  const name =
    live != null
      ? (live.patient.displayFullName ?? (joinedName.length > 0 ? joinedName : '—'))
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
        {live != null && live.noahPatientNotice !== 'deleted_in_noah' ? (
          <div className="mt-3">
            <StartDisplayButton patientSlug={patientSlug} />
          </div>
        ) : null}
        {live?.noahPatientNotice === 'deleted_in_noah' ? (
          <p className="mt-1 text-sm font-medium">Patient deleted in Noah</p>
        ) : null}
      </div>
      {live != null ? (
        <>
          <DemographicsCard data={live} />
          <PoliciesCard data={live} />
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
          <SessionSummary patientSlug={patientSlug} />
          <MeasuresCard data={live} showSyncClinicalMeasures={showSyncClinicalMeasures} />
          {live.patientIntakeViewEnabled === true ? (
            <PatientIntakeSection patientSlug={patientSlug} enabled />
          ) : null}
          {deletedGranted ? <NoahDeletedSection patientSlug={patientSlug} /> : null}
        </>
      ) : (
        <>
          <Skeleton className="h-40 w-full" />
          <Skeleton className="h-24 w-full" />
        </>
      )}
    </div>
  )
}
