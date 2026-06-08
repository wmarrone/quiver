import { LocationList } from '@/components/locations/LocationList'

export default function OrgLocationsRoute() {
  return (
    <div className="w-full">
      <LocationList
        reportingHoursPath="/reporting-hours"
        appointmentTypesPath="/appointment-types"
      />
    </div>
  )
}
