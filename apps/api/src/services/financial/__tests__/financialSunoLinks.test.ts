import { describe, expect, it } from 'vitest'
import { sunoAppointmentUrl, sunoPatientUrl } from '../financialSunoLinks'

describe('financialSunoLinks', () => {
  it('builds patient and appointment URLs from ehr ids, stripping a trailing slash', () => {
    expect(sunoPatientUrl('https://app.suno.tech/', '42')).toBe(
      'https://app.suno.tech/patients/42/',
    )
    expect(sunoAppointmentUrl('https://app.suno.tech', '42', '99')).toBe(
      'https://app.suno.tech/patients/42/appointments/99',
    )
  })

  it('returns null when the patient ehr id is missing', () => {
    expect(sunoPatientUrl('https://app.suno.tech', null)).toBeNull()
    expect(sunoAppointmentUrl('https://app.suno.tech', '', '99')).toBeNull()
  })
})
