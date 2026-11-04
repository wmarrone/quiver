import type { DataSource } from 'typeorm'
import { describe, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { resolveCohortDefinitionVersions } from '../resolveCohortDefinitionVersions'

function source(row: { n: number; nulls: number; minVersion: number | null }): DataSource {
  return {
    query: vi.fn().mockResolvedValue([row]),
  } as unknown as DataSource
}

describe('resolveCohortDefinitionVersions', () => {
  it('uses the deployed constant when every stored row is unstamped', async () => {
    const pair = await resolveCohortDefinitionVersions(
      source({ n: 2, nulls: 2, minVersion: null }),
      4,
      '2026-01',
      '2026-03',
    )
    expect(pair).toEqual({ oldVersion: DEFINITION_VERSION, newVersion: DEFINITION_VERSION })
  })

  it('records the minimum when stored versions differ', async () => {
    const pair = await resolveCohortDefinitionVersions(
      source({ n: 3, nulls: 0, minVersion: 1 }),
      4,
      '2026-01',
      '2026-01',
    )
    expect(pair.oldVersion).toBe(1)
    expect(pair.newVersion).toBe(DEFINITION_VERSION)
  })

  it('ignores a client version because the pair is not taken from the request', async () => {
    const query = vi.fn().mockResolvedValue([{ n: 0, nulls: 0, minVersion: null }])
    const pair = await resolveCohortDefinitionVersions(
      { query } as unknown as DataSource,
      4,
      '2026-01',
      '2026-01',
    )
    expect(pair.newVersion).toBe(DEFINITION_VERSION)
    expect(JSON.stringify(query.mock.calls)).not.toContain('999')
  })
})
