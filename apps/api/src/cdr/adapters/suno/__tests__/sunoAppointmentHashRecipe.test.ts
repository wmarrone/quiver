import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  buildSunoAppointmentV1HashInput,
  hashSunoAppointmentV1Payload,
} from '../sunoAppointmentHashRecipe'

const appointmentsList = JSON.parse(
  readFileSync(
    join(process.cwd(), '../../_sandbox/hub-api-responses/appointments_list.json'),
    'utf8',
  ),
) as { results: unknown[] }

const first = appointmentsList.results[0] as Record<string, unknown>

describe('sunoAppointmentHashRecipe', () => {
  it('allowlists core appointment fields', () => {
    const input = buildSunoAppointmentV1HashInput(first)
    expect(input).toMatchObject({
      id: first.id,
      start_moment: first.start_moment,
      status: first.status,
    })
    expect(input).not.toHaveProperty('start_date_display')
    expect(input).not.toHaveProperty('status_display')
  })

  it('canonicalizes statuses by created_at', () => {
    const statuses = (first.statuses as Array<{ created_at: string; value: number }>).slice()
    const reordered = {
      ...first,
      statuses: [...statuses].reverse(),
    }
    const original = hashSunoAppointmentV1Payload(first)
    const shuffled = hashSunoAppointmentV1Payload(reordered)
    expect(original.hex).toBe(shuffled.hex)
  })

  it('prunes nested objects to id only', () => {
    const input = buildSunoAppointmentV1HashInput(first)
    expect(input?.patient).toEqual({ id: (first.patient as { id: number }).id })
    expect(input?.type).toEqual({ id: (first.type as { id: number }).id })
  })
})
