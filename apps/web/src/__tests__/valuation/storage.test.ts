import { describe, expect, it, beforeEach, vi } from 'vitest'
import {
  broadcastValuationStorage,
  getValuationStorageVersion,
  loadEpaMultipliers,
  loadFullSnapshot,
  loadOverrides,
  loadPnlSummaryState,
  saveEpaMultipliers,
  saveOverrides,
  savePnlSummaryState,
  subscribeValuationStorage,
} from '@/lib/valuation/storage'
import type { PnlSummaryState } from '@quiver/types'

beforeEach(() => {
  localStorage.clear()
})

describe('valuation storage', () => {
  it('round-trips overrides', () => {
    saveOverrides('small', { rates: { battery_sales: 2.25 } })
    expect(loadOverrides('small')).toEqual({ rates: { battery_sales: 2.25 } })
  })

  it('round-trips P&L summary state', () => {
    const d: PnlSummaryState = {
      improvement: {
        revenueDelta: 100,
        payrollSavings: 0,
        marketingSavings: 0,
        rentSavings: 0,
        otherOpexSavings: 0,
        revenueImprovementPct: 5,
      },
      proForma: { cogs: 200, cogsPct: 20 },
    }
    savePnlSummaryState('large', d)
    const raw = localStorage.getItem('valuation_pnl_large')
    expect(raw).toBeTruthy()
    const parsed = JSON.parse(raw!) as PnlSummaryState
    expect(parsed.improvement.revenueDelta).toBe(100)
  })

  it('broadcasts custom event and bumps version for subscribers', () => {
    const cb = vi.fn()
    const unsub = subscribeValuationStorage(cb)
    const v0 = getValuationStorageVersion()
    broadcastValuationStorage('valuation_overrides_small')
    expect(getValuationStorageVersion()).toBeGreaterThan(v0)
    expect(cb).toHaveBeenCalled()
    unsub()
  })

  it('loadFullSnapshot includes all slices', () => {
    saveOverrides('small', { fixed: { digital_marketing: 2 } })
    const pnl: PnlSummaryState = {
      improvement: {
        revenueDelta: 1,
        payrollSavings: 0,
        marketingSavings: 0,
        rentSavings: 0,
        otherOpexSavings: 0,
        revenueImprovementPct: 10,
      },
      proForma: { cogs: 2, cogsPct: 12 },
    }
    savePnlSummaryState('small', pnl)
    const snap = loadFullSnapshot()
    expect(snap.valuation_overrides_small).toEqual({ fixed: { digital_marketing: 2 } })
    expect(snap.valuation_pnl_small?.improvement.revenueImprovementPct).toBe(10)
  })

  it('loadEpaMultipliers falls back to defaults', () => {
    expect(loadEpaMultipliers()).toEqual([5, 6, 7, 8, 9, 10])
  })

  it('round-trips EPA multipliers', () => {
    saveEpaMultipliers([3, 4])
    expect(loadEpaMultipliers()).toEqual([3, 4])
  })

  it('loadFullSnapshot uses null for unset valuation_overrides_* keys', () => {
    const snap = loadFullSnapshot()
    expect(snap.valuation_overrides_small).toBeNull()
    expect(snap.valuation_overrides_large).toBeNull()
    expect(snap.valuation_overrides_multi).toBeNull()
  })

  it('storage event notifies subscribers and bumps version', () => {
    const cb = vi.fn()
    const unsub = subscribeValuationStorage(cb)
    const v0 = getValuationStorageVersion()
    window.dispatchEvent(
      new StorageEvent('storage', {
        key: 'valuation_overrides_small',
        storageArea: localStorage,
      }),
    )
    expect(getValuationStorageVersion()).toBeGreaterThan(v0)
    expect(cb).toHaveBeenCalled()
    unsub()
  })

  it('ignores legacy-shaped P&L JSON without improvement/proForma', () => {
    localStorage.setItem(
      'valuation_pnl_small',
      JSON.stringify({ 1: 1, 2: 2, 4: 0, 5: 0, 6: 0, 7: 0, 10: 10, 12: 12 }),
    )
    expect(loadPnlSummaryState('small')).toBeNull()
  })
})
