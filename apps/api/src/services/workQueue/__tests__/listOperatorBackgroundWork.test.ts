import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { listOperatorBackgroundWork } from '../scheduledWorkQueue'

function statusValues(status: unknown): string[] {
  if (status == null || typeof status !== 'object') return []
  const op = status as { _value?: unknown; value?: unknown }
  const list = op._value ?? op.value
  return Array.isArray(list) ? list.map(String) : []
}

describe('listOperatorBackgroundWork', () => {
  it('keeps an old pending row after 100 newer finished rows from another practice', async () => {
    const pending = {
      id: 1,
      slug: 'waiting',
      orgId: 4,
      kind: 'vcp.recompute_visit_dates' as const,
      status: 'pending' as const,
      outcome: null,
      attempt: 0,
      availableAt: new Date('2026-09-01T00:00:00.000Z'),
      claimedAt: null,
      finishedAt: null,
      lastError: null,
      resultCounts: null,
    }
    const finished = Array.from({ length: 100 }, (_, index) => ({
      id: 1000 + index,
      slug: `done-${index}`,
      orgId: 9,
      kind: (index === 0 ? 'vcp.recompute_visit_dates' : 'vcp.precompute') as
        | 'vcp.recompute_visit_dates'
        | 'vcp.precompute',
      status: 'succeeded' as const,
      outcome: 'completed',
      attempt: 1,
      availableAt: new Date('2026-09-22T00:00:00.000Z'),
      claimedAt: null,
      finishedAt: new Date('2026-09-22T01:00:00.000Z'),
      lastError: null,
      resultCounts: { visitRowsUpdated: 12, hoursCells: 3, cohortMonths: 2, snapshotCells: 4 },
    }))
    const rows = [pending, ...finished]
    const find = vi.fn(async (options: { where: { status?: unknown }; take?: number }) => {
      const wanted = statusValues(options.where.status)
      const matched = rows.filter((row) => wanted.includes(row.status))
      return options.take == null ? matched : matched.slice(0, options.take)
    })
    const ds = {
      getRepository: (entity: { name?: string }) => {
        if (entity.name === 'Org') {
          return {
            find: async () => [
              { id: 4, slug: 'river', name: 'River Hearing' },
              { id: 9, slug: 'north-clinic', name: 'North Clinic' },
            ],
          }
        }
        return { find }
      },
    } as unknown as DataSource

    const items = await listOperatorBackgroundWork(ds)

    expect(items.find((item) => item.slug === 'waiting')).toMatchObject({
      orgSlug: 'river',
      orgName: 'River Hearing',
    })
    expect(items.some((item) => item.orgName === 'North Clinic')).toBe(true)
    expect(find.mock.calls.some((call) => call[0].take === 100)).toBe(true)
    const visit = finished[0]!
    const shown = items.find((item) => item.slug === visit.slug)
    expect(shown?.kind).toBe('vcp.recompute_visit_dates')
    expect(shown?.resultCounts).toMatchObject({ visitRowsUpdated: 12 })
  })
})
