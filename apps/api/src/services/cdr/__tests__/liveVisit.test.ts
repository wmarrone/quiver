import { IsNull } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { isLiveVisitForPatient, liveAppointmentType, liveVisitWhere } from '../liveVisit'

describe('liveVisit shared rules (QVR-245)', () => {
  it('liveVisitWhere pins orgId, patientId, and deactivatedAt IS NULL', () => {
    expect(liveVisitWhere(42, 700)).toEqual({
      orgId: 42,
      patientId: 700,
      deactivatedAt: IsNull(),
    })
  })

  it('isLiveVisitForPatient accepts only live rows bound to the given patient', () => {
    expect(isLiveVisitForPatient({ patientId: 700, deactivatedAt: null }, 700)).toBe(true)
    expect(
      isLiveVisitForPatient(
        { patientId: 700, deactivatedAt: new Date('2026-12-01T00:00:00Z') },
        700,
      ),
    ).toBe(false)
    expect(isLiveVisitForPatient({ patientId: 701, deactivatedAt: null }, 700)).toBe(false)
    expect(isLiveVisitForPatient(null, 700)).toBe(false)
  })

  it('liveAppointmentType returns only non-deactivated appointment types', () => {
    const live = {
      name: 'Hearing Test',
      deactivatedAt: null,
      quiverAppointmentTypeKey: 'hearing_test',
    }
    const dead = {
      name: 'Retired Type',
      deactivatedAt: new Date('2026-11-01T00:00:00Z'),
      quiverAppointmentTypeKey: 'hearing_test',
    }
    expect(liveAppointmentType({ appointmentType: live })).toBe(live)
    expect(liveAppointmentType({ appointmentType: dead })).toBeNull()
    expect(liveAppointmentType({ appointmentType: null })).toBeNull()
    expect(liveAppointmentType({})).toBeNull()
  })
})
