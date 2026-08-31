import { describe, expect, it, vi } from 'vitest'
import { createHarvestHeartbeat } from '../harvestHeartbeat'
import { LostOrgIngestLeaseError } from '../orgIngestLease'

describe('createHarvestHeartbeat', () => {
  it('flushes on force and skips a second tick inside the interval', async () => {
    const flush = vi.fn().mockResolvedValue(undefined)
    const hb = createHarvestHeartbeat(flush, 60_000)
    await hb.tick(true)
    await hb.tick()
    expect(flush).toHaveBeenCalledTimes(1)
  })

  it('swallows a flush error so the harvest walk continues', async () => {
    const flush = vi.fn().mockRejectedValue(new Error('db blip'))
    const hb = createHarvestHeartbeat(flush, 60_000)
    await expect(hb.tick(true)).resolves.toBeUndefined()
    await hb.tick(true)
    expect(flush).toHaveBeenCalledTimes(2)
  })

  it('rethrows LostOrgIngestLeaseError so that harvest aborts', async () => {
    const flush = vi.fn().mockRejectedValue(new LostOrgIngestLeaseError(3, 'tick-1'))
    const hb = createHarvestHeartbeat(flush, 60_000)
    await expect(hb.tick(true)).rejects.toBeInstanceOf(LostOrgIngestLeaseError)
  })

  it('flushes again after the interval elapses', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-08-29T00:00:00.000Z'))
    const flush = vi.fn().mockResolvedValue(undefined)
    const hb = createHarvestHeartbeat(flush, 30_000)
    await hb.tick(true)
    vi.setSystemTime(new Date('2026-08-29T00:00:31.000Z'))
    await hb.tick()
    expect(flush).toHaveBeenCalledTimes(2)
    vi.useRealTimers()
  })
})
