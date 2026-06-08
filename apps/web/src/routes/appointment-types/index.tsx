import { AppointmentTypeMappingAdmin } from '@/components/appointment-types/AppointmentTypeMappingAdmin'

export default function AppointmentTypesRoute() {
  return (
    <div className="flex w-full min-w-0 flex-col gap-4">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Appointment types</h1>
        <p className="text-muted-foreground text-sm">
          Map clinic appointment types to Quiver categories for reporting and VCP metrics.
        </p>
      </div>
      <AppointmentTypeMappingAdmin />
    </div>
  )
}
