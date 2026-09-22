import express from 'express'
import request from 'supertest'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DataSource, EntityManager } from 'typeorm'
import { CdrAppointmentType } from '../../../entities/CdrAppointmentType'
import { CdrEhrUser } from '../../../entities/CdrEhrUser'
import { Location } from '../../../entities/Location'
import { LocationHours } from '../../../entities/LocationHours'
import { RptProviderLocationAssignment } from '../../../entities/RptProviderLocationAssignment'
import { createRptController } from '../../../controllers/rptController'
import { requireFeature } from '../../../services/authz/featureGuards'
import { testPrincipal } from '../../../__tests__/testPrincipal'
import type { Principal } from '../../../types/principal'
import type * as HoursModule from '../rptProviderHoursService'
import {
  SetupSuggestionNotFoundError,
  createRptProviderAssignmentSuggestionService,
} from '../rptProviderAssignmentSuggestionService'

const materialize = vi.fn()

vi.mock('../rptProviderHoursService', async (importOriginal) => {
  const actual = await importOriginal<typeof HoursModule>()
  return {
    ...actual,
    createRptProviderHoursService: () => ({
      materializeMonthsInRange: materialize,
      recomputeMonthsFromCurrentForward: vi.fn(),
    }),
  }
})

vi.mock('../../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: vi.fn(async () => ({
    features: ['org-admin.locations.manage'],
    decisions: { 'org-admin.locations.manage': { granted: true, visible: true } },
  })),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

type UserRow = {
  id: number
  orgId: number
  slug: string
  isProvider: boolean
  isProviderOverridden: boolean
  deactivatedAt: Date | null
  email: string | null
  fullName: string | null
  givenName: string | null
  familyName: string | null
}

type LocationRow = {
  id: number
  orgId: number
  slug: string
  name: string
  timeZone: string | null
  openedOn: string | null
  operatingSchedule: number | null
  deactivatedAt: Date | null
}

function isInactiveFilter(where: { deactivatedAt?: unknown } | undefined, row: { deactivatedAt: Date | null }) {
  return where != null && 'deactivatedAt' in where && where.deactivatedAt != null && row.deactivatedAt != null
}

function harness(seed?: { users?: UserRow[]; locations?: LocationRow[] }) {
  const users: UserRow[] = seed?.users ?? [
    {
      id: 2,
      orgId: 10,
      slug: 'active',
      isProvider: false,
      isProviderOverridden: false,
      deactivatedAt: null,
      email: null,
      fullName: 'Active Doc',
      givenName: 'Active',
      familyName: 'Doc',
    },
    {
      id: 3,
      orgId: 10,
      slug: 'gone',
      isProvider: false,
      isProviderOverridden: false,
      deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
      email: null,
      fullName: 'Gone Doc',
      givenName: 'Gone',
      familyName: 'Doc',
    },
  ]
  const locations: LocationRow[] = seed?.locations ?? [
    {
      id: 7,
      orgId: 10,
      slug: 'north',
      name: 'North',
      timeZone: null,
      openedOn: null,
      operatingSchedule: null,
      deactivatedAt: null,
    },
  ]
  const hoursDelete = vi.fn()
  const hoursSave = vi.fn()
  const locationSave = vi.fn(async (row: LocationRow) => row)
  let em: EntityManager | null = null

  function repository(entity: unknown) {
    if (entity === Location) {
      return {
        findOne: async (opts: { where: { slug: string; deactivatedAt?: unknown } }) => {
          const row = locations.find((location) => location.slug === opts.where.slug) ?? null
          if (row == null || isInactiveFilter(opts.where, row)) return null
          return row
        },
        save: locationSave,
      }
    }
    if (entity === CdrEhrUser) {
      return {
        findOne: async (opts: { where: { slug: string; deactivatedAt?: unknown; isProvider?: boolean } }) => {
          const row = users.find((user) => user.slug === opts.where.slug) ?? null
          if (row == null || isInactiveFilter(opts.where, row)) return null
          if (opts.where.isProvider === true && !row.isProvider) return null
          return row
        },
        find: async (opts?: { where?: { isProvider?: boolean } }) =>
          users.filter((user) => {
            if (user.deactivatedAt != null) return false
            if (opts?.where?.isProvider === true && !user.isProvider) return false
            return true
          }),
        save: async (row: UserRow) => row,
      }
    }
    if (entity === LocationHours) {
      return {
        find: async () => [],
        delete: hoursDelete,
        save: hoursSave,
        create: (row: object) => row,
      }
    }
    if (entity === CdrAppointmentType) {
      return { findOne: async () => null }
    }
    if (entity === RptProviderLocationAssignment) {
      return {
        find: async () => [],
        findOne: async () => null,
        create: (row: object) => row,
        save: vi.fn(),
      }
    }
    throw new Error('unexpected repository')
  }

  const dataSource = {
    getRepository: repository,
    transaction: async (fn: (manager: EntityManager) => Promise<void>) => {
      em = { getRepository: repository } as unknown as EntityManager
      return fn(em)
    },
  } as unknown as DataSource

  return {
    dataSource,
    users,
    locations,
    hoursDelete,
    hoursSave,
    locationSave,
    entityManager: () => em,
  }
}

