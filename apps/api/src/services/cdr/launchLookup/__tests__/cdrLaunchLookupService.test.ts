import { describe, expect, it, vi } from 'vitest'
import { createCarePresenterService } from '../../../carePresenter/carePresenterService'
import {
  createCdrLaunchLookupService,
  type CdrLaunchLookupStore,
  type CdrLaunchLookupVisitRecord,
} from '../cdrLaunchLookupService'

const ORG_ID = 10
const PATIENT_ID = 500
const PATIENT_SLUG = 'pat000000000000000000001'
const SUNO_EHR_SYSTEM = 1

function makeVisit(
  overrides: Partial<CdrLaunchLookupVisitRecord> = {},
): CdrLaunchLookupVisitRecord {
  return {
    slug: 'vis000000000000000000001',
    patientId: PATIENT_ID,
    deactivatedAt: null,
    scheduledAt: new Date('2026-12-09T16:00:00.000Z'), // 10:00 America/Chicago
    status: 'confirmed',
    locationTimeZone: 'America/Chicago',
    appointmentTypeName: 'Hearing Evaluation',
    ...overrides,
  }
}

function makeStore(overrides: Partial<CdrLaunchLookupStore> = {}): CdrLaunchLookupStore {
  return {
    findActivePatient: vi.fn(async () => ({ id: PATIENT_ID, slug: PATIENT_SLUG })),
    findOrgEhrSystem: vi.fn(async () => SUNO_EHR_SYSTEM),
    findVisitByEhrId: vi.fn(async () => null),
    listPatientVisitsInWindow: vi.fn(async () => []),
    ...overrides,
  }
}

