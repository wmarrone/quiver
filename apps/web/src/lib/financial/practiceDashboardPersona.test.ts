import { resolvePracticeDashboardPersona } from '@/lib/financial/practiceDashboardPersona'
import { describe, expect, it } from 'vitest'

describe('resolvePracticeDashboardPersona', () => {
  it('returns manager when isAdmin is true', () => {
    expect(resolvePracticeDashboardPersona({ isAdmin: true, isProvider: false })).toBe('manager')
  })

  it('returns manager when isAdmin and isProvider are both true', () => {
    expect(resolvePracticeDashboardPersona({ isAdmin: true, isProvider: true })).toBe('manager')
  })

  it('returns provider when isProvider is true and isAdmin is false', () => {
    expect(resolvePracticeDashboardPersona({ isAdmin: false, isProvider: true })).toBe('provider')
  })

  it('returns pcc when neither admin nor provider', () => {
    expect(resolvePracticeDashboardPersona({ isAdmin: false, isProvider: false })).toBe('pcc')
  })
})
