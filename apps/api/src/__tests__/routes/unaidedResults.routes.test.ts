import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CARE_VISIT_WORKSPACE_SECTION_KEYS,
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  deriveActivePriorReferralHold,
  type AudgDataV1,
  type CareVisitWorkspaceSectionKey,
  type PriorReferralHoldCandidate,
} from '@quiver/types'
import { CARE_VISIT_WORKSPACE_AUDIT_ACTIONS } from '../../audit/careVisitWorkspaceAuditActions'
import { CDR_AUDIT_ACTIONS } from '../../audit/cdrAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { AuditUnavailableError } from '../../services/audit/requireAuditLog'
import { createCareVisitWorkspaceService } from '../../services/careVisitWorkspace/careVisitWorkspaceService'
import type {
  CareVisitWorkspaceRow,
  CareVisitWorkspaceStore,
  WorkspaceLiveVisitRow,
  WorkspaceSectionCell,
} from '../../services/careVisitWorkspace/careVisitWorkspaceStore'
import {
  evaluateLaterVisitTakenPlace,
  type LaterVisitCandidate,
} from '../../services/careVisitWorkspace/laterVisitLock'
import { createUnaidedResultsService } from '../../services/unaidedResults/unaidedResultsService'
import type {
  UnaidedResultsAudiogramMeasureRow,
  UnaidedResultsStore,
  UnaidedResultsVisitContext,
} from '../../services/unaidedResults/unaidedResultsStore'
import { testPrincipal } from '../testPrincipal'

const mockResolveEffectiveFeatures = vi.fn()
vi.mock('../../services/featureAccess/resolveEffectiveFeatures', () => ({
  resolveEffectiveFeatures: (...args: unknown[]) => mockResolveEffectiveFeatures(...args),
  isGrantedInAccess: (
    access: { features: string[]; decisions?: Record<string, { granted: boolean }> },
    key: string,
  ) => access.decisions?.[key]?.granted === true || access.features.includes(key),
}))

const REPO_ROOT = join(__dirname, '../../../../..')
const ORG_ID = 42
const PATIENT_ID = 500
const PATIENT_SLUG = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const VISIT_SLUG = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const PRIOR_HOLD_VISIT_SLUG = 'cccccccccccccccccccccccc'
const WORKSPACE_SLUG = 'dddddddddddddddddddddddd'

function makePrincipal(overrides: Partial<ReturnType<typeof testPrincipal>> = {}) {
  return testPrincipal({
    userId: 7,
    homeUserId: 7,
    orgId: ORG_ID,
    effectiveOrgId: ORG_ID,
    canAccessPhi: true,
    ...overrides,
  })
}

function grant(keys: string[]): void {
  mockResolveEffectiveFeatures.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function emptyWorkspaceRow(): CareVisitWorkspaceRow {
  const sections = {} as Record<CareVisitWorkspaceSectionKey, WorkspaceSectionCell>
  for (const key of CARE_VISIT_WORKSPACE_SECTION_KEYS) {
    sections[key] = { raw: null, version: 0 }
  }
  return { id: 777, slug: WORKSPACE_SLUG, orgId: ORG_ID, cdrVisitId: '9001', sections }
}

const VALID_AUDG: AudgDataV1 = {
  noahStandardVersion: '502',
  ears: [
    {
      earSide: 'left',
      stimulusOutput: 'AC',
      hearingInstrumentCondition: 'unaided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 35, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 2000, levelDb: 40, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 4000, levelDb: 45, levelUnit: 'hl', status: 'Normal', masked: false },
      ],
    },
    {
      earSide: 'right',
      stimulusOutput: 'AC',
      hearingInstrumentCondition: 'unaided',
      tonePoints: [
        { frequencyHz: 500, levelDb: 20, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 1000, levelDb: 20, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 2000, levelDb: 25, levelUnit: 'hl', status: 'Normal', masked: false },
        { frequencyHz: 4000, levelDb: 30, levelUnit: 'hl', status: 'Normal', masked: false },
      ],
    },
  ],
}

interface HarnessOptions {
  enabled?: boolean
  principal?: ReturnType<typeof testPrincipal> | null
  measures?: UnaidedResultsAudiogramMeasureRow[]
  laterVisits?: LaterVisitCandidate[]
  priorHolds?: PriorReferralHoldCandidate[]
  now?: Date
  auditError?: Error | null
}

