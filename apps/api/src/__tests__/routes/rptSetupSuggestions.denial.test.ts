import express from 'express'
import request from 'supertest'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DataSource } from 'typeorm'
import { CdrEhrUser } from '../../entities/CdrEhrUser'
import { Location } from '../../entities/Location'
import { RptProviderLocationAssignment } from '../../entities/RptProviderLocationAssignment'
import { createRptController } from '../../controllers/rptController'
import { PROBLEM_TYPES } from '../../middleware/problemJson'
import { requireFeature } from '../../services/authz/featureGuards'
import type { Principal } from '../../types/principal'
import { testPrincipal } from '../testPrincipal'
import type * as RptProviderHoursServiceModule from '../../services/rpt/rptProviderHoursService'
import type * as RptPatientCohortsServiceModule from '../../services/rpt/rptPatientCohortsService'
import type * as RptProviderAssignmentSuggestionServiceModule from '../../services/rpt/rptProviderAssignmentSuggestionService'
import {
  AssignmentNotProviderError,
  AssignmentOverlapError,
} from '../../services/rpt/rptProviderAssignmentSuggestionService'

const mockResolve = vi.fn()
const preview = vi.fn()
const apply = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

vi.mock('../../services/rpt/rptProviderHoursService', async (importOriginal) => {
  const actual = await importOriginal<typeof RptProviderHoursServiceModule>()
  return {
    ...actual,
    createRptProviderHoursService: () => ({
      recomputeMonthsFromCurrentForward: vi.fn(),
      materializeMonthsInRange: vi.fn(),
    }),
  }
})

vi.mock('../../services/rpt/rptPatientCohortsService', async (importOriginal) => {
  const actual = await importOriginal<typeof RptPatientCohortsServiceModule>()
  return {
    ...actual,
    createRptPatientCohortsService: () => ({
      listOrgMonthStatus: vi.fn(),
      resolveOrgCohortRebuildRange: vi.fn(),
      resolveRecomputeMonths: vi.fn(),
      recomputeOrgMonths: vi.fn(),
    }),
  }
})

vi.mock('../../services/rpt/rptProviderAssignmentSuggestionService', async (importOriginal) => {
  const actual = await importOriginal<typeof RptProviderAssignmentSuggestionServiceModule>()
  return {
    ...actual,
    createRptProviderAssignmentSuggestionService: () => ({ preview, apply }),
  }
})

const auditLog: unknown[] = []

function grant(keys: string[]) {
  const decisions: Record<string, { granted: boolean; visible: boolean }> = {}
  for (const key of keys) {
    decisions[key] = { granted: true, visible: true }
  }
  mockResolve.mockResolvedValue({ features: keys, decisions })
}

function mount(principal: Principal | undefined, dataSource: DataSource = {} as DataSource) {
  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    if (principal != null) {
      ;(req as express.Request).principal = principal
      ;(req as express.Request).audit = {
        log: async (e: unknown) => {
          auditLog.push(e)
        },
      } as never
    }
    next()
  })
  const c = createRptController(dataSource)
  const guard = requireFeature(dataSource, 'org-admin.locations.manage')
  app.get('/api/rpt/provider-assignments/suggestions', guard, c.getAssignmentSuggestions)
  app.post('/api/rpt/provider-assignments/suggestions/apply', guard, c.applyAssignmentSuggestions)
  app.post('/api/rpt/provider-assignments', guard, c.createAssignment)
  return app
}

const previewBody = {
  windowStart: '2026-06-22T05:00:00.000Z',
  windowEnd: '2026-09-14T05:00:00.000Z',
  lookbackWeeks: 12,
  unrestrictedNonclinical: true,
  providerCandidates: [],
  locations: [
    {
      locationSlug: 'north',
      timeZone: 'America/Chicago',
      timeZoneSource: 'fallback',
    },
  ],
  appointmentTypes: [],
  assignments: [],
  diagnostics: {
    eligibleVisitCount: 0,
    staffedVisitCount: 0,
    missingProviderIdCount: 0,
    noEndStampCount: 0,
    startedAtOnlyCount: 0,
    rowCapHit: false,
    rowCap: 25000,
  },
}

