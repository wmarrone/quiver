import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { AuditUnavailableError } from '../../services/audit/requireAuditLog'
import {
  createCdrLaunchLookupService,
  type CdrLaunchLookupStore,
  type CdrLaunchLookupVisitRecord,
} from '../../services/cdr/launchLookup/cdrLaunchLookupService'
import { testPrincipal } from '../testPrincipal'

const mockResolve = vi.fn()

vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolve(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const ORG_ID = 101
const PATIENT_ID = 888
const PATIENT_SLUG = 'pat000000000000000000001'
const VISIT_SLUG = 'vis000000000000000000001'

function grant(keys: string[]) {
  mockResolve.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function makePrincipal(overrides: Partial<ReturnType<typeof testPrincipal>> = {}) {
  return testPrincipal({
    userId: 42,
    homeUserId: 42,
    orgId: ORG_ID,
    effectiveOrgId: ORG_ID,
    canAccessPhi: true,
    ...overrides,
  })
}

function makeVisit(
  overrides: Partial<CdrLaunchLookupVisitRecord> = {},
): CdrLaunchLookupVisitRecord {
  return {
    slug: VISIT_SLUG,
    patientId: PATIENT_ID,
    deactivatedAt: null,
    scheduledAt: new Date('2026-12-09T16:00:00.000Z'),
    status: 'confirmed',
    locationTimeZone: 'America/Chicago',
    appointmentTypeName: 'Hearing Evaluation',
    ...overrides,
  }
}

function buildApp(
  opts: {
    principal?: ReturnType<typeof testPrincipal> | null
    gateEnabled?: boolean
    store?: Partial<CdrLaunchLookupStore>
    auditFail?: boolean
  } = {},
) {
  const auditLog = opts.auditFail
    ? vi.fn(async () => {
        throw new AuditUnavailableError()
      })
    : vi.fn(async () => undefined)

  const store: CdrLaunchLookupStore = {
    findActivePatient: vi.fn(async (orgId, slug) =>
      orgId === ORG_ID && slug === PATIENT_SLUG ? { id: PATIENT_ID, slug: PATIENT_SLUG } : null,
    ),
    findOrgEhrSystem: vi.fn(async () => 1),
    findVisitByEhrId: vi.fn(async (_orgId, _ehrSystem, ehrId) =>
      ehrId === '777002' ? makeVisit() : null,
    ),
    listPatientVisitsInWindow: vi.fn(async () => [makeVisit()]),
    ...opts.store,
  }

  const service = createCdrLaunchLookupService(store, () => new Date('2026-12-09T18:00:00.000Z'))

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    if (opts.principal !== null) {
      req.principal = opts.principal ?? makePrincipal()
    }
    req.audit = { log: auditLog } as unknown as typeof req.audit
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: { getRepository: vi.fn(() => ({})) } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      cdrLaunchLookupService: service,
      isCareVisitWorkspaceEnabled: async () => opts.gateEnabled ?? true,
    }),
  )

  return { app, auditLog, store }
}

