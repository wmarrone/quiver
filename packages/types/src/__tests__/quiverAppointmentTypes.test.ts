import { describe, expect, it } from 'vitest'
import {
  QUIVER_APPOINTMENT_TYPES,
  QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS,
  isQuiverAppointmentTypeKey,
} from '../quiverAppointmentTypes.js'

describe('QUIVER_APPOINTMENT_TYPES', () => {
  it('defines four standardized appointment types', () => {
    expect(QUIVER_APPOINTMENT_TYPES).toHaveLength(4)
    expect(QUIVER_APPOINTMENT_TYPES.map((t) => t.key)).toEqual([
      'testing',
      'fitting',
      'test_and_fit',
      'other',
    ])
  })

  it('identifies hearing test appointment keys', () => {
    expect(QUIVER_HEARING_TEST_APPOINTMENT_TYPE_KEYS).toEqual(['testing', 'test_and_fit'])
    expect(isQuiverAppointmentTypeKey('testing')).toBe(true)
    expect(isQuiverAppointmentTypeKey('fitting')).toBe(true)
    expect(isQuiverAppointmentTypeKey('invalid')).toBe(false)
  })
})
