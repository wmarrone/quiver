import { describe, expect, it } from 'vitest'
import {
  buildSunoDeviceSlimCapture,
  projectCdrPatientDeviceFromSunoV1,
} from '../sunoDeviceProjections'
import { hashSunoDeviceV1Payload } from '../sunoDeviceHashRecipe'

describe('sunoDeviceProjections', () => {
  it('projects device fields and strips embedded patient PHI', () => {
    const payload = {
      id: 452560,
      description: 'Starkey Genesis AI 24 MRIC R Demo',
      serial_number: '241757767',
      ear: 'R',
      delivered_at: '2024-06-01T12:00:00Z',
      is_active: true,
      patient: {
        id: 441094,
        first_name: 'James',
        last_name: 'Hendricks',
        email: 'secret@example.com',
      },
    }
    const partial = projectCdrPatientDeviceFromSunoV1(payload)
    expect(partial.ehrId).toBe('452560')
    expect(partial.model).toBe('Starkey Genesis AI 24 MRIC R Demo')
    expect(partial.serialNumber).toBe('241757767')
    expect(partial.ear).toBe(2)
    expect(partial.observedAt?.toISOString()).toBe('2024-06-01T12:00:00.000Z')

    const slim = buildSunoDeviceSlimCapture(payload)
    expect(slim?.patient).toEqual({ id: '441094' })
    expect(slim).not.toHaveProperty('first_name')
  })

  it('hashes slim device payload ignoring bloated patient object', () => {
    const base = {
      id: 1,
      serial_number: 'ABC',
      ear: 'L',
      patient: { id: 99, first_name: 'Jane' },
    }
    const variant = {
      ...base,
      patient: { id: 99, first_name: 'Different' },
    }
    expect(hashSunoDeviceV1Payload(base).hex).toBe(hashSunoDeviceV1Payload(variant).hex)
  })
})