describe('GET /api/cdr/patients/:patientSlug/launch-lookup (QVR-245 AC 5, AC 9)', () => {
  beforeEach(() => {
    mockResolve.mockReset()
    grant(['cdr.clinical-review.read'])
  })

  it('returns 401 when signed out', async () => {
    const { app } = buildApp({ principal: null })
    const res = await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/launch-lookup`)
    expect(res.status).toBe(401)
  })

  it('returns 403 for bullseye.viewer-only, missing feature, or canAccessPhi=false', async () => {
    grant(['bullseye.viewer'])
    const viewerApp = buildApp()
    const viewerRes = await request(viewerApp.app).get(
      `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup`,
    )
    expect(viewerRes.status).toBe(403)

    grant([])
    const noneApp = buildApp()
    expect(
      (await request(noneApp.app).get(`/api/cdr/patients/${PATIENT_SLUG}/launch-lookup`)).status,
    ).toBe(403)

    grant(['cdr.clinical-review.read'])
    const noPhiApp = buildApp({ principal: makePrincipal({ canAccessPhi: false }) })
    expect(
      (await request(noPhiApp.app).get(`/api/cdr/patients/${PATIENT_SLUG}/launch-lookup`)).status,
    ).toBe(403)
  })

  it('returns 404 for unknown, cross-org, or deactivated patient and writes no audit row', async () => {
    const { app, auditLog } = buildApp({
      principal: makePrincipal({ effectiveOrgId: ORG_ID + 1 }),
    })
    const crossOrg = await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/launch-lookup`)
    expect(crossOrg.status).toBe(404)
    expect(auditLog).not.toHaveBeenCalled()

    const { app: app2, auditLog: audit2 } = buildApp()
    const unknown = await request(app2).get(
      '/api/cdr/patients/pat999999999999999999999/launch-lookup',
    )
    expect(unknown.status).toBe(404)
    expect(audit2).not.toHaveBeenCalled()
  })

  it('validates patientSlug and optional single digits-only <=20 char appointmentId (400 on bad input)', async () => {
    const { app } = buildApp()
    expect((await request(app).get('/api/cdr/patients/bad-slug!/launch-lookup')).status).toBe(400)
    expect(
      (await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=abc`))
        .status,
    ).toBe(400)
    expect(
      (
        await request(app).get(
          `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=123456789012345678901`,
        )
      ).status,
    ).toBe(400)
    expect(
      (
        await request(app).get(
          `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=777002&appointmentId=777003`,
        )
      ).status,
    ).toBe(400)
  })

  it('returns matched visit + todaysVisits and writes conditional client=sidecar audit row (BH245P-2)', async () => {
    const { app, auditLog } = buildApp()

    const sidecarRes = await request(app).get(
      `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=777002&client=sidecar`,
    )
    expect(sidecarRes.status).toBe(200)
    expect(sidecarRes.body).toEqual({
      workspaceAvailable: true,
      visit: {
        slug: VISIT_SLUG,
        scheduledAt: '2026-12-09T16:00:00.000Z',
        timeZone: 'America/Chicago',
        appointmentTypeName: 'Hearing Evaluation',
        status: 'confirmed',
      },
      todaysVisits: [
        {
          slug: VISIT_SLUG,
          scheduledAt: '2026-12-09T16:00:00.000Z',
          timeZone: 'America/Chicago',
          appointmentTypeName: 'Hearing Evaluation',
          status: 'confirmed',
        },
      ],
    })

    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.visit.lookup,
        resourceType: 'cdr_patient',
        resourceId: PATIENT_ID,
        details: {
          patientSlug: PATIENT_SLUG,
          matched: true,
          todaysCount: 1,
          client: 'sidecar',
        },
      }),
      expect.anything(),
    )
    expect(JSON.stringify(auditLog.mock.calls)).not.toContain('777002')

    // Direct call without client=sidecar (or with another client value) omits client marker
    auditLog.mockClear()
    const directRes = await request(app).get(
      `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=999999&client=other`,
    )
    expect(directRes.status).toBe(200)
    expect(directRes.body.visit).toBeNull()
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.visit.lookup,
        resourceType: 'cdr_patient',
        resourceId: PATIENT_ID,
        details: {
          patientSlug: PATIENT_SLUG,
          matched: false,
          todaysCount: 1,
        },
      }),
      expect.anything(),
    )
  })

  it('returns workspaceAvailable=false and zero visit data when gate is off (AC 5)', async () => {
    const { app, store, auditLog } = buildApp({ gateEnabled: false })
    const res = await request(app).get(
      `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=777002&client=sidecar`,
    )
    expect(res.status).toBe(200)
    expect(res.body).toEqual({
      workspaceAvailable: false,
      visit: null,
      todaysVisits: [],
    })
    expect(store.findVisitByEhrId).not.toHaveBeenCalled()
    expect(store.listPatientVisitsInWindow).not.toHaveBeenCalled()
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({
        action: CDR_AUDIT_ACTIONS.visit.lookup,
        resourceType: 'cdr_patient',
        resourceId: PATIENT_ID,
        details: {
          patientSlug: PATIENT_SLUG,
          matched: false,
          todaysCount: 0,
          client: 'sidecar',
        },
      }),
      expect.anything(),
    )
  })

  it('fails closed with a generic 500 and zero visit data when audit write fails', async () => {
    const { app } = buildApp({ auditFail: true })
    const res = await request(app).get(
      `/api/cdr/patients/${PATIENT_SLUG}/launch-lookup?appointmentId=777002&client=sidecar`,
    )
    expect(res.status).toBe(500)
    expect(JSON.stringify(res.body)).not.toContain(VISIT_SLUG)
    expect(JSON.stringify(res.body)).not.toContain('777002')
  })
})
