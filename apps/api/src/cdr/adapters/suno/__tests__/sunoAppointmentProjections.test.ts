import { describe, expect, it } from 'vitest'
import { projectCdrVisitFromSunoAppointmentV1 } from '../sunoAppointmentProjections'

const completedAppointment = {
  id: 1001,
  start_moment: '2024-07-12T12:00:00-05:00',
  end_moment: '2024-07-12T13:00:00-05:00',
  status: 99,
  statuses: [
    { created_at: '2024-07-12T11:22:56-05:00', value: 2 },
    { created_at: '2024-07-12T11:25:23-05:00', value: 5 },
    { created_at: '2024-07-12T11:43:53-05:00', value: 99 },
  ],
  type: { id: 9620, name: 'Synthetic Type' },
}

describe('sunoAppointmentProjections', () => {
  it('maps completed appointment with status timeline', () => {
    const partial = projectCdrVisitFromSunoAppointmentV1(completedAppointment)
    expect(partial.status).toBe('completed')
    expect(partial.ehrStatusCode).toBe(99)
    expect(partial.startedAt).toBeInstanceOf(Date)
    expect(partial.endedAt).toBeInstanceOf(Date)
    expect(partial.ehrAppointmentTypeId).toBe('9620')
  })

  it('maps rescheduled status code 7', () => {
    const partial = projectCdrVisitFromSunoAppointmentV1({ id: 1, status: 7 })
    expect(partial.status).toBe('rescheduled')
  })

  it('maps canceled status code 3', () => {
    const partial = projectCdrVisitFromSunoAppointmentV1({ id: 1, status: 3 })
    expect(partial.status).toBe('canceled')
  })

  it('passes through notes', () => {
    const partial = projectCdrVisitFromSunoAppointmentV1({
      id: 1,
      status: 2,
      notes: 'Patient prefers afternoon',
    })
    expect(partial.notes).toBe('Patient prefers afternoon')
  })

  it('omits deactivatedAt for is_active and canceled — tombstones are discarded_at only', () => {
    expect(
      'deactivatedAt' in
        projectCdrVisitFromSunoAppointmentV1({
          id: 1,
          status: 2,
          is_active: false,
        }),
    ).toBe(false)
    expect(
      'deactivatedAt' in
        projectCdrVisitFromSunoAppointmentV1({
          id: 2,
          status: 3,
          is_active: true,
        }),
    ).toBe(false)
  })
})
