import { describe, expect, it, vi } from 'vitest'
import { pendingCapAllows } from '../documentPendingCap'

function manager(userCount: number, orgCount: number) {
  return {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('FOR UPDATE')) return []
      if (sql.includes('uploaded_by_user_id')) return [{ n: userCount }]
      return [{ n: orgCount }]
    }),
  }
}

describe('document pending cap', () => {
  it('QVR-167-AC18 allows 20 per user and 200 per org, and refuses the next', async () => {
    expect(await pendingCapAllows(manager(19, 0) as never, 1, 2)).toBe(true)
    expect(await pendingCapAllows(manager(20, 0) as never, 1, 2)).toBe(false)
    expect(await pendingCapAllows(manager(0, 200) as never, 1, 2)).toBe(false)
    const locked = manager(0, 0)
    await pendingCapAllows(locked as never, 1, 2)
    expect(locked.query).toHaveBeenCalledWith('SELECT id FROM `org` WHERE id = ? FOR UPDATE', [2])
  })
})
