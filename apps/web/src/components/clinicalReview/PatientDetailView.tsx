import { DemographicsCard } from '@/components/clinicalReview/PatientDetail/DemographicsCard'
import { PoliciesCard } from '@/components/clinicalReview/PatientDetail/PoliciesCard'
import { RawPayloadViewer } from '@/components/clinicalReview/PatientDetail/RawPayloadViewer'
import { useCdrPatient } from '@/hooks/useCdrPatients'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Link } from 'react-router-dom'

type PatientDetailViewProps = {
  patientSlug: string
  backPath?: string
}

export function PatientDetailView({
  patientSlug,
  backPath = '/clinical-review',
}: PatientDetailViewProps) {
  const detailQuery = useCdrPatient(patientSlug)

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
  const name =
    data.patient.displayFullName ?? (joinedName.length > 0 ? joinedName : data.patient.slug)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <Link className="text-primary text-sm hover:underline" to={backPath}>
          ← Back to patients
        </Link>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{name}</h1>
      </div>
      <DemographicsCard data={data} />
      <PoliciesCard data={data} />
      <RawPayloadViewer data={data} />
    </div>
  )
}
