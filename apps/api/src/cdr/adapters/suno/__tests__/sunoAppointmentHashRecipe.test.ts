import { describe, expect, it } from 'vitest'
import {
  buildSunoAppointmentV1HashInput,
  hashSunoAppointmentV1Payload,
} from '../sunoAppointmentHashRecipe'

const sampleAppointment = {
  id: 1001,
  start_moment: '2024-07-12T12:00:00-05:00',
  end_moment: '2024-07-12T13:00:00-05:00',
  status: 99,
  start_date_display: '07/12/2024',
  status_display: 'Completed',
  statuses: [
    { created_at: '2024-07-12T11:22:56-05:00', value: 2 },
    { created_at: '2024-07-12T11:25:23-05:00', value: 5 },
    { created_at: '2024-07-12T11:43:53-05:00', value: 99 },
  ],
  patient: { id: 2001, first_name: 'Synthetic', last_name: 'Patient' },
  type: { id: 9620, name: 'Synthetic Type' },
}

describe('sunoAppointmentHashRecipe', () => {
  it('allowlists core appointment fields', () => {
    const input = buildSunoAppointmentV1HashInput(sampleAppointment)
    expect(input).toMatchObject({
      id: sampleAppointment.id,
      start_moment: sampleAppointment.start_moment,
      status: sampleAppointment.status,
    })
    expect(input).not.toHaveProperty('start_date_display')
    expect(input).not.toHaveProperty('status_display')
  })

  it('canonicalizes statuses by created_at', () => {
    const statuses = sampleAppointment.statuses.slice()
    const reordered = {
      ...sampleAppointment,
      statuses: [...statuses].reverse(),
    }
    const original = hashSunoAppointmentV1Payload(sampleAppointment)
    const shuffled = hashSunoAppointmentV1Payload(reordered)
    expect(original.hex).toBe(shuffled.hex)
  })

  it('prunes nested objects to id only', () => {
    const input = buildSunoAppointmentV1HashInput(sampleAppointment)
    expect(input?.patient).toEqual({ id: sampleAppointment.patient.id })
    expect(input?.type).toEqual({ id: sampleAppointment.type.id })
  })
})