describe('rpt setup suggestions denial', () => {
  beforeEach(() => {
    mockResolve.mockReset()
    preview.mockReset()
    apply.mockReset()
    auditLog.length = 0
    preview.mockResolvedValue(previewBody)
    apply.mockResolvedValue({
      providersConfirmed: 0,
      locationsUpdated: 0,
      appointmentTypesUpdated: 0,
      assignmentsCreated: 0,
      assignmentsPatched: 0,
    })
  })

  it('returns 403 when the feature is missing', async () => {
    grant([])
    const app = mount(
      testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }),
    )
    const res = await request(app).get('/api/rpt/provider-assignments/suggestions')
    expect(res.status).toBe(403)
    expect(preview).not.toHaveBeenCalled()
  })

  it('still previews when canAccessPhi is false', async () => {
    grant(['org-admin.locations.manage'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        canAccessPhi: false,
      }),
    )
    const res = await request(app).get('/api/rpt/provider-assignments/suggestions')
    expect(res.status).toBe(200)
    expect(res.body.diagnostics).toBeDefined()
    expect(res.body).not.toHaveProperty('patients')
    expect(auditLog).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          action: 'RPT_SETUP_SUGGESTIONS_PREVIEWED',
          details: expect.objectContaining({
            zones: [
              {
                locationSlug: 'north',
                timeZone: 'America/Chicago',
                timeZoneSource: 'fallback',
              },
            ],
          }),
        }),
      ]),
    )
  })

  it('returns 403 for unit-scoped apply of confirmProviderSlugs', async () => {
    grant(['org-admin.locations.manage'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: { kind: 'units', operatingUnitIds: [3], operatingUnitSlugs: ['riverton'], locationIds: [7] },
      }),
    )
    const res = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({ confirmProviderSlugs: ['doc-1'] })
    expect(res.status).toBe(403)
    expect(res.body.type).toBe(PROBLEM_TYPES.forbidden)
    expect(apply).not.toHaveBeenCalled()
  })

  it('returns 403 for unit-scoped apply of appointment-type maps', async () => {
    grant(['org-admin.locations.manage'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: { kind: 'units', operatingUnitIds: [3], operatingUnitSlugs: ['riverton'], locationIds: [7] },
      }),
    )
    const res = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({
        appointmentTypes: [{ slug: 'apt-1', action: 'replace', quiverAppointmentTypeKey: 'testing' }],
      })
    expect(res.status).toBe(403)
    expect(apply).not.toHaveBeenCalled()
  })

  it('allows a unit-scoped apply of in-scope location hours only', async () => {
    grant(['org-admin.locations.manage'])
    const app = mount(
      testPrincipal({
        userId: 1,
        orgId: 10,
        effectiveOrgId: 10,
        nonclinicalScope: { kind: 'units', operatingUnitIds: [3], operatingUnitSlugs: ['riverton'], locationIds: [7] },
      }),
    )
    const res = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({
        locations: [
          {
            locationSlug: 'north',
            hoursAction: 'replace',
            scheduleAction: 'skip',
            hours: [{ dayOfWeek: 1, opensAt: '08:00', closesAt: '17:00', isClosed: false }],
          },
        ],
      })
    expect(res.status).toBe(200)
    expect(apply).toHaveBeenCalled()
  })

  it('maps overlap and unmarked-provider errors from apply', async () => {
    grant(['org-admin.locations.manage'])
    apply.mockRejectedValueOnce(new AssignmentOverlapError())
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }))
    const overlap = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({
        assignments: [
          {
            locationSlug: 'north',
            providerSlug: 'doc-1',
            action: 'replace',
            weeklyHours: 13,
            effectiveStart: '2026-01-01',
          },
        ],
      })
    expect(overlap.status).toBe(409)

    apply.mockRejectedValueOnce(new AssignmentNotProviderError())
    const unmarked = await request(app)
      .post('/api/rpt/provider-assignments/suggestions/apply')
      .send({
        assignments: [
          {
            locationSlug: 'north',
            providerSlug: 'doc-1',
            action: 'replace',
            weeklyHours: 13,
            effectiveStart: '2026-01-01',
          },
        ],
      })
    expect(unmarked.status).toBe(400)
  })

  it('rejects an overlapping provider assignment on the create route', async () => {
    grant(['org-admin.locations.manage'])
    const save = vi.fn()
    const dataSource = {
      getRepository(entity: unknown) {
        if (entity === Location) {
          return { findOne: async () => ({ id: 7, slug: 'north', name: 'North' }) }
        }
        if (entity === CdrEhrUser) {
          return {
            findOne: async () => ({ id: 4, slug: 'doc-1', isProvider: true, fullName: 'Doc' }),
          }
        }
        if (entity === RptProviderLocationAssignment) {
          return {
            find: async () => [
              {
                slug: 'asg-existing',
                effectiveStart: '2026-01-01',
                effectiveEnd: null,
                deactivatedAt: null,
              },
            ],
            create: (row: object) => row,
            save,
          }
        }
        throw new Error(`unexpected repository ${String(entity)}`)
      },
    } as unknown as DataSource
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }), dataSource)
    const res = await request(app).post('/api/rpt/provider-assignments').send({
      locationSlug: 'north',
      providerSlug: 'doc-1',
      weeklyHours: 13,
      effectiveStart: '2026-06-01',
    })
    expect(res.status).toBe(409)
    expect(res.body.title).toBe('Overlapping assignment')
    expect(save).not.toHaveBeenCalled()
  })

  it('rejects an assignment whose effectiveEnd is before effectiveStart', async () => {
    grant(['org-admin.locations.manage'])
    const save = vi.fn()
    const dataSource = {
      getRepository() {
        return { findOne: async () => null, find: async () => [], create: (row: object) => row, save }
      },
    } as unknown as DataSource
    const app = mount(testPrincipal({ userId: 1, orgId: 10, effectiveOrgId: 10 }), dataSource)
    const res = await request(app).post('/api/rpt/provider-assignments').send({
      locationSlug: 'north',
      providerSlug: 'doc-1',
      weeklyHours: 13,
      effectiveStart: '2026-06-01',
      effectiveEnd: '2026-05-01',
    })
    expect(res.status).toBe(400)
    expect(save).not.toHaveBeenCalled()
  })
})
