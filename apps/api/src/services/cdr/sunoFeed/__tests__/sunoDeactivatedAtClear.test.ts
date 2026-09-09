import { describe, expect, it } from 'vitest'
import {
  shouldClearSunoApiDeactivatedAt,
  SUNO_EHR_SYSTEM_CODE,
} from '../sunoDeactivatedAtClear'

describe('shouldClearSunoApiDeactivatedAt', () => {
  it('clears suno rows with a harvest stamp and no csv stamp', () => {
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: SUNO_EHR_SYSTEM_CODE,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: null,
      }),
    ).toBe(true)
  })

  it('leaves a feed-stamped tombstone alone', () => {
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: SUNO_EHR_SYSTEM_CODE,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: new Date('2026-09-04T00:00:00.000Z'),
      }),
    ).toBe(false)
  })

  it('leaves non-suno and already-null rows alone', () => {
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: 2,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: null,
      }),
    ).toBe(false)
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: SUNO_EHR_SYSTEM_CODE,
        deactivatedAt: null,
        csvSourceUpdatedAt: null,
      }),
    ).toBe(false)
  })
})