describe('createCdrLaunchLookupService (QVR-245 AC 3, AC 4, AC 5)', () => {
  const fixedNow = new Date('2026-12-09T18:00:00.000Z') // 12:00 America/Chicago

  it('returns not_found when patient is missing or deactivated', async () => {
    const store = makeStore({ findActivePatient: vi.fn(async () => null) })
    const service = createCdrLaunchLookupService(store, () => fixedNow)
    const out = await service.lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: '777002',
      workspaceAvailable: true,
    })
    expect(out).toEqual({ kind: 'not_found' })
    expect(store.findOrgEhrSystem).not.toHaveBeenCalled()
    expect(store.listPatientVisitsInWindow).not.toHaveBeenCalled()
  })

  it('skips all visit queries and returns empty visit data when rollout gate is off (AC 5)', async () => {
    const store = makeStore()
    const service = createCdrLaunchLookupService(store, () => fixedNow)
    const out = await service.lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: '777002',
      workspaceAvailable: false,
    })
    expect(out).toEqual({
      kind: 'ok',
      patientId: PATIENT_ID,
      patientSlug: PATIENT_SLUG,
      response: { workspaceAvailable: false, visit: null, todaysVisits: [] },
    })
    expect(store.findOrgEhrSystem).not.toHaveBeenCalled()
    expect(store.findVisitByEhrId).not.toHaveBeenCalled()
    expect(store.listPatientVisitsInWindow).not.toHaveBeenCalled()
  })

  it('matches exact appointmentId pinned to org ehrSystem, handles null scheduledAt, and excludes bad statuses/deactivated/reassigned (AC 4)', async () => {
    const matchedNullTime = makeVisit({
      slug: 'vis000000000000000000099',
      scheduledAt: null,
      locationTimeZone: null,
      status: null,
    })
    const store = makeStore({
      findVisitByEhrId: vi.fn(async (_orgId, ehrSystem, ehrId) => {
        if (ehrSystem === SUNO_EHR_SYSTEM && ehrId === '777002') return matchedNullTime
        return null
      }),
    })
    const service = createCdrLaunchLookupService(store, () => fixedNow)

    const ok = await service.lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: '777002',
      workspaceAvailable: true,
    })
    expect(ok.kind).toBe('ok')
    if (ok.kind === 'ok') {
      expect(ok.response.visit).toEqual({
        slug: 'vis000000000000000000099',
        scheduledAt: null,
        timeZone: 'America/Chicago',
        appointmentTypeName: 'Hearing Evaluation',
        status: null,
      })
      expect(Object.keys(ok.response.visit!).sort()).toEqual([
        'appointmentTypeName',
        'scheduledAt',
        'slug',
        'status',
        'timeZone',
      ])
    }

    // Near-match id misses
    const miss = await service.lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: '77700',
      workspaceAvailable: true,
    })
    expect(miss.kind === 'ok' && miss.response.visit).toBeNull()

    // Org without ehrSystem skips lookup cleanly
    const noEhrStore = makeStore({ findOrgEhrSystem: vi.fn(async () => null) })
    const noEhrOut = await createCdrLaunchLookupService(noEhrStore, () => fixedNow).lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: '777002',
      workspaceAvailable: true,
    })
    expect(noEhrOut.kind === 'ok' && noEhrOut.response.visit).toBeNull()
    expect(noEhrStore.findVisitByEhrId).not.toHaveBeenCalled()

    // Deactivated, reassigned, and all 4 excluded statuses return uniform null
    for (const bad of [
      makeVisit({ deactivatedAt: new Date('2026-12-08T00:00:00.000Z') }),
      makeVisit({ patientId: PATIENT_ID + 1 }),
      makeVisit({ status: 'canceled' }),
      makeVisit({ status: 'no_show' }),
      makeVisit({ status: 'rescheduled' }),
      makeVisit({ status: 'draft' }),
    ]) {
      const badStore = makeStore({ findVisitByEhrId: vi.fn(async () => bad) })
      const res = await createCdrLaunchLookupService(badStore, () => fixedNow).lookup({
        orgId: ORG_ID,
        patientSlug: PATIENT_SLUG,
        appointmentId: '777002',
        workspaceAvailable: true,
      })
      expect(res.kind === 'ok' && res.response.visit).toBeNull()
    }
  })

  it('filters todaysVisits by location zone (UTC tomorrow = local today, null/invalid -> Central, multi-zone), excludes 4 statuses, includes null status, sorts earliest-first, and caps at 10 (AC 3)', async () => {
    const now = new Date('2026-12-09T23:30:00.000Z') // Dec 9 17:30 Chicago, Dec 9 18:30 NY, Dec 9 15:30 LA
    const rows: CdrLaunchLookupVisitRecord[] = [
      // UTC tomorrow (Dec 10 02:00Z) = Dec 9 20:00 Chicago -> INCLUDED
      makeVisit({
        slug: 'vis000000000000000000012',
        scheduledAt: new Date('2026-12-10T02:00:00.000Z'),
        locationTimeZone: 'America/Chicago',
        status: 'confirmed',
      }),
      // UTC tomorrow (Dec 10 05:30Z) = Dec 10 00:30 NY -> EXCLUDED in NY
      makeVisit({
        slug: 'vis000000000000000000090',
        scheduledAt: new Date('2026-12-10T05:30:00.000Z'),
        locationTimeZone: 'America/New_York',
        status: 'confirmed',
      }),
      // Same instant (Dec 10 05:30Z) = Dec 9 21:30 LA -> INCLUDED in LA
      makeVisit({
        slug: 'vis000000000000000000013',
        scheduledAt: new Date('2026-12-10T05:30:00.000Z'),
        locationTimeZone: 'America/Los_Angeles',
        status: null, // null status MUST NOT be excluded
      }),
      // Null zone falls back to America/Chicago (Dec 10 04:00Z = Dec 9 22:00 Central -> INCLUDED)
      makeVisit({
        slug: 'vis000000000000000000011',
        scheduledAt: new Date('2026-12-10T04:00:00.000Z'),
        locationTimeZone: null,
        appointmentTypeName: null,
        status: 'arrived',
      }),
      // Invalid zone falls back to America/Chicago
      makeVisit({
        slug: 'vis000000000000000000010',
        scheduledAt: new Date('2026-12-09T14:00:00.000Z'),
        locationTimeZone: 'Invalid/Zone_Name',
        status: 'ready',
      }),
      // Excluded statuses (all 4)
      makeVisit({ slug: 'visex0000000000000000001', status: 'canceled' }),
      makeVisit({ slug: 'visex0000000000000000002', status: 'no_show' }),
      makeVisit({ slug: 'visex0000000000000000003', status: 'rescheduled' }),
      makeVisit({ slug: 'visex0000000000000000004', status: 'draft' }),
      // Deactivated row and null scheduledAt
      makeVisit({
        slug: 'visex0000000000000000005',
        deactivatedAt: new Date('2026-12-09T00:00:00Z'),
      }),
      makeVisit({ slug: 'visex0000000000000000006', scheduledAt: null }),
    ]

    // Add 9 more earlier visits to verify 10-visit cap and earliest-first order
    for (let i = 1; i <= 9; i++) {
      rows.push(
        makeVisit({
          slug: `visearly000000000000000${i}`,
          scheduledAt: new Date(
            `2026-12-09T${String(13 + Math.floor(i / 2)).padStart(2, '0')}:${i % 2 === 0 ? '30' : '00'}:00.000Z`,
          ),
          locationTimeZone: 'America/Chicago',
          status: 'confirmed',
        }),
      )
    }

    const store = makeStore({ listPatientVisitsInWindow: vi.fn(async () => rows) })
    const out = await createCdrLaunchLookupService(store, () => now).lookup({
      orgId: ORG_ID,
      patientSlug: PATIENT_SLUG,
      appointmentId: null,
      workspaceAvailable: true,
    })

    expect(out.kind).toBe('ok')
    if (out.kind === 'ok') {
      expect(out.response.todaysVisits).toHaveLength(10)
      // Strictly earliest-first
      for (let i = 1; i < out.response.todaysVisits.length; i++) {
        const prev = Date.parse(out.response.todaysVisits[i - 1]!.scheduledAt!)
        const curr = Date.parse(out.response.todaysVisits[i]!.scheduledAt!)
        expect(prev).toBeLessThanOrEqual(curr)
      }
      // Excluded statuses never appear
      expect(out.response.todaysVisits.some((v) => v.slug.startsWith('visex'))).toBe(false)
      // Invalid zone resolved to America/Chicago
      const invalidZoneVisit = out.response.todaysVisits.find(
        (v) => v.slug === 'vis000000000000000000010',
      )
      expect(invalidZoneVisit?.timeZone).toBe('America/Chicago')
    }
  })

  it('agrees with carePresenterService on same-day calendar dates for valid, null, and invalid stored zones (Bob code R1 SF-1)', async () => {
    const now = new Date('2026-12-09T23:30:00.000Z')
    const visitInstant = new Date('2026-12-10T02:30:00.000Z') // Dec 9 20:30 America/Chicago

    for (const storedZone of ['America/Chicago', null, 'Invalid/Stored_Zone'] as const) {
      const visitRow = {
        id: '1',
        slug: 'vis000000000000000000001',
        patientId: PATIENT_ID,
        scheduledAt: visitInstant,
        timeZone: storedZone,
        appointmentTypeKey: null,
      }
      const presenterService = createCarePresenterService(
        {
          findPatientBySlug: vi.fn(async () => ({
            id: PATIENT_ID,
            slug: PATIENT_SLUG,
            givenName: 'Test',
            familyName: 'Patient',
            dateOfBirth: '1970-01-01',
          })),
          findPatientsByIds: vi.fn(async () => [
            {
              id: PATIENT_ID,
              slug: PATIENT_SLUG,
              givenName: 'Test',
              familyName: 'Patient',
              dateOfBirth: '1970-01-01',
            },
          ]),
          findVisitBySlug: vi.fn(async () => visitRow),
          findVisitsByIds: vi.fn(async () => [visitRow]),
          findUsersByIds: vi.fn(async () => [
            { id: 1, slug: 'usr000000000000000000001', firstName: 'Pat', lastName: 'Provider' },
          ]),
          findSessionBySlug: vi.fn(async () => null),
          findOpenSessionForUser: vi.fn(async () => null),
          listOpenSessions: vi.fn(async () => []),
          listOpenSessionsForUser: vi.fn(async () => []),
          listSessionsForPatient: vi.fn(async () => []),
          insertSession: vi.fn(async (input) => ({
            id: 1,
            slug: 'ses000000000000000000001',
            orgId: input.orgId,
            patientId: input.patientId,
            visitId: input.visitId,
            presenterUserId: input.presenterUserId,
            actingAsUserId: input.actingAsUserId ?? null,
            startedAt: input.startedAt,
            lastSeenAt: input.startedAt,
            suspendedAt: null,
            endedAt: null,
            endReason: null,
          })),
          touchSession: vi.fn(async () => undefined),
          endSessionIfOpen: vi.fn(async () => true),
          findOpenScreens: vi.fn(async () => []),
          showScreen: vi.fn(async () => ({ kind: 'not_active' as const })),
          hideOpenScreen: vi.fn(async () => ({ kind: 'not_active' as const })),
          listScreens: vi.fn(async () => []),
        },
        () => now,
      )

      const started = await presenterService.start({
        orgId: ORG_ID,
        presenterUserId: 1,
        actingAsUserId: null,
        patientSlug: PATIENT_SLUG,
        visitSlug: 'vis000000000000000000001',
      })
      expect(started.kind).toBe('ok')

      const lookupOut = await createCdrLaunchLookupService(
        makeStore({
          listPatientVisitsInWindow: vi.fn(async () => [
            makeVisit({
              slug: 'vis000000000000000000001',
              scheduledAt: visitInstant,
              locationTimeZone: storedZone,
            }),
          ]),
        }),
        () => now,
      ).lookup({
        orgId: ORG_ID,
        patientSlug: PATIENT_SLUG,
        appointmentId: null,
        workspaceAvailable: true,
      })

      expect(started.kind === 'ok' && started.session.visit.calendarDate).toBe('2026-12-09')
      expect(lookupOut.kind === 'ok' && lookupOut.response.todaysVisits).toHaveLength(1)
      expect(lookupOut.kind === 'ok' && lookupOut.response.todaysVisits[0]?.timeZone).toBe(
        'America/Chicago',
      )
    }
  })
})
