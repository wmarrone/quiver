import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  clearKnowledgeFailures,
  isKnowledgeLockedOut,
  recordKnowledgeFailure,
} from '../../../services/guest/guestVerificationService'
import { GuestVerificationAttempt } from '../../../entities/GuestVerificationAttempt'
import type { DataSource, EntityTarget } from 'typeorm'

type Row = {
  id: string
  grantId: number
  workflowAssignmentId: number
  mode: string
  secretHash: string
  attemptCount: number
  expiresAt: Date
}

describe('guest knowledge lockout', () => {
  let rows: Row[]
  let ds: DataSource

  beforeEach(() => {
    rows = []
    ds = {
      query: vi.fn(async () => undefined),
      getRepository: (entity: EntityTarget<object>) => {
        if (entity !== GuestVerificationAttempt) {
          throw new Error('unexpected entity')
        }
        return {
          findOne: async ({ where }: { where: { grantId: number; mode: string } }) =>
            rows.find((r) => r.grantId === where.grantId && r.mode === where.mode) ?? null,
          create: (data: Row) => data,
          save: async (row: Row) => {
            const idx = rows.findIndex((r) => r.id === row.id)
            if (idx >= 0) rows[idx] = row
            else rows.push(row)
            return row
          },
          delete: async (where: { id?: string; grantId?: number; mode?: string }) => {
            rows = rows.filter((r) => {
              if (where.id != null) return r.id !== where.id
              if (where.grantId != null && where.mode != null) {
                return !(r.grantId === where.grantId && r.mode === where.mode)
              }
              return true
            })
          },
        }
      },
    } as unknown as DataSource
  })

  it('locks out after 5 failures within the hour window', async () => {
    for (let i = 0; i < 5; i++) {
      await recordKnowledgeFailure(ds, 10, 20)
    }
    expect(await isKnowledgeLockedOut(ds, 10)).toBe(true)
  })

  it('clears failures after successful verification', async () => {
    await recordKnowledgeFailure(ds, 10, 20)
    await clearKnowledgeFailures(ds, 10)
    expect(await isKnowledgeLockedOut(ds, 10)).toBe(false)
    expect(rows).toHaveLength(0)
  })
})
