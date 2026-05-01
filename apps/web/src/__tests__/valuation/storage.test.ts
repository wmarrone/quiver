import { describe, expect, it, beforeEach, vi } from 'vitest'
import {
  broadcastValuationStorage,
  getValuationStorageVersion,
  loadEpaMultipliers,
  loadFullSnapshot,
  loadParameterOverrides,
  saveEpaMultipliers,
  saveParameterOverrides,
  savePnlSummaryDeltas,
  subscribeValuationStorage,
} from '@/lib/valuation/storage'

beforeEach(() => {
  localStorage.clear()
})

describe('valuation storage', () => {
  it('round-trips parameter overrides with numeric keys', () => {
    saveParameterOverrides('small', { 2: 2.25 })
    expect(loadParameterOverrides('small')).toEqual({ 2: 2.25 })
  })

  it('round-trips PnL summary deltas', () => {
    const d = { 1: 100, 2: 200, 4: 0, 5: 0, 6: 0, 7: 0, 10: 5, 12: 20 }
    savePnlSummaryDeltas('large', d)
    const raw = localStorage.getItem('pnlsummary_large')
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!) as Record<string, number>
    expect(parsed['1']).toBe(100)
  })

  it('broadcasts custom event and bumps version for subscribers', () => {
    const cb = vi.fn()
    const unsub = subscribeValuationStorage(cb)
    const v0 = getValuationStorageVersion()
    broadcastValuationStorage('parameter_small')
    expect(getValuationStorageVersion()).toBeGreaterThan(v0)
    expect(cb).toHaveBeenCalled()
    unsub()
  })

  it('loadFullSnapshot includes all slices', () => {
    saveParameterOverrides('small', { 3: 2 })
    savePnlSummaryDeltas('small', { 1: 1, 2: 2, 4: 0, 5: 0, 6: 0, 7: 0, 10: 10, 12: 12 })
    const snap = loadFullSnapshot()
    expect(snap.parameter_small).toEqual({ 3: 2 })
    expect(snap.pnlsummary_small?.[10]).toBe(10)
  })

  it('loadEpaMultipliers falls back to defaults', () => {
    expect(loadEpaMultipliers()).toEqual([5, 6, 7, 8, 9, 10])
  })

  it('round-trips EPA multipliers', () => {
    saveEpaMultipliers([3, 4])
    expect(loadEpaMultipliers()).toEqual([3, 4])
  })

  it('loadFullSnapshot uses null for unset parameter_* keys', () => {
    const snap = loadFullSnapshot()
    expect(snap.parameter_small).toBeNull()
    expect(snap.parameter_large).toBeNull()
    expect(snap.parameter_multi).toBeNull()
  })

  it('storage event notifies subscribers and bumps version', () => {
    const cb = vi.fn()
    const unsub = subscribeValuationStorage(cb)
    const v0 = getValuationStorageVersion()
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'parameter_small',
        storageArea: localStorage,
      }),
    )
    expect(getValuationStorageVersion()).toBeGreaterThan(v0)
    expect(cb).toHaveBeenCalled()
    unsub()
  })
})
