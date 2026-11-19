import type { EntityManager } from 'typeorm'
import { describe, expect, it } from 'vitest'
import { KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID } from '../../../entities/RptOrgLocationMonthlyKpiSnapshot'
import { KpiHistoryMixedVersionError } from '../kpiHistoryVersions'
import { emptyMonthlyKpiPrimitives } from '../poolMonthlyKpiPrimitives'
import { upsertKpiHistoryMonth } from '../writeMonthlyKpiHistory'

describe('upsertKpiHistoryMonth', () => {
  it('throws inside the fence when location rows are on more than one version', async () => {
    const upserts: number[] = []
    const manager = {
      query: async () => [
        {
          holder: 'holder-1',
          expiresAt: new Date('2026-11-08T18:00:00.000Z'),
          dbNow: new Date('2026-11-08T17:00:00.000Z'),
        },
      ],
      getRepository: () => ({
        upsert: async (row: { locationId: number }) => {
          upserts.push(row.locationId)
        },
        find: async () => [
          {
            locationId: 1,
            computationVersion: 1,
            definitionVersion: 2,
            primitives: emptyMonthlyKpiPrimitives(),
          },
          {
            locationId: 2,
            computationVersion: 0,
            definitionVersion: 2,
            primitives: emptyMonthlyKpiPrimitives(),
          },
        ],
      }),
    }
    await expect(
      upsertKpiHistoryMonth(
        manager as unknown as EntityManager,
        4,
        { year: 2026, month: 10 },
        'holder-1',
        new Map([[1, emptyMonthlyKpiPrimitives()]]),
        1,
      ),
    ).rejects.toBeInstanceOf(KpiHistoryMixedVersionError)
    expect(upserts).not.toContain(KPI_HISTORY_PRACTICE_SLICE_LOCATION_ID)
  })
})
