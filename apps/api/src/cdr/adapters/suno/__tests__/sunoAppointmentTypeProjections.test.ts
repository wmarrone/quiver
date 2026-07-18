import { describe, expect, it } from 'vitest'
import {
  parseHmsToSeconds,
  projectCdrAppointmentTypeFromSunoV1,
} from '../sunoAppointmentTypeProjections'

describe('sunoAppointmentTypeProjections', () => {
  it('parseHmsToSeconds converts HH:MM:SS', () => {
    expect(parseHmsToSeconds('01:00:00')).toBe(3600)
    expect(parseHmsToSeconds('00:15:00')).toBe(900)
  })

  it('parseHmsToSeconds returns null for invalid input', () => {
    expect(parseHmsToSeconds('')).toBeNull()
    expect(parseHmsToSeconds('bad')).toBeNull()
    expect(parseHmsToSeconds('00:99:00')).toBeNull()
  })

  it('preserves general_type 100 on ehrGeneralType', () => {
    const partial = projectCdrAppointmentTypeFromSunoV1({
      id: 10411,
      name: 'Auto-created web scheduler appointment type',
      general_type: 100,
      is_web_schedule: true,
      default_duration: '01:00:00',
      patient_visibility: 3,
    })
    expect(partial.ehrGeneralType).toBe(100)
    expect(partial.isWebSchedule).toBe(true)
  })

  it('never sets quiverAppointmentTypeKey or payerChannel', () => {
    const partial = projectCdrAppointmentTypeFromSunoV1({
      id: 9850,
      name: 'Annual Evaluation',
      general_type: 2,
      default_duration: '00:45:00',
    })
    expect(partial).not.toHaveProperty('quiverAppointmentTypeKey')
    expect(partial).not.toHaveProperty('payerChannel')
  })
})
