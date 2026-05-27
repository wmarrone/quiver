import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { projectCdrVisitFromSunoAppointmentV1 } from '../sunoAppointmentProjections'

const appointmentsList = JSON.parse(
  readFileSync(
    join(process.cwd(), '../../_sandbox/hub-api-responses/appointments_list.json'),
    'utf8',
  ),
) as { results: unknown[] }

describe('sunoAppointmentProjections', () => {
  it('maps completed appointment from sandbox fixture', () => {
    const completed = appointmentsList.results.find(
      (r) => (r as { status?: number }).status === 99,
    ) as Record<string, unknown>
    const partial = projectCdrVisitFromSunoAppointmentV1(completed)
    expect(partial.status).toBe('completed')
    expect(partial.ehrStatusCode).toBe(99)
    expect(partial.startedAt).toBeInstanceOf(Date)
    expect(partial.endedAt).toBeInstanceOf(Date)
    expect(partial.ehrAppointmentTypeId).toBe(String((completed.type as { id: number }).id))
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

  it('sets deactivatedAt when is_active is false', () => {
    const partial = projectCdrVisitFromSunoAppointmentV1({
      id: 1,
      status: 2,
      is_active: false,
    })
    expect(partial.deactivatedAt).toBeInstanceOf(Date)
  })
})
