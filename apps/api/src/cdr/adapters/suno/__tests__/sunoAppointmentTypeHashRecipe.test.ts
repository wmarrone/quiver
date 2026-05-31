import { describe, expect, it } from 'vitest'
import {
  buildSunoAppointmentTypeV1HashInput,
  hashSunoAppointmentTypeV1Payload,
} from '../sunoAppointmentTypeHashRecipe'

const fixtureType = {
  id: 9850,
  name: 'Annual Evaluation',
  color: '#417505',
  default_duration: '00:45:00',
  general_type: 2,
  is_web_schedule: false,
  ws_title: null,
  ws_description: null,
  ws_configuration: null,
  is_clinic_schedule: true,
  limit_to_appointment_blocks: false,
  patient_visibility: 3,
}

describe('sunoAppointmentTypeHashRecipe', () => {
  it('builds stable hash input from sample type', () => {
    const input = buildSunoAppointmentTypeV1HashInput(fixtureType)
    expect(input).toMatchObject({
      id: 9850,
      name: 'Annual Evaluation',
      color: '#417505',
      default_duration: '00:45:00',
    })
  })

  it('produces identical hash for identical payload', () => {
    const a = hashSunoAppointmentTypeV1Payload(fixtureType)
    const b = hashSunoAppointmentTypeV1Payload({ ...fixtureType })
    expect(a.hex).toBe(b.hex)
  })

  it('different colors produce different hashes for same id', () => {
    const a = hashSunoAppointmentTypeV1Payload(fixtureType)
    const b = hashSunoAppointmentTypeV1Payload({ ...fixtureType, color: '#000000' })
    expect(a.hex).not.toBe(b.hex)
  })
})