describe('rpt setup suggestion apply', () => {
  afterEach(() => {
    materialize.mockReset()
    vi.useRealTimers()
  })

  it('writes a confirmed zone and opened-on when hours and schedule are skipped', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-09-21T12:00:00.000Z'))
    const store = harness()
    const seenHosts: unknown[] = []
    materialize.mockImplementation(async (_org, _locationId, _from, _to, host) => {
      seenHosts.push(host)
    })
    await createRptProviderAssignmentSuggestionService(store.dataSource).apply(
      10,
      {
        locations: [
          {
            locationSlug: 'north',
            hoursAction: 'skip',
            scheduleAction: 'skip',
            timeZone: 'America/Chicago',
            openedOn: '2018-01-01',
            operatingSchedule: 'full_time',
            hours: [{ dayOfWeek: 1, opensAt: '09:00', closesAt: '17:00', isClosed: false }],
          },
        ],
      },
      { locationIds: null },
    )
    expect(store.locations[0]?.timeZone).toBe('America/Chicago')
    expect(store.locations[0]?.openedOn).toBe('2018-01-01')
    expect(store.locations[0]?.operatingSchedule).toBeNull()
    expect(store.hoursDelete).not.toHaveBeenCalled()
    expect(materialize).toHaveBeenCalledWith(
      10,
      7,
      { year: 2025, month: 10 },
      { year: 2028, month: 8 },
      store.entityManager(),
    )
    expect(seenHosts[0]).toBe(store.entityManager())
  })

  it('does not replace a stored opened-on or operating schedule on skip', async () => {
    const store = harness({
      locations: [
        {
          id: 7,
          orgId: 10,
          slug: 'north',
          name: 'North',
          timeZone: 'America/Chicago',
          openedOn: '2020-01-01',
          operatingSchedule: 2,
          deactivatedAt: null,
        },
      ],
    })
    await createRptProviderAssignmentSuggestionService(store.dataSource).apply(
      10,
      {
        locations: [
          {
            locationSlug: 'north',
            hoursAction: 'replace',
            scheduleAction: 'skip',
            openedOn: '2024-06-01',
            operatingSchedule: 'full_time',
            hours: [{ dayOfWeek: 2, opensAt: '08:00', closesAt: '17:00', isClosed: false }],
          },
        ],
      },
      { locationIds: null },
    )
    expect(store.locations[0]?.openedOn).toBe('2020-01-01')
    expect(store.locations[0]?.operatingSchedule).toBe(2)
    expect(store.hoursDelete).toHaveBeenCalled()
  })

  it('rejects an unknown or out-of-scope location instead of reporting success', async () => {
    const store = harness({
      locations: [
        {
          id: 8,
          orgId: 10,
          slug: 'south',
          name: 'South',
          timeZone: null,
          openedOn: null,
          operatingSchedule: null,
          deactivatedAt: null,
        },
      ],
    })
    const service = createRptProviderAssignmentSuggestionService(store.dataSource)
    await expect(
      service.apply(
        10,
        {
          locations: [
            {
              locationSlug: 'missing',
              hoursAction: 'skip',
              scheduleAction: 'skip',
              timeZone: 'America/Chicago',
            },
          ],
        },
        { locationIds: [7] },
      ),
    ).rejects.toBeInstanceOf(SetupSuggestionNotFoundError)
    await expect(
      service.apply(
        10,
        {
          locations: [
            {
              locationSlug: 'south',
              hoursAction: 'skip',
              scheduleAction: 'skip',
              timeZone: 'America/Denver',
            },
          ],
        },
        { locationIds: [7] },
      ),
    ).rejects.toBeInstanceOf(SetupSuggestionNotFoundError)
    expect(store.locations[0]?.timeZone).toBeNull()
    expect(store.locationSave).not.toHaveBeenCalled()
  })

  it('does not mark a deactivated staff row as a provider', async () => {
    const store = harness()
    await expect(
      createRptProviderAssignmentSuggestionService(store.dataSource).apply(
        10,
        { confirmProviderSlugs: ['gone'] },
        { locationIds: null },
      ),
    ).rejects.toBeInstanceOf(SetupSuggestionNotFoundError)
    expect(store.users.find((user) => user.slug === 'gone')?.isProvider).toBe(false)
  })

  it('marks a confirmed provider so GET /api/rpt/providers returns that slug', async () => {
    const store = harness()
    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      ;(req as express.Request).principal = testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
      })
      ;(req as express.Request).audit = { log: async () => undefined } as never
      next()
    })
    const controller = createRptController(store.dataSource)
    const guard = requireFeature(store.dataSource, 'org-admin.locations.manage')
    app.get('/api/rpt/providers', guard, controller.listProviders)
    app.post('/api/rpt/provider-assignments/suggestions/apply', guard, controller.applyAssignmentSuggestions)

    const before = await request(app).get('/api/rpt/providers')
    expect(before.body.map((row: { slug: string }) => row.slug)).not.toContain('active')

    const applied = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({ confirmProviderSlugs: ['active'] })
    expect(applied.status).toBe(200)
    expect(store.users.find((user) => user.slug === 'active')).toMatchObject({
      isProvider: true,
      isProviderOverridden: true,
    })

    const after = await request(app).get('/api/rpt/providers')
    expect(after.status).toBe(200)
    expect(after.body.map((row: { slug: string }) => row.slug)).toContain('active')
    expect(after.body.map((row: { slug: string }) => row.slug)).not.toContain('gone')
  })

  it('returns 400 when an assignment names a provider who was not confirmed', async () => {
    const store = harness()
    const app = mountApply(store.dataSource, testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const res = await request(app).post('/api/rpt/provider-assignments/suggestions/apply').send({
      assignments: [
        {
          locationSlug: 'north',
          providerSlug: 'active',
          action: 'replace',
          weeklyHours: 13,
          effectiveStart: '2026-01-01',
        },
      ],
    })
    expect(res.status).toBe(400)
    expect(store.users.find((user) => user.slug === 'active')?.isProvider).toBe(false)
  })

  it('returns 404 when a unit-scoped apply names another unit', async () => {
    const store = harness({
      locations: [
        {
          id: 8,
          orgId: 10,
          slug: 'south',
          name: 'South',
          timeZone: null,
          openedOn: null,
          operatingSchedule: null,
          deactivatedAt: null,
        },
      ],
    })
    const app = mountApply(
      store.dataSource,
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: {
          kind: 'units',
          operatingUnitIds: [3],
          operatingUnitSlugs: ['riverton'],
          locationIds: [7],
        },
      }),
    )
    const res = await request(app).post('/api/rpt/provider-assignments/suggestions/apply').send({
      locations: [
        {
          locationSlug: 'south',
          hoursAction: 'skip',
          scheduleAction: 'skip',
          timeZone: 'America/Chicago',
        },
      ],
    })
    expect(res.status).toBe(404)
    expect(res.body.title).toBe('Location not found')
    expect(store.locations[0]?.timeZone).toBeNull()
  })
})

function mountApply(dataSource: DataSource, principal: Principal) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    ;(req as express.Request).principal = principal
    ;(req as express.Request).audit = { log: async () => undefined } as never
    next()
  })
  const controller = createRptController(dataSource)
  const guard = requireFeature(dataSource, 'org-admin.locations.manage')
  app.post('/api/rpt/provider-assignments/suggestions/apply', guard, controller.applyAssignmentSuggestions)
  return app
}
