import { describe, expect, it } from 'vitest'
import { closeRateFromChannel } from '../vcpPlannerDerivedRates'

describe('closeRateFromChannel', () => {
  it('is closed new patients over TPA plus private, rounded to two decimals', () => {
    expect(
      closeRateFromChannel({
        closedCountActual: 4,
        newPatientTpaCountActual: 2,
        newPatientPrivateCountActual: 8,
      }),
    ).toBe(40)
  })

  it('is null when the channel has no new patients or no closed count', () => {
    expect(
      closeRateFromChannel({
        closedCountActual: 0,
        newPatientTpaCountActual: 0,
        newPatientPrivateCountActual: 0,
      }),
    ).toBeNull()
    expect(
      closeRateFromChannel({
        closedCountActual: null,
        newPatientTpaCountActual: 3,
        newPatientPrivateCountActual: 1,
      }),
    ).toBeNull()
  })
})
