import { describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import type { Location } from '../../../entities/Location'
import type { Org } from '../../../entities/Org'
import { LocationMergeLaunchError, LocationMergeService } from '../LocationMergeService'

const createRun = vi.fn()

vi.mock('../../cdr/orgIngestLease', () => ({
  launchAttendedIngestWork: vi.fn(
    async (opts: {
      createRun: () => Promise<unknown>
      work?: (run: unknown, lease: { renew: () => Promise<void> }) => Promise<void>
    }) => {
      const run = await opts.createRun()
      if (opts.work) {
        await opts.work(run, { renew: async () => undefined })
      }
      return run
    },
  ),
}))

vi.mock('../../audit/AuditLogWriter', () => ({
  appendAuditEvent: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('../../cdr/ingestRunRegistry', () => ({
  assertAcceptingNewIngest: vi.fn(),
  assertNoRunningIngestForOrg: vi.fn(),
}))

function loc(partial: Partial<Location>): Location {
  return {
    id: 1,
    slug: 'source123456789012345678',
    orgId: 2,
    deactivatedAt: null,
    ...partial,
  } as Location
}

function org(): Org {
  return { id: 2, slug: 'acme', ehrSystem: 1 } as Org
}

describe('LocationMergeService launch gates', () => {
  it('rejects source = survivor before creating a run', async () => {
    const service = new LocationMergeService({ getRepository: vi.fn() } as unknown as DataSource)
    const same = loc({ id: 4, slug: 'sameslug1234567890123456' })
    await expect(
      service.launchMerge({ org: org(), source: same, survivor: same, actorUserId: 1 }),
    ).rejects.toBeInstanceOf(LocationMergeLaunchError)
    expect(createRun).not.toHaveBeenCalled()
  })

  it('rejects an inactive survivor before creating a run', async () => {
    const service = new LocationMergeService({ getRepository: vi.fn() } as unknown as DataSource)
    await expect(
      service.launchMerge({
        org: org(),
        source: loc({ id: 1 }),
        survivor: loc({ id: 2, slug: 'survslug1234567890123456', deactivatedAt: new Date() }),
        actorUserId: 1,
      }),
    ).rejects.toBeInstanceOf(LocationMergeLaunchError)
  })

  it('rejects same-plan VCP units before creating a run', async () => {
    const find = vi.fn().mockResolvedValue([
      { locationId: 1, planId: 9, deactivatedAt: null },
      { locationId: 2, planId: 9, deactivatedAt: null },
    ])
    const service = new LocationMergeService({
      getRepository: () => ({ find }),
    } as unknown as DataSource)
    await expect(
      service.launchMerge({
        org: org(),
        source: loc({ id: 1 }),
        survivor: loc({ id: 2, slug: 'survslug1234567890123456' }),
        actorUserId: 1,
      }),
    ).rejects.toBeInstanceOf(LocationMergeLaunchError)
  })

  it('empty merge still 202-shaped succeeded then deactivates the source', async () => {
    const source = loc({ id: 1, slug: 'source123456789012345678', deactivatedAt: null })
    const runUpdate = vi.fn().mockResolvedValue({ affected: 1 })
    const locationSave = vi.fn(async (row: Location) => row)
    const qb = {
      update: function update() {
        return this
      },
      set: function set() {
        return this
      },
      where: function where() {
        return this
      },
      andWhere: function andWhere() {
        return this
      },
      delete: function del() {
        return this
      },
      from: function from() {
        return this
      },
      execute: async () => ({ affected: 0 }),
      getMany: async () => [] as unknown[],
    }
    const repo = {
      find: vi.fn().mockResolvedValue([]),
      findOne: vi.fn().mockResolvedValue(null),
      save: locationSave,
      create: (row: object) => ({
        ...row,
        id: 88,
        slug: 'mergeslug123456789012345',
        actorUserId: 1,
      }),
      update: runUpdate,
      delete: vi.fn().mockResolvedValue({ affected: 0 }),
      remove: vi.fn().mockResolvedValue(undefined),
      createQueryBuilder: () => qb,
    }
    const service = new LocationMergeService({
      getRepository: () => repo,
    } as unknown as DataSource)
    const result = await service.launchMerge({
      org: org(),
      source,
      survivor: loc({ id: 2, slug: 'survslug1234567890123456' }),
      actorUserId: 1,
    })
    expect(result.runSlug).toBe('mergeslug123456789012345')
    expect(source.deactivatedAt).toBeInstanceOf(Date)
    expect(runUpdate).toHaveBeenCalledWith(
      88,
      expect.objectContaining({ status: 'succeeded' }),
    )
  })
})
