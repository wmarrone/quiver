import { DEFINITION_VERSION } from '@quiver/definitions'
import type { DataSource } from 'typeorm'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setCohortRecomputeClockForTests } from '../cohortRecomputeClock'
import { readCohortRecomputeStatus } from '../cohortRecomputeStatus'

const payload = {
  lockHolder: 'holder-1',
  from: '2026-01',
  to: '2026-01',
  actorUserId: 1,
  actorOrgId: 1,
  effectiveOrgId: 4,
  actingAsUserId: null,
  oldVersion: DEFINITION_VERSION,
  newVersion: DEFINITION_VERSION,
  environment: 'test',
  commitSha: null,
  runSlug: 'runslugrunslugrunslug1',
}

function db(work: unknown, completion?: unknown): DataSource {
  return {
    query: vi.fn(async (sql: string) => {
      if (sql.includes('scheduled_work_item')) return work
      return completion ?? []
    }),
  } as unknown as DataSource
}

describe('readCohortRecomputeStatus', () => {
  beforeEach(() => {
    setCohortRecomputeClockForTests(() => new Date('2026-06-01T12:00:00.000Z'))
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
  })

  it('returns null when the slug is not this org and kind', async () => {
    const body = await readCohortRecomputeStatus(db([]), 4, 'missingmissingmissingmi')
    expect(body).toBeNull()
  })

  it('reports failed when the completion details are not json', async () => {
    const body = await readCohortRecomputeStatus(
      db(
        [
          {
            slug: payload.runSlug,
            status: 'succeeded',
            outcome: 'completed',
            payloadJson: payload,
          },
        ],
        [{ details: '{' }],
      ),
      4,
      payload.runSlug,
    )
    expect(body?.status).toBe('failed')
    expect(body?.monthsVisited).toBeNull()
  })

  it('reports failed when the work row says succeeded and the completion does not', async () => {
    const body = await readCohortRecomputeStatus(
      db([
        { slug: payload.runSlug, status: 'succeeded', outcome: 'completed', payloadJson: payload },
      ]),
      4,
      payload.runSlug,
    )
    expect(body?.status).toBe('failed')
    expect(body?.monthsVisited).toBeNull()
  })

  it('keeps interrupted when the only completion says succeeded', async () => {
    const body = await readCohortRecomputeStatus(
      db(
        [
          {
            slug: payload.runSlug,
            status: 'interrupted',
            outcome: 'interrupted',
            payloadJson: payload,
          },
        ],
        [{ details: { outcome: 'succeeded', monthsVisited: 1, rowsDeleted: 0, rowsInserted: 2 } }],
      ),
      4,
      payload.runSlug,
    )
    expect(body).toMatchObject({
      status: 'interrupted',
      monthsVisited: 1,
      rowsDeleted: 0,
      rowsInserted: 2,
    })
  })

  it('compares the lock to the database clock when no test clock is set', async () => {
    setCohortRecomputeClockForTests(null)
    const query = vi.fn(async (sql: string) => {
      if (sql.includes('scheduled_work_item')) {
        return [{ slug: payload.runSlug, status: 'running', outcome: null, payloadJson: payload }]
      }
      if (sql.includes('audit_log')) return []
      if (sql.includes('NOW(3)')) return [{ now: new Date('2026-06-01T12:00:00.000Z') }]
      return []
    })
    const body = await readCohortRecomputeStatus(
      { query } as unknown as DataSource,
      4,
      payload.runSlug,
    )
    expect(body?.status).toBe('interrupted')
    expect(query.mock.calls.some((call) => String(call[0]).includes('NOW(3)'))).toBe(true)
  })

  it('reports interrupted when a pending row has no holder and the payload is a bad string', async () => {
    const body = await readCohortRecomputeStatus(
      db([{ slug: payload.runSlug, status: 'pending', outcome: null, payloadJson: '{' }]),
      4,
      payload.runSlug,
    )
    expect(body?.status).toBe('interrupted')
  })

  it('throws when the work status is not a known derived status', async () => {
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('scheduled_work_item')) {
          return [
            {
              slug: payload.runSlug,
              status: 'weird',
              outcome: null,
              payloadJson: JSON.stringify(payload),
            },
          ]
        }
        if (sql.includes('audit_log')) {
          return [{ details: JSON.stringify({ outcome: 'failed', monthsVisited: 'nope' }) }]
        }
        return [{ holder: 'holder-1', expiresAt: new Date('2026-06-01T12:10:00.000Z') }]
      }),
    } as unknown as DataSource
    await expect(readCohortRecomputeStatus(dataSource, 4, payload.runSlug)).rejects.toThrow(
      /Unknown cohort work status/,
    )
  })

  it('reports pending when the lock still matches a pending row', async () => {
    const dataSource = {
      query: vi.fn(async (sql: string) => {
        if (sql.includes('scheduled_work_item')) {
          return [{ slug: payload.runSlug, status: 'pending', outcome: null, payloadJson: payload }]
        }
        if (sql.includes('audit_log')) return []
        return [{ holder: 'holder-1', expiresAt: new Date('2026-06-01T12:40:00.000Z') }]
      }),
    } as unknown as DataSource
    const body = await readCohortRecomputeStatus(dataSource, 4, payload.runSlug)
    expect(body?.status).toBe('pending')
  })
})
