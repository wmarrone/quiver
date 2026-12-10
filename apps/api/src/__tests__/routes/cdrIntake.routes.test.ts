import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
  patientIntakeForVisitResponseSchema,
} from '@quiver/types'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { createOrgIntakeAssignmentController } from '../../controllers/orgIntakeAssignmentController'
import { CdrIntakeFormAssignment } from '../../entities/CdrIntakeFormAssignment'
import { CdrPatient } from '../../entities/CdrPatient'
import { CdrVisit } from '../../entities/CdrVisit'
import { Org } from '../../entities/Org'
import { isNeverAgentPath } from '../../mcp/assistantBearerWriteRoutes'
import { createCdrRouter } from '../../routes/cdr'
import type { AuditLogWriter } from '../../services/audit/AuditLogWriter'
import { requireOperator } from '../../services/authz/operatorAccess'
import { testPrincipal } from '../testPrincipal'

const mockResolveEffectiveFeatures = vi.fn()
vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolveEffectiveFeatures(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const AUD_PRACTICE_TYPE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const ORG_ID = 42
const ORG_SLUG = 'orgtestslug1234567890123'
const PATIENT_SLUG = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const VISIT_SLUG = 'bbbbbbbbbbbbbbbbbbbbbbbb'

function grant(keys: string[]): void {
  mockResolveEffectiveFeatures.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function makeSnapshotEntity(overrides: Record<string, unknown> = {}) {
  return {
    id: '101',
    slug: 'snap11111111111111111111',
    orgId: ORG_ID,
    assignmentId: '1',
    mappingVersionId: '1',
    sourceCaptureId: '50',
    sunoFormId: 'syn_form_1',
    sunoSubmissionId: 'sub-1',
    sunoPatientId: 'pat-ehr-1',
    sunoAppointmentId: 'apt-ehr-1',
    snapshotVersion: 2,
    canonicalAnswersSha256: 'a'.repeat(64),
    definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
    definitionVersion: 1,
    submittedName: 'Alex Sample',
    submittedEmail: 'alex@example.test',
    originalSubmittedAt: new Date('2026-11-10T10:00:00.000Z'),
    submittedAt: new Date('2026-11-11T10:00:00.000Z'),
    importedAt: new Date('2026-11-11T10:05:00.000Z'),
    answersJson: { full_name: 'Alex Sample', email: 'other@example.test' },
    sectionVerificationJson: {
      '1': 'verified',
      '2': 'unverified',
      '3': 'unverified',
      '4': 'unverified',
    },
    conceptVerificationJson: { full_name: 'verified', email: 'verified' },
    completenessJson: { status: 'complete', missingRequired: [] },
    dssi11Json: { status: 'unavailable', reason: 'unverified_mapping' },
    importedConsentsJson: [],
    unmappedAnswersJson: [],
    ...overrides,
  }
}

describe('QVR-221 CDR intake & org intake-assignment routes (AC4, AC4b, AC5, AC8, BH221P-1/2, Q221-BH3)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    grant(['cdr.clinical-review.read'])
  })

  function buildCdrApp(opts: {
    principal?: ReturnType<typeof testPrincipal>
    viewEnabled?: boolean
    auditLog?: ReturnType<typeof vi.fn>
    assignmentActive?: boolean
    snapshots?: ReturnType<typeof makeSnapshotEntity>[]
    unmatchedRaw?: Array<Record<string, unknown>>
  }) {
    const auditLog = opts.auditLog ?? vi.fn().mockResolvedValue(undefined)
    const snapshots = opts.snapshots ?? []
    const unmatchedRaw = opts.unmatchedRaw ?? []

    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === CdrPatient) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: 500,
              orgId: ORG_ID,
              slug: PATIENT_SLUG,
              givenName: 'Alex',
              familyName: 'Sample',
              preferredName: null,
              displayFullName: 'Alex Sample',
              dateOfBirth: null,
              email: 'alex@example.test',
              phone: null,
              addressLine1: null,
              addressLine2: null,
              city: null,
              state: null,
              postalCode: null,
            }),
          }
        }
        if (entity === CdrVisit) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: '9001',
              orgId: ORG_ID,
              patientId: 500,
              slug: VISIT_SLUG,
              locationId: null,
              endedAt: new Date('2026-11-12T00:00:00.000Z'),
              scheduledEndAt: null,
              startedAt: null,
              scheduledAt: new Date('2026-11-11T12:00:00.000Z'),
              visitAnchorAt: null,
            }),
          }
        }
        if (entity === CdrIntakeFormAssignment) {
          return {
            count: vi.fn().mockResolvedValue(opts.assignmentActive ? 1 : 0),
          }
        }
        return { findOne: vi.fn().mockResolvedValue(null), count: vi.fn().mockResolvedValue(0) }
      },
      createQueryBuilder: () => {
        const qb = {
          innerJoin: () => qb,
          leftJoin: () => qb,
          select: () => qb,
          addSelect: () => qb,
          where: () => qb,
          andWhere: () => qb,
          orderBy: () => qb,
          addOrderBy: () => qb,
          getRawAndEntities: vi.fn().mockResolvedValue({
            entities: snapshots,
            raw: snapshots.map((s) => ({
              snapshot_id_key: s.id,
              mv_version_number: 1,
              link_visit_id: '9001',
              visit_slug: VISIT_SLUG,
            })),
          }),
        }
        return qb
      },
      query: vi.fn().mockImplementation(async (sql: string) => {
        if (sql.includes('COUNT(*)')) return [{ cnt: unmatchedRaw.length }]
        return unmatchedRaw
      }),
    } as unknown as DataSource

    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal =
        opts.principal ??
        testPrincipal({
          userId: 7,
          homeUserId: 7,
          orgId: ORG_ID,
          effectiveOrgId: ORG_ID,
          canAccessPhi: true,
        })
      req.audit = { log: auditLog } as unknown as AuditLogWriter
      next()
    })
    app.use(
      '/api/cdr',
      createCdrRouter({
        dataSource,
        encryptedFields: {} as never,
        platformSettings: {} as never,
        isPatientIntakeViewEnabled: async () => opts.viewEnabled ?? true,
      }),
    )
    return { app, auditLog }
  }

  it('denies missing feature (403) and canAccessPhi=false (403)', async () => {
    grant([])
    const { app: noFeatureApp } = buildCdrApp({})
    expect(
      (await request(noFeatureApp).get(`/api/cdr/patients/${PATIENT_SLUG}/intake`)).status,
    ).toBe(403)
    expect((await request(noFeatureApp).get('/api/cdr/unmatched-intakes')).status).toBe(403)

    grant(['cdr.clinical-review.read'])
    const { app: noPhiApp } = buildCdrApp({
      principal: testPrincipal({
        userId: 7,
        orgId: ORG_ID,
        effectiveOrgId: ORG_ID,
        canAccessPhi: false,
      }),
    })
    expect((await request(noPhiApp).get(`/api/cdr/patients/${PATIENT_SLUG}/intake`)).status).toBe(
      403,
    )
    expect(
      (await request(noPhiApp).get(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/intake`))
        .status,
    ).toBe(403)
    expect((await request(noPhiApp).get('/api/cdr/unmatched-intakes')).status).toBe(403)
  })

  it('returns 404 on all intake read routes when platform.patient_intake_view_enabled is OFF', async () => {
    const { app } = buildCdrApp({ viewEnabled: false })
    expect((await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/intake`)).status).toBe(404)
    expect(
      (await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/intake`))
        .status,
    ).toBe(404)
    expect((await request(app).get('/api/cdr/unmatched-intakes')).status).toBe(404)
  })

  it('fails closed with HTTP 500 problem+json when audit fails (BH221P-2)', async () => {
    const auditLog = vi.fn().mockRejectedValue(new Error('audit db down'))
    const { app } = buildCdrApp({ auditLog, assignmentActive: true })

    const res = await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/intake`)
    expect(res.status).toBe(500)
    expect(res.headers['content-type']).toContain('application/problem+json')
  })

  it('keeps existing snapshots visible when assignment is deactivated and computes discrepancies on latest only (FLO221P-1, FLO221P-3)', async () => {
    const latest = makeSnapshotEntity({ id: '102', snapshotVersion: 2 })
    const older = makeSnapshotEntity({
      id: '101',
      snapshotVersion: 1,
      submittedAt: new Date('2026-11-10T10:00:00.000Z'),
    })
    const { app, auditLog } = buildCdrApp({
      assignmentActive: false,
      snapshots: [latest, older],
    })

    const res = await request(app).get(`/api/cdr/patients/${PATIENT_SLUG}/intake`)
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('connected')
    expect(res.body.assignmentActive).toBe(false)
    expect(res.body.snapshots).toHaveLength(2)
    expect(res.body.snapshots[0].snapshotVersion).toBe(2)
    expect(res.body.snapshots[0].discrepancies).toEqual([
      { conceptKey: 'email', flag: 'differs_from_cdr' },
    ])
    expect(res.body.snapshots[1].discrepancies).toEqual([])
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: CDR_AUDIT_ACTIONS.intakeSnapshot.read }),
      expect.anything(),
    )
  })

  it('returns per-submission unmatched rows with retryExpired flag and zero clinical answers (FLO221P2-1)', async () => {
    const { app, auditLog } = buildCdrApp({
      assignmentActive: false,
      unmatchedRaw: [
        {
          snapshotSlug: 'snap11111111111111111111',
          sunoSubmissionId: 'sub-old',
          sunoPatientId: 'pat-missing',
          sunoFormId: 'syn_form_1',
          snapshotVersion: 2,
          submittedName: 'Taylor Sample',
          submittedEmail: 'taylor@example.test',
          originalSubmittedAt: new Date('2026-09-01T10:00:00.000Z'),
          submittedAt: new Date('2026-09-02T10:00:00.000Z'),
          importedAt: new Date('2026-09-02T10:05:00.000Z'),
          unmatchedReason: 'patient_not_synced',
        },
      ],
    })

    const res = await request(app).get('/api/cdr/unmatched-intakes')
    expect(res.status).toBe(200)
    expect(res.body.status).toBe('connected')
    expect(res.body.assignmentActive).toBe(false)
    expect(res.body.items).toHaveLength(1)
    expect(res.body.items[0].retryExpired).toBe(true)
    expect(res.body.items[0].answers).toBeUndefined()
    expect(auditLog).toHaveBeenCalledWith(
      expect.objectContaining({ action: CDR_AUDIT_ACTIONS.intakeSnapshot.unmatchedList }),
      expect.anything(),
    )
  })

  it('org intake-assignment routes enforce operator guard, strict sunoFormId (BH221P-1), definitionSlug pin (Bob 6b), fail-closed 500 audit, and never-agent list (Q221-BH3)', async () => {
    expect(isNeverAgentPath(`/api/orgs/${ORG_SLUG}/intake-assignment`)).toBe(true)
    expect(isNeverAgentPath(`/api/orgs/${ORG_SLUG}/intake-assignment/propose`)).toBe(true)

    const sunoSpy = vi.fn()
    const auditLog = vi.fn().mockResolvedValue(undefined)
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return {
            findOne: vi.fn().mockResolvedValue({
              id: ORG_ID,
              slug: ORG_SLUG,
              type: AUD_PRACTICE_TYPE,
              deactivatedAt: null,
            }),
          }
        }
        return { findOne: vi.fn().mockResolvedValue(null), find: vi.fn().mockResolvedValue([]) }
      },
    } as unknown as DataSource

    const ctrl = createOrgIntakeAssignmentController({
      dataSource,
      encryptedFields: {} as never,
      createSunoClient: () => ({ getIntakeFormDetails: sunoSpy }),
    })

    const app = express()
    app.use(express.json())
    let currentPrincipal = testPrincipal({
      userId: 7,
      orgId: ORG_ID,
      effectiveOrgId: ORG_ID,
      homeOrgType: 2, // non-operator clinic
      isAdmin: false,
      homeIsAdmin: false,
    })
    app.use((req, _res, next) => {
      req.principal = currentPrincipal
      req.audit = { log: auditLog } as unknown as AuditLogWriter
      next()
    })
    const op = requireOperator()
    app.get('/api/orgs/:slug/intake-assignment', op, ctrl.get)
    app.post('/api/orgs/:slug/intake-assignment/propose', op, ctrl.propose)
    app.put('/api/orgs/:slug/intake-assignment', op, ctrl.upsert)
    app.delete('/api/orgs/:slug/intake-assignment', op, ctrl.remove)

    // Non-operator gets 403
    expect((await request(app).get(`/api/orgs/${ORG_SLUG}/intake-assignment`)).status).toBe(403)

    // Switch to operator
    currentPrincipal = testPrincipal({
      userId: 1,
      orgId: 1,
      effectiveOrgId: 1,
      homeOrgType: PLATFORM_ORG_TYPE_CODE,
      isAdmin: true,
      homeIsAdmin: true,
    })

    // BH221P-1: invalid sunoFormId -> 400 BEFORE any Suno call
    const badFormRes = await request(app)
      .post(`/api/orgs/${ORG_SLUG}/intake-assignment/propose`)
      .send({ sunoFormId: '../bad/path' })
    expect(badFormRes.status).toBe(400)
    expect(sunoSpy).not.toHaveBeenCalled()

    // Bob item 6b: stub-patient-intake rejected with 400
    const badDefRes = await request(app)
      .put(`/api/orgs/${ORG_SLUG}/intake-assignment`)
      .send({
        sunoFormId: 'form_100',
        definitionSlug: 'stub-patient-intake',
        definitionVersion: 1,
        sourceSchemaFingerprint: 'a'.repeat(64),
        sourceSchema: { formId: 'form_100', title: null, questions: [] },
        headerRoles: {
          submittedNameQuestionIds: [],
          submittedEmailQuestionId: null,
          ignoredPracticeQuestionIds: [],
        },
        conceptMappings: [],
        consentMappings: [],
        sectionVerification: { '1': 'verified', '2': 'verified', '3': 'verified', '4': 'verified' },
        dssi11Mapping: null,
      })
    expect(badDefRes.status).toBe(400)

    // BH221P-2: audit failure on DELETE returns 500 problem+json
    auditLog.mockRejectedValueOnce(new Error('audit down'))
    const auditFailRes = await request(app).delete(`/api/orgs/${ORG_SLUG}/intake-assignment`)
    expect(auditFailRes.status).toBe(500)
    expect(auditFailRes.headers['content-type']).toContain('application/problem+json')
  })

  it('rejects non-practice or deactivated orgs with 422 on all intake-assignment routes (BH221C-3)', async () => {
    const sunoSpy = vi.fn()
    let orgRecord: { id: number; slug: string; type: number; deactivatedAt: Date | null } = {
      id: ORG_ID,
      slug: ORG_SLUG,
      type: PLATFORM_ORG_TYPE_CODE, // ineligible non-practice org
      deactivatedAt: null,
    }
    const dataSource = {
      getRepository: (entity: unknown) => {
        if (entity === Org) {
          return { findOne: vi.fn().mockImplementation(async () => orgRecord) }
        }
        return { findOne: vi.fn().mockResolvedValue(null), find: vi.fn().mockResolvedValue([]) }
      },
    } as unknown as DataSource

    const ctrl = createOrgIntakeAssignmentController({
      dataSource,
      encryptedFields: {} as never,
      createSunoClient: () => ({ getIntakeFormDetails: sunoSpy }),
    })

    const app = express()
    app.use(express.json())
    app.use((req, _res, next) => {
      req.principal = testPrincipal({
        userId: 1,
        orgId: 1,
        effectiveOrgId: 1,
        homeOrgType: PLATFORM_ORG_TYPE_CODE,
        isAdmin: true,
        homeIsAdmin: true,
      })
      req.audit = { log: vi.fn().mockResolvedValue(undefined) } as unknown as AuditLogWriter
      next()
    })
    const op = requireOperator()
    app.get('/api/orgs/:slug/intake-assignment', op, ctrl.get)
    app.post('/api/orgs/:slug/intake-assignment/propose', op, ctrl.propose)
    app.put('/api/orgs/:slug/intake-assignment', op, ctrl.upsert)
    app.delete('/api/orgs/:slug/intake-assignment', op, ctrl.remove)

    // Non-practice org -> 422 across all 4 routes
    for (const res of [
      await request(app).get(`/api/orgs/${ORG_SLUG}/intake-assignment`),
      await request(app)
        .post(`/api/orgs/${ORG_SLUG}/intake-assignment/propose`)
        .send({ sunoFormId: 'form_100' }),
      await request(app)
        .put(`/api/orgs/${ORG_SLUG}/intake-assignment`)
        .send({
          sunoFormId: 'form_100',
          definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
          definitionVersion: 1,
          sourceSchemaFingerprint: 'a'.repeat(64),
          sourceSchema: { formId: 'form_100', title: null, questions: [] },
          headerRoles: {
            submittedNameQuestionIds: [],
            submittedEmailQuestionId: null,
            ignoredPracticeQuestionIds: [],
          },
          conceptMappings: [],
          consentMappings: [],
          sectionVerification: {
            '1': 'verified',
            '2': 'verified',
            '3': 'verified',
            '4': 'verified',
          },
          dssi11Mapping: null,
        }),
      await request(app).delete(`/api/orgs/${ORG_SLUG}/intake-assignment`),
    ]) {
      expect(res.status).toBe(422)
      expect(res.body.type).toBe('/problems/cdr-org-not-eligible')
    }
    expect(sunoSpy).not.toHaveBeenCalled()

    // Deactivated practice org -> also 422
    orgRecord = {
      id: ORG_ID,
      slug: ORG_SLUG,
      type: AUD_PRACTICE_TYPE,
      deactivatedAt: new Date('2026-10-01T00:00:00.000Z'),
    }
    const deactivatedRes = await request(app).get(`/api/orgs/${ORG_SLUG}/intake-assignment`)
    expect(deactivatedRes.status).toBe(422)
    expect(deactivatedRes.body.type).toBe('/problems/cdr-org-not-eligible')
  })

  it('QVR-222 AC 2 & AC 17: visit intake returns discrepanciesChecked, latestSubmittedAt, and discrepancyRecordValues while keeping QVR-221 guards', async () => {
    const olderSnap = makeSnapshotEntity({
      id: '101',
      slug: 'snapold11111111111111111',
      submittedAt: new Date('2026-11-11T10:00:00.000Z'),
      answersJson: { full_name: 'Alex Sample', email: 'other@example.test' },
    })
    const newerSnap = makeSnapshotEntity({
      id: '102',
      slug: 'snapnew22222222222222222',
      submittedAt: new Date('2026-11-14T10:00:00.000Z'),
      answersJson: { full_name: 'Alex Sample', email: 'newest@example.test' },
    })

    // Latest snapshot selected for visit -> discrepanciesChecked=true + recordValues populated
    grant(['bullseye.viewer'])
    const latestAudit = vi.fn().mockResolvedValue(undefined)
    const { app: appLatest } = buildCdrApp({
      assignmentActive: true,
      snapshots: [olderSnap],
      auditLog: latestAudit,
    })
    const latestRes = await request(appLatest).get(
      `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/intake`,
    )
    expect(latestRes.status).toBe(200)
    const parsedLatest = patientIntakeForVisitResponseSchema.parse(latestRes.body)
    expect(parsedLatest.status).toBe('connected')
    if (parsedLatest.status === 'connected') {
      expect(parsedLatest.discrepanciesChecked).toBe(true)
      expect(parsedLatest.latestSubmittedAt).toBe('2026-11-11T10:00:00.000Z')
      expect(parsedLatest.discrepancyRecordValues).toEqual({ email: 'alex@example.test' })
    }
    // Audit log carries no PHI values
    expect(JSON.stringify(latestAudit.mock.calls)).not.toContain('alex@example.test')

    // Newer snapshot exists after visit end -> older snapshot selected, discrepanciesChecked=false
    const { app: appOlder } = buildCdrApp({
      assignmentActive: true,
      snapshots: [newerSnap, olderSnap],
    })
    const olderRes = await request(appOlder).get(
      `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/intake`,
    )
    expect(olderRes.status).toBe(200)
    const parsedOlder = patientIntakeForVisitResponseSchema.parse(olderRes.body)
    expect(parsedOlder.status).toBe('connected')
    if (parsedOlder.status === 'connected') {
      expect(parsedOlder.snapshot?.snapshotSlug).toBe(olderSnap.slug)
      expect(parsedOlder.discrepanciesChecked).toBe(false)
      expect(parsedOlder.latestSubmittedAt).toBe('2026-11-14T10:00:00.000Z')
      expect(parsedOlder.snapshot?.discrepancies).toEqual([])
      expect(parsedOlder.discrepancyRecordValues).toEqual({})
    }

    // canAccessPhi=false still refused with 403
    const { app: appNoPhi } = buildCdrApp({
      principal: testPrincipal({
        userId: 9,
        orgId: ORG_ID,
        effectiveOrgId: ORG_ID,
        canAccessPhi: false,
      }),
      assignmentActive: true,
      snapshots: [olderSnap],
    })
    const denied = await request(appNoPhi).get(
      `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/intake`,
    )
    expect(denied.status).toBe(403)
  })
})
