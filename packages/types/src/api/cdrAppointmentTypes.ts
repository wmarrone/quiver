import type { QuiverAppointmentTypeKey } from '../quiverAppointmentTypes.js'

export type CdrAppointmentTypeMappingRow = {
  slug: string
  name: string
  color: string | null
  defaultDurationSeconds: number | null
  quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null
}

export type CdrAppointmentTypeMappingListResponse = {
  types: readonly CdrAppointmentTypeMappingRow[]
  mappedCount: number
  totalCount: number
}

export type PatchCdrAppointmentTypeMappingRequest = {
  quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null
}
