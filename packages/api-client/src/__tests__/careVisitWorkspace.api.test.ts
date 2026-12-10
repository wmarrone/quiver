import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import {
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  deriveWorkspaceStepStatuses,
  type CareVisitWorkspaceResponse,
  type CareVisitWorkspaceSectionEnvelope,
  type CareVisitWorkspaceSectionKey,
} from '@quiver/types'
import { ApiClient } from '../client.js'
import { ApiError, parseCareVisitWorkspaceConflict } from '../errors.js'

const baseUrl = 'http://127.0.0.1:4712'
const PATIENT = 'p'.repeat(24)
const VISIT = 'v'.repeat(24)

const server = setupServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function emptySections(): Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope> {
  const out = {} as Record<CareVisitWorkspaceSectionKey, CareVisitWorkspaceSectionEnvelope>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    out[key] = { data: null, version: 0 }
  }
  return out
}

describe('careVisitWorkspace api-client', () => {
  it('GET parses CareVisitWorkspaceResponse and forwards X-Org-Context', async () => {
    const sections = emptySections()
    const payload: CareVisitWorkspaceResponse = {
      workspaceSlug: null,
      patientSlug: PATIENT,
      visitSlug: VISIT,
      visitDate: '2026-11-30',
      appointmentTypeKey: 'testing',
      appointmentTypeName: 'New Patient Eval',
      railMode: 'eval',
      sections,
      stepStatuses: deriveWorkspaceStepStatuses(sections),
      priorEvaluationContext: null,
      activePriorReferralHold: null,
      priorReferralHoldUnknown: false,
    }
    server.use(
      http.get(
        `${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/workspace`,
        ({ request }) => {
          expect(request.headers.get('X-Org-Context')).toBe('clinic-a')
          return HttpResponse.json(payload)
        },
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const res = await client.careVisitWorkspace.get(PATIENT, VISIT, 'clinic-a')
    expect(res).toEqual(payload)
  })

  it('PATCH parses minimal PatchCareVisitWorkspaceResponse', async () => {
    server.use(
      http.patch(
        `${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/workspace`,
        async ({ request }) => {
          expect(request.headers.get('X-Org-Context')).toBe('clinic-a')
          const body = await request.json()
          expect(body).toEqual({
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: { schemaVersion: 1 },
          })
          return HttpResponse.json({
            workspaceSlug: 'w'.repeat(24),
            sectionKey: 'intakeReview',
            data: { schemaVersion: 1 },
            version: 1,
          })
        },
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const res = await client.careVisitWorkspace.patchSection(
      PATIENT,
      VISIT,
      { sectionKey: 'intakeReview', expectedVersion: 0, payload: { schemaVersion: 1 } },
      'clinic-a',
    )
    expect(res).toEqual({
      workspaceSlug: 'w'.repeat(24),
      sectionKey: 'intakeReview',
      data: { schemaVersion: 1 },
      version: 1,
    })
  })

  it('preserves RFC 7807 extensions on 409 conflict and parses via parseCareVisitWorkspaceConflict', async () => {
    server.use(
      http.patch(`${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/workspace`, () =>
        HttpResponse.json(
          {
            type: '/problems/conflict',
            title: 'Version conflict',
            status: 409,
            code: 'VERSION_CONFLICT',
            sectionKey: 'intakeReview',
            currentVersion: 2,
          },
          { status: 409, headers: { 'Content-Type': 'application/problem+json' } },
        ),
      ),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    let caught: unknown
    try {
      await client.careVisitWorkspace.patchSection(PATIENT, VISIT, {
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1 },
      })
    } catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(ApiError)
    expect((caught as ApiError).extensions).toEqual({
      sectionKey: 'intakeReview',
      currentVersion: 2,
    })
    expect(parseCareVisitWorkspaceConflict(caught)).toEqual({
      code: 'VERSION_CONFLICT',
      sectionKey: 'intakeReview',
      currentVersion: 2,
    })
    expect(parseCareVisitWorkspaceConflict(new Error('other'))).toBeNull()
    expect(
      parseCareVisitWorkspaceConflict(
        new ApiError({ type: '/problems/not-found', title: 'Not found', status: 404 }),
      ),
    ).toBeNull()
  })

  it('GET parses capabilities and client.cdr.getPatientVisitIntake parses QVR-222 visit fields', async () => {
    const sections = emptySections()
    const payload: CareVisitWorkspaceResponse = {
      workspaceSlug: 'w'.repeat(24),
      patientSlug: PATIENT,
      visitSlug: VISIT,
      visitDate: '2026-12-01',
      appointmentTypeKey: 'testing',
      appointmentTypeName: 'New Patient Eval',
      railMode: 'eval',
      sections,
      stepStatuses: deriveWorkspaceStepStatuses(sections),
      priorEvaluationContext: null,
      activePriorReferralHold: null,
      priorReferralHoldUnknown: false,
      capabilities: {
        canRecordReferralHold: true,
        canEditReferralHold: true,
        canMarkIntakeReviewed: true,
        canClearReferralHold: false,
        canRemoveReferralInError: false,
      },
    }
    server.use(
      http.get(`${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/workspace`, () =>
        HttpResponse.json(payload),
      ),
      http.get(`${baseUrl}/api/cdr/patients/${PATIENT}/visits/${VISIT}/intake`, ({ request }) => {
        expect(request.headers.get('X-Org-Context')).toBe('clinic-a')
        return HttpResponse.json({
          status: 'connected',
          assignmentActive: true,
          snapshot: null,
          discrepanciesChecked: false,
          latestSubmittedAt: '2026-12-01T12:00:00.000Z',
          discrepancyRecordValues: { email: 'pat@example.test' },
        })
      }),
    )
    const client = new ApiClient({ baseUrl, defaultTimeoutMs: 0 })
    const ws = await client.careVisitWorkspace.get(PATIENT, VISIT, 'clinic-a')
    expect(ws.capabilities).toEqual({
      canRecordReferralHold: true,
      canEditReferralHold: true,
      canMarkIntakeReviewed: true,
      canClearReferralHold: false,
      canRemoveReferralInError: false,
    })

    const visitIntake = await client.cdr.getPatientVisitIntake(PATIENT, VISIT, 'clinic-a')
    expect(visitIntake).toEqual({
      status: 'connected',
      assignmentActive: true,
      snapshot: null,
      discrepanciesChecked: false,
      latestSubmittedAt: '2026-12-01T12:00:00.000Z',
      discrepancyRecordValues: { email: 'pat@example.test' },
    })
  })
})
