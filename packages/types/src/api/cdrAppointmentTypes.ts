import type { PayerChannelKey } from '../payerChannels.js'
import type { QuiverAppointmentTypeKey } from '../quiverAppointmentTypes.js'

export type CdrAppointmentTypeMappingRow = {
  slug: string
  name: string
  color: string | null
  defaultDurationSeconds: number | null
  quiverAppointmentTypeKey: QuiverAppointmentTypeKey | null
  payerChannel: PayerChannelKey | null
}

export type CdrAppointmentTypeMappingListResponse = {
  types: readonly CdrAppointmentTypeMappingRow[]
  mappedCount: number
  totalCount: number
}

/** Partial PATCH — only provided fields are updated. */
export type PatchCdrAppointmentTypeMappingRequest = {
  quiverAppointmentTypeKey?: QuiverAppointmentTypeKey | null
  payerChannel?: PayerChannelKey | null
}
