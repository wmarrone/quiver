import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { tryIncrementGrantUse } from '../../../services/guest/workflowGrantService'

describe('tryIncrementGrantUse', () => {
  it('returns true when the conditional update affects a row', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 1 })
    const ok = await tryIncrementGrantUse({ query } as unknown as DataSource, 42, '1.2.3.4')
    expect(ok).toBe(true)
    expect(query).toHaveBeenCalledOnce()
    const sql = String(query.mock.calls[0]?.[0] ?? '')
    expect(sql).toContain('use_count')
    expect(sql).toContain('max_uses')
    expect(query.mock.calls[0]?.[1]).toEqual(['1.2.3.4', 42])
  })

  it('returns false when no row matches (exhausted / race)', async () => {
    const query = vi.fn().mockResolvedValue({ affectedRows: 0 })
    const ok = await tryIncrementGrantUse({ query } as unknown as DataSource, 9, null)
    expect(ok).toBe(false)
  })
})
