import { describe, expect, it } from 'vitest'
import type { CdrPatientDevice } from '../../../entities/CdrPatientDevice'
import { resolveDeviceForMeasure } from '../resolveDeviceForMeasure'

function device(partial: Partial<CdrPatientDevice> & { id: number }): CdrPatientDevice {
  return partial as CdrPatientDevice
}

describe('resolveDeviceForMeasure', () => {
  const observedAt = new Date('2024-06-15T10:00:00.000Z')

  it('matches by serial number first', () => {
    const devices = [
      device({
        id: 1,
        serialNumber: 'HA-123',
        ear: 2,
        observedAt: new Date('2024-01-01T00:00:00.000Z'),
      }),
    ]
    const match = resolveDeviceForMeasure({
      patientId: 1,
      observedAt,
      typeCode: 'AUDG',
      data: { audiometer: { serialNumber: 'HA-123' } },
      earSide: 'right',
      devices,
    })
    expect(match?.id).toBe(1)
  })

  it('matches aided REM by ear and observed_at window', () => {
    const devices = [
      device({
        id: 2,
        serialNumber: null,
        ear: 2,
        observedAt: new Date('2024-06-01T00:00:00.000Z'),
      }),
      device({
        id: 3,
        serialNumber: null,
        ear: 2,
        observedAt: new Date('2024-07-01T00:00:00.000Z'),
      }),
    ]
    const match = resolveDeviceForMeasure({
      patientId: 1,
      observedAt,
      typeCode: 'REMS',
      data: { earSide: 'right', curves: [] },
      earSide: 'right',
      devices,
    })
    expect(match?.id).toBe(2)
  })
})