function buildHarness(opts: HarnessOptions = {}) {
  const auditLog = opts.auditError
    ? vi.fn().mockRejectedValue(opts.auditError)
    : vi.fn().mockResolvedValue(undefined)
  const warn = vi.fn()
  const info = vi.fn()
  let storedRow: CareVisitWorkspaceRow | null = null
  let laterVisits = opts.laterVisits ?? []
  const now = opts.now ?? new Date('2026-11-30T18:00:00.000Z')

  const visitCtx: UnaidedResultsVisitContext = {
    patientId: PATIENT_ID,
    patientSlug: PATIENT_SLUG,
    visitId: '9001',
    visitSlug: VISIT_SLUG,
    visitDate: '2026-11-30',
    timeZone: 'America/Chicago',
  }

  const liveVisit: WorkspaceLiveVisitRow = {
    patientId: PATIENT_ID,
    visitId: '9001',
    visitSlug: VISIT_SLUG,
    visitAnchorAt: new Date('2026-11-30T15:00:00.000Z'), // 09:00 America/Chicago
    visitDate: '2026-11-30',
    timeZone: 'America/Chicago',
    appointmentTypeKey: 'testing',
    appointmentTypeName: 'Hearing Evaluation',
  }

  const defaultMeasures: UnaidedResultsAudiogramMeasureRow[] = opts.measures ?? [
    {
      id: '101',
      slug: 'msr-qvr224-0001',
      observedAt: new Date('2026-11-30T16:00:00.000Z'),
      noahSource: 'noah_es_api',
      data: VALID_AUDG as unknown as Record<string, unknown>,
    },
  ]

  const unaidedStore: UnaidedResultsStore = {
    resolveLiveVisit: vi.fn(async (orgId, pSlug, vSlug) => {
      if (orgId === ORG_ID && pSlug === PATIENT_SLUG && vSlug === VISIT_SLUG) return visitCtx
      return null
    }),
    listActiveAudiogramMeasures: vi.fn(async () => defaultMeasures),
  }

  const computeLaterVisit = async (_orgId: number, lv: WorkspaceLiveVisitRow, clock = now) =>
    evaluateLaterVisitTakenPlace(
      {
        visitId: lv.visitId,
        visitAnchorAt: lv.visitAnchorAt,
        visitDate: lv.visitDate,
        timeZone: lv.timeZone ?? 'America/Chicago',
      },
      laterVisits,
      clock,
    )

  const workspaceStore: CareVisitWorkspaceStore = {
    resolveLiveVisit: vi.fn(async (orgId, pSlug, vSlug) => {
      if (orgId === ORG_ID && pSlug === PATIENT_SLUG && vSlug === VISIT_SLUG) return liveVisit
      return null
    }),
    findWorkspace: vi.fn(async () => storedRow),
    findPriorEvaluationContext: vi.fn(async () => null),
    listPriorReferralHoldCandidates: vi.fn(async () => ({
      candidates: opts.priorHolds ?? [],
      truncated: false,
    })),
    hasLaterVisitTakenPlace: vi.fn(computeLaterVisit),
    upsertSectionAtomic: vi.fn(async (params, beforeCommit) => {
      if (
        params.orgId !== ORG_ID ||
        params.patientSlug !== PATIENT_SLUG ||
        params.visitSlug !== VISIT_SLUG
      ) {
        return { kind: 'not_found' as const }
      }
      const key: CareVisitWorkspaceSectionKey = params.sectionKey
      const currentCell = storedRow?.sections[key] ?? { raw: null, version: 0 }
      if (params.expectedVersion !== currentCell.version) {
        return {
          kind: 'version_conflict' as const,
          sectionKey: key,
          currentVersion: currentCell.version,
        }
      }
      let meta: {
        referralTransition?:
          | 'removed_entered_in_error'
          | 'cleared_medical_clearance'
          | 'cleared_prior_hold'
        clearedPriorHoldVisitSlug?: string
      } = {}
      if (params.validateTransition != null) {
        const decision = await params.validateTransition({
          previousRaw: currentCell.raw,
          getHasLaterVisitTakenPlace: () =>
            computeLaterVisit(params.orgId, liveVisit, params.now ?? now),
          getActivePriorHoldVisitSlug: async () =>
            deriveActivePriorReferralHold(
              opts.priorHolds ?? [],
              CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
              CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
            ).activePriorReferralHold?.visitSlug ?? null,
        })
        if (decision.kind === 'rejected') {
          return {
            kind: 'transition_rejected' as const,
            code: decision.code,
            message: decision.message,
          }
        }
        meta = {
          ...(decision.referralTransition != null
            ? { referralTransition: decision.referralTransition }
            : {}),
          ...(decision.clearedPriorHoldVisitSlug != null
            ? { clearedPriorHoldVisitSlug: decision.clearedPriorHoldVisitSlug }
            : {}),
        }
      }
      const nextVer = currentCell.version + 1
      await beforeCommit({
        workspaceId: 777,
        workspaceSlug: WORKSPACE_SLUG,
        version: nextVer,
        ...meta,
      })
      if (storedRow == null) storedRow = emptyWorkspaceRow()
      storedRow.sections[key] = { raw: params.payload, version: nextVer }
      return {
        kind: 'ok' as const,
        workspaceId: 777,
        workspaceSlug: WORKSPACE_SLUG,
        version: nextVer,
        ...meta,
      }
    }),
  }

  const app = express()
  app.use(express.json())
  app.use((req, _res, next) => {
    if (opts.principal !== null) req.principal = opts.principal ?? makePrincipal()
    req.audit = { log: auditLog } as never
    next()
  })
  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: { getRepository: () => ({}) } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      unaidedResultsService: createUnaidedResultsService(unaidedStore),
      careVisitWorkspaceService: createCareVisitWorkspaceService(workspaceStore, {
        warn,
        info,
        now: () => now,
      }),
      isCareVisitWorkspaceEnabled: async () => opts.enabled ?? true,
    }),
  )

  return {
    app,
    unaidedStore,
    workspaceStore,
    auditLog,
    warn,
    info,
    setLaterVisits: (next: LaterVisitCandidate[]) => {
      laterVisits = next
    },
  }
}

