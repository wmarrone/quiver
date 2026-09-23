import type { Request, Response } from 'express'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { ORG_TYPE_BY_KEY } from '@quiver/types'
import { createOperatorBackgroundWorkController } from '../../controllers/operatorBackgroundWorkController'
import { enqueueScheduledWork } from '../../services/workQueue/scheduledWorkQueue'
import { testPrincipal } from '../testPrincipal'

vi.mock('../../services/workQueue/scheduledWorkQueue', () => ({
  enqueueScheduledWork: vi.fn(),
  listOperatorBackgroundWork: vi.fn(),
}))

const enqueue = vi.mocked(enqueueScheduledWork)
const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

const queued = {
  slug: 'workslug',
  kind: 'vcp.precompute' as const,
  status: 'pending' as const,
  outcome: null,
  attempt: 0,
  availableAt: '2026-09-22T15:00:00.000Z',
  claimedAt: null,
  finishedAt: null,
}

type OrgRow = { id: number; slug: string; type: number; deactivatedAt: Date | null }
type LocRow = {
  id: number
  orgId: number
  slug: string
  name: string
  deactivatedAt: Date | null
}

function slugList(value: unknown): string[] | null {
  if (value == null || typeof value !== 'object') return null
  const op = value as { _type?: string; type?: string; _value?: unknown; value?: unknown }
  if ((op._type ?? op.type) !== 'in') return null
  const list = op._value ?? op.value
  return (Array.isArray(list) ? list : [list]).map(String)
}

function dataSource(orgs: OrgRow[], locations: LocRow[]): DataSource {
  return {
    getRepository: (entity: { name?: string }) => {
      if (entity.name === 'Org') {
        return {
          findOne: async ({ where }: { where: { slug?: string } }) =>
            orgs.find((org) => org.slug === where.slug && org.deactivatedAt == null) ?? null,
        }
      }
      if (entity.name === 'Location') {
        return {
          find: async ({ where }: { where?: { orgId?: number; slug?: unknown } } = {}) => {
            const slugs = slugList(where?.slug)
            return locations.filter((loc) => {
              if (loc.deactivatedAt != null) return false
              if (where?.orgId != null && loc.orgId !== where.orgId) return false
              if (slugs != null && !slugs.includes(loc.slug)) return false
              return true
            })
          },
        }
      }
      throw new Error(`Unexpected entity ${entity.name ?? 'unknown'}`)
    },
  } as unknown as DataSource
}

function response(): Response & { statusCode?: number; body?: unknown } {
  const res = {
    statusCode: 200,
    body: undefined as unknown,
    status(code: number) {
      this.statusCode = code
      return this
    },
    type() {
      return this
    },
    json(body: unknown) {
      this.body = body
      return this
    },
  }
  return res as unknown as Response & { statusCode?: number; body?: unknown }
}

const orgs: OrgRow[] = [
  { id: 4, slug: 'river', type: PRACTICE, deactivatedAt: null },
  { id: 9, slug: 'other', type: PRACTICE, deactivatedAt: null },
]
const locations: LocRow[] = [
  { id: 1, orgId: 4, slug: 'north', name: 'North', deactivatedAt: null },
  { id: 2, orgId: 4, slug: 'south', name: 'South', deactivatedAt: null },
  { id: 3, orgId: 9, slug: 'east', name: 'East', deactivatedAt: null },
]

function principal() {
  return testPrincipal({
    userId: 9,
    orgId: 1,
    homeOrgId: 1,
    effectiveOrgId: 1,
    orgSlug: 'platform',
  })
}

describe('operator background work controller', () => {
  beforeEach(() => {
    enqueue.mockReset()
    enqueue.mockResolvedValue(queued)
  })

  it('lists locations for the named practice and ignores X-Org-Context', async () => {
    const res = response()
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    const req = {
      principal: principal(),
      query: { orgSlug: 'river' },
      headers: { 'x-org-context': 'other' },
    } as unknown as Request

    await controller.listLocations(req, res, vi.fn())

    expect(res.body).toEqual({
      locations: [
        { slug: 'north', name: 'North' },
        { slug: 'south', name: 'South' },
      ],
    })
  })

  it('queues a snapshot for the named practice and audits that org', async () => {
    const log = vi.fn().mockResolvedValue(undefined)
    const actor = principal()
    const res = response()
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    const req = {
      principal: actor,
      body: { orgSlug: 'river' },
      audit: { log },
    } as unknown as Request

    await controller.enqueueSnapshot(req, res, vi.fn())

    expect(res.statusCode).toBe(202)
    expect(enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        orgId: 4,
        kind: 'vcp.precompute',
        payload: {},
        recordJobAudit: false,
      }),
    )
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'scheduled_work.enqueue',
        resourceType: 'scheduled_work_item',
        resourceId: 4,
        details: expect.objectContaining({ kind: 'vcp.precompute', slug: 'workslug', attempt: 0 }),
      }),
      actor,
    )
  })

  it('stores selected location slugs, including when every location is checked', async () => {
    const log = vi.fn().mockResolvedValue(undefined)
    const res = response()
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    const req = {
      principal: principal(),
      body: { orgSlug: 'river', scope: 'locations', locationSlugs: ['north', 'south'] },
      audit: { log },
    } as unknown as Request

    await controller.enqueueVisitDates(req, res, vi.fn())

    expect(enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        orgId: 4,
        payload: { scope: 'locations', locationSlugs: ['north', 'south'] },
      }),
    )
    expect(log).toHaveBeenCalledWith(
      expect.objectContaining({
        resourceId: 4,
        details: expect.objectContaining({
          scope: 'locations',
          locationSlugs: ['north', 'south'],
        }),
      }),
      expect.anything(),
    )
  })

  it('queues the whole practice as org scope', async () => {
    const res = response()
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    const req = {
      principal: principal(),
      body: { orgSlug: 'river', scope: 'org' },
      audit: { log: vi.fn().mockResolvedValue(undefined) },
    } as unknown as Request

    await controller.enqueueVisitDates(req, res, vi.fn())

    expect(enqueue).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ payload: { scope: 'org' } }),
    )
  })

  it('rejects an empty location list and a slug from another practice', async () => {
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    const empty = response()
    await controller.enqueueVisitDates(
      {
        principal: principal(),
        body: { orgSlug: 'river', scope: 'locations', locationSlugs: [] },
        audit: { log: vi.fn() },
      } as unknown as Request,
      empty,
      vi.fn(),
    )
    const foreign = response()
    await controller.enqueueVisitDates(
      {
        principal: principal(),
        body: { orgSlug: 'river', scope: 'locations', locationSlugs: ['east'] },
        audit: { log: vi.fn() },
      } as unknown as Request,
      foreign,
      vi.fn(),
    )

    expect(empty.statusCode).toBe(400)
    expect(foreign.statusCode).toBe(400)
    expect(enqueue).not.toHaveBeenCalled()
  })

  it('returns 404 for an unknown practice', async () => {
    const res = response()
    const controller = createOperatorBackgroundWorkController(dataSource(orgs, locations))
    await controller.enqueueSnapshot(
      {
        principal: principal(),
        body: { orgSlug: 'missing' },
        audit: { log: vi.fn() },
      } as unknown as Request,
      res,
      vi.fn(),
    )
    expect(res.statusCode).toBe(404)
    expect(enqueue).not.toHaveBeenCalled()
  })
})