function listFilesRecursive(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) out.push(...listFilesRecursive(full))
    else if (entry.endsWith('.ts')) out.push(full)
  }
  return out
}

describe('QVR-224 unaided results & resultsOutcome workspace routes', () => {
  beforeEach(() => {
    grant(['cdr.clinical-review.read'])
  })

  describe('GET /unaided-results authz, gate, audit, and DTO hygiene (AC1a, AC7a-c, AC7e)', () => {
    it('returns 404 with zero DB reads or audit rows when rollout gate is off', async () => {
      const h = buildHarness({ enabled: false })
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
      )
      expect(res.status).toBe(404)
      expect(h.unaidedStore.resolveLiveVisit).not.toHaveBeenCalled()
      expect(h.auditLog).not.toHaveBeenCalled()
    })

    it('denies unauthenticated (401), bullseye.viewer-only (403), missing feature (403), and canAccessPhi=false (403)', async () => {
      const unauth = buildHarness({ principal: null })
      expect(
        (
          await request(unauth.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(401)

      grant(['bullseye.viewer'])
      const bullseyeOnly = buildHarness()
      expect(
        (
          await request(bullseyeOnly.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(403)

      grant([])
      const noFeature = buildHarness()
      expect(
        (
          await request(noFeature.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(403)

      grant(['cdr.clinical-review.read'])
      const noPhi = buildHarness({ principal: makePrincipal({ canAccessPhi: false }) })
      expect(
        (
          await request(noPhi.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(403)
      expect(noPhi.unaidedStore.resolveLiveVisit).not.toHaveBeenCalled()
      expect(noPhi.auditLog).not.toHaveBeenCalledWith(
        expect.objectContaining({ action: CDR_AUDIT_ACTIONS.patientMeasure.unaidedResultsRead }),
        expect.anything(),
      )
    })

    it('returns 404 for another org or unknown visit and 400 for malformed slugs', async () => {
      const otherOrg = buildHarness({ principal: makePrincipal({ effectiveOrgId: 999 }) })
      expect(
        (
          await request(otherOrg.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(404)
      expect(otherOrg.auditLog).not.toHaveBeenCalled()

      const badSlug = buildHarness()
      expect(
        (
          await request(badSlug.app).get(
            `/api/cdr/patients/BAD%20SLUG/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(400)
    })

    it('returns strict counseling DTO (never hasLaterVisitTakenPlace) and writes fail-closed slugs-only audit', async () => {
      const h = buildHarness()
      const res = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
      )
      expect(res.status).toBe(200)
      expect(res.body.audiogramAvailable).toBe(true)
      expect(res.body.score.kind).toBe('asi')
      expect(res.body.score.wallLabel).toBe('Your Speech Access Score')
      expect('hasLaterVisitTakenPlace' in res.body).toBe(false)
      expect('hasLaterVisitTakenPlace' in res.body.providerMeta).toBe(false)

      expect(h.auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: CDR_AUDIT_ACTIONS.patientMeasure.unaidedResultsRead,
          resourceType: 'cdr_patient',
          resourceId: PATIENT_ID,
          details: {
            patientSlug: PATIENT_SLUG,
            visitSlug: VISIT_SLUG,
            measureSlug: 'msr-qvr224-0001',
          },
        }),
        expect.anything(),
      )

      // Fail-closed 500 when audit fails.
      const failingAudit = buildHarness({ auditError: new AuditUnavailableError() })
      const failRes = await request(failingAudit.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
      )
      expect(failRes.status).toBe(500)

      // Malformed patientSlug or visitSlug returns 400 before hitting store or audit.
      const badParams = buildHarness()
      expect(
        (
          await request(badParams.app).get(
            `/api/cdr/patients/bad!/visits/${VISIT_SLUG}/unaided-results`,
          )
        ).status,
      ).toBe(400)
      expect(
        (
          await request(badParams.app).get(
            `/api/cdr/patients/${PATIENT_SLUG}/visits/bad!/unaided-results`,
          )
        ).status,
      ).toBe(400)
      expect(badParams.unaidedStore.resolveLiveVisit).not.toHaveBeenCalled()

      // Audiogram-absent visit omits measureSlug from audit details.
      const noAudg = buildHarness({ measures: [] })
      const noAudgRes = await request(noAudg.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/unaided-results`,
      )
      expect(noAudgRes.status).toBe(200)
      expect(noAudgRes.body.audiogramAvailable).toBe(false)
      expect(noAudg.auditLog.mock.calls[0]![0].details).toEqual({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
      })
    })
  })

  describe('Workspace resultsOutcome transitions, Bob d8047d9a #1, BH224P-4, FLO224P-7a (AC6a-c)', () => {
    it('exposes hasLaterVisitTakenPlace on GET /workspace and enforces same-day lock on PATCH (FLO224P-7a)', async () => {
      const h = buildHarness({
        laterVisits: [
          {
            visitId: '9002',
            visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'), // later same day, confirmed
            visitDate: '2026-11-30',
            status: 'confirmed',
          },
        ],
      })

      const wsConfirmed = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(wsConfirmed.status).toBe(200)
      expect(wsConfirmed.body.hasLaterVisitTakenPlace).toBe(false)

      // Save initial medicalReferral
      const saveReferral = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'medicalReferral',
            reasonCode: 'asymmetric_or_one_sided_hearing_loss',
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        })
      expect(saveReferral.status).toBe(200)

      // Removing medicalReferral without reason fails 400 REFERRAL_REMOVAL_REASON_REQUIRED with zero audit row.
      h.auditLog.mockClear()
      const missingReason = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        })
      expect(missingReason.status).toBe(400)
      expect(missingReason.body.code).toBe('REFERRAL_REMOVAL_REASON_REQUIRED')
      expect(h.auditLog).not.toHaveBeenCalled()
      expect(h.warn).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          event: 'care_workspace.referral_transition_rejected',
          code: 'REFERRAL_REMOVAL_REASON_REQUIRED',
          patientSlug: PATIENT_SLUG,
          visitSlug: VISIT_SLUG,
        }),
      )

      // When same-day later visit arrives, GET reports true and entered_in_error is rejected 400.
      h.setLaterVisits([
        {
          visitId: '9002',
          visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'),
          visitDate: '2026-11-30',
          status: 'arrived',
        },
      ])
      const wsArrived = await request(h.app).get(
        `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`,
      )
      expect(wsArrived.body.hasLaterVisitTakenPlace).toBe(true)

      h.auditLog.mockClear()
      const lockedErr = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: null,
            medicalClearanceReceived: false,
            referralRemovedReason: 'entered_in_error',
          },
        })
      expect(lockedErr.status).toBe(400)
      expect(lockedErr.body.code).toBe('REFERRAL_ERROR_CORRECTION_LOCKED')
      expect(h.auditLog).not.toHaveBeenCalled()

      // Same-day later visit back to confirmed -> entered_in_error succeeds + BH224P-4 audit has NO previousOutcome/nextOutcome.
      h.setLaterVisits([
        {
          visitId: '9002',
          visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'),
          visitDate: '2026-11-30',
          status: 'confirmed',
        },
      ])
      const removed = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Patient ready after recheck',
            medicalClearanceReceived: false,
            referralRemovedReason: 'entered_in_error',
          },
        })
      expect(removed.status).toBe(200)
      expect(h.auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          action: CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.sectionUpdated,
          details: {
            patientSlug: PATIENT_SLUG,
            visitSlug: VISIT_SLUG,
            sectionKey: 'resultsOutcome',
            version: 2,
            referralTransition: 'removed_entered_in_error',
          },
        }),
        expect.anything(),
      )
      const auditDetails = h.auditLog.mock.calls[0]?.[0]?.details as Record<string, unknown>
      expect('previousOutcome' in auditDetails).toBe(false)
      expect('nextOutcome' in auditDetails).toBe(false)
      expect(h.info).toHaveBeenCalledWith(
        expect.any(String),
        expect.objectContaining({
          event: 'care_workspace.referral_transition',
          referralTransition: 'removed_entered_in_error',
        }),
      )

      // Bob d8047d9a #1: note edit preserving marker succeeds, dropping marker is rejected.
      const keepMarker = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 2,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Edited summary note',
            medicalClearanceReceived: false,
            referralRemovedReason: 'entered_in_error',
          },
        })
      expect(keepMarker.status).toBe(200)
      expect(keepMarker.body.data.referralRemovedReason).toBe('entered_in_error')

      const dropMarker = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 3,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Trying to wipe marker',
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        })
      expect(dropMarker.status).toBe(400)
      expect(dropMarker.body.code).toBe('INVALID_SECTION_PAYLOAD')
    })

    it('clears earlier visit hold with BH224P-4 slugs-only details and keeps clearance_received across note edits (Bob d8047d9a #1)', async () => {
      const h = buildHarness({
        priorHolds: [
          {
            visitSlug: PRIOR_HOLD_VISIT_SLUG,
            visitDate: '2026-11-15',
            intakeReview: null,
            resultsOutcome: {
              schemaVersion: 1,
              outcome: 'medicalReferral',
              reasonCode: 'asymmetric_or_one_sided_hearing_loss',
              summaryNote: null,
              medicalClearanceReceived: false,
              referralRemovedReason: null,
            },
          },
        ],
        laterVisits: [
          {
            visitId: '9003',
            visitAnchorAt: new Date('2026-11-30T17:00:00.000Z'),
            visitDate: '2026-11-30',
            status: 'completed',
          },
        ],
      })

      await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 0,
          payload: {
            schemaVersion: 1,
            outcome: 'medicalReferral',
            reasonCode: 'other_medical_concern',
            summaryNote: 'Awaiting ENT letter',
            medicalClearanceReceived: false,
            referralRemovedReason: null,
          },
        })

      h.auditLog.mockClear()
      const cleared = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 1,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Clearance letter on file',
            medicalClearanceReceived: false,
            referralRemovedReason: 'clearance_received',
          },
        })
      expect(cleared.status).toBe(200)
      expect(h.auditLog).toHaveBeenCalledWith(
        expect.objectContaining({
          details: {
            patientSlug: PATIENT_SLUG,
            visitSlug: VISIT_SLUG,
            sectionKey: 'resultsOutcome',
            version: 2,
            referralTransition: 'cleared_medical_clearance',
            clearedPriorHoldVisitSlug: PRIOR_HOLD_VISIT_SLUG,
          },
        }),
        expect.anything(),
      )
      const details = h.auditLog.mock.calls[0]?.[0]?.details as Record<string, unknown>
      expect('previousOutcome' in details).toBe(false)
      expect('nextOutcome' in details).toBe(false)

      // Bob d8047d9a #1: note edit preserves clearance_received.
      const noteEdit = await request(h.app)
        .patch(`/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`)
        .send({
          sectionKey: 'resultsOutcome',
          expectedVersion: 2,
          payload: {
            schemaVersion: 1,
            outcome: 'proceedsToRecommendation',
            reasonCode: null,
            summaryNote: 'Clearance letter scanned to chart',
            medicalClearanceReceived: false,
            referralRemovedReason: 'clearance_received',
          },
        })
      expect(noteEdit.status).toBe(200)
      expect(noteEdit.body.data.referralRemovedReason).toBe('clearance_received')
    })
  })

  describe('static read-only boundary (AC7b, AC7c)', () => {
    it('keeps unaidedResults service/store/controller free of Suno, NOAH, workQueue, MCP, RETSPL, and cdr_source_capture', () => {
      const files = [
        ...listFilesRecursive(join(REPO_ROOT, 'apps/api/src/services/unaidedResults')),
        join(REPO_ROOT, 'apps/api/src/controllers/unaidedResultsController.ts'),
      ].filter((f) => !f.includes('__tests__'))

      for (const f of files) {
        const content = readFileSync(f, 'utf8')
        expect(
          content,
          `${relative(REPO_ROOT, f)} must not import Suno/NOAH/queue/MCP`,
        ).not.toMatch(/^import\b.*(?:suno|noahEs|workQueue|scheduledWork|mcp)/im)
        expect(content, `${relative(REPO_ROOT, f)} must not query cdr_source_capture`).not.toMatch(
          /cdr_source_capture|CdrSourceCapture/i,
        )
        expect(content, `${relative(REPO_ROOT, f)} must not contain RETSPL table/math`).not.toMatch(
          /\bretspl\b/i,
        )
      }
    })
  })
})
