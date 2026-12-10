import express from 'express'
import request from 'supertest'
import type { DataSource } from 'typeorm'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
  CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
  deriveActivePriorReferralHold,
  intakeReviewWireSectionSchema,
  type CareVisitWorkspaceSectionKey,
  type PriorReferralHoldCandidate,
} from '@quiver/types'
import {
  CARE_VISIT_WORKSPACE_AUDIT_ACTIONS,
  CARE_VISIT_WORKSPACE_AUDIT_RESOURCE,
} from '../../audit/careVisitWorkspaceAuditActions'
import { createCdrRouter } from '../../routes/cdr'
import { createCareVisitWorkspaceService } from '../../services/careVisitWorkspace/careVisitWorkspaceService'
import type {
  CareVisitWorkspaceRow,
  CareVisitWorkspaceStore,
  WorkspaceLiveVisitRow,
} from '../../services/careVisitWorkspace/careVisitWorkspaceStore'
import type { ReferralClearancePolicyMode } from '../../services/careVisitWorkspace/referralClearancePolicy'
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
const PATIENT_SLUG = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const VISIT_SLUG = 'bbbbbbbbbbbbbbbbbbbbbbbb'
const WORKSPACE_SLUG = 'cccccccccccccccccccccccc'
const PRIOR_VISIT_SLUG = 'dddddddddddddddddddddddd'
const OWNED_SNAPSHOT_SLUG = 'eeeeeeeeeeeeeeeeeeeeeeee'
const OTHER_PATIENT_SNAPSHOT_SLUG = 'ffffffffffffffffffffffff'

function grant(keys: string[]) {
  mockResolve.mockResolvedValue({
    features: keys,
    decisions: Object.fromEntries(keys.map((k) => [k, { granted: true, visible: true }])),
  })
}

function emptyRow(): CareVisitWorkspaceRow {
  return {
    id: 777,
    slug: WORKSPACE_SLUG,
    orgId: ORG_ID,
    cdrVisitId: '9001',
    sections: {
      intakeReview: { raw: null, version: 0 },
      earCheck: { raw: null, version: 0 },
      resultsOutcome: { raw: null, version: 0 },
      styleSelection: { raw: null, version: 0 },
      coveragePresentation: { raw: null, version: 0 },
      baselineGoals: { raw: null, version: 0 },
      fitVerification: { raw: null, version: 0 },
      firstListen: { raw: null, version: 0 },
    },
  }
}

interface HarnessOptions {
  principal?: ReturnType<typeof testPrincipal>
  liveVisit?: WorkspaceLiveVisitRow | null
  initialRow?: CareVisitWorkspaceRow | null
  priorHolds?: PriorReferralHoldCandidate[]
  hasLaterVisit?: boolean
  clearancePolicyMode?: ReferralClearancePolicyMode
  nowIso?: string
}

function buildHarness(opts: HarnessOptions = {}) {
  let row: CareVisitWorkspaceRow | null = opts.initialRow ?? null
  let clock = new Date(opts.nowIso ?? '2026-12-10T09:00:00.000Z')
  const liveVisit: WorkspaceLiveVisitRow | null =
    opts.liveVisit !== undefined
      ? opts.liveVisit
      : {
          patientId: 500,
          visitId: '9001',
          visitSlug: VISIT_SLUG,
          visitAnchorAt: new Date('2026-12-10T15:00:00.000Z'),
          visitDate: '2026-12-10',
          appointmentTypeKey: 'testing',
          appointmentTypeName: 'Hearing Evaluation',
        }

  const userNames = new Map<number, string>([
    [10, 'Dr. Pat Example'],
    [20, 'Sam Sample'],
    [42, 'Practice Clinician'],
  ])
  const auditLogs: Array<Record<string, unknown>> = []
  const infoLogs: Array<{ msg: string; details: Record<string, unknown> }> = []
  const warnLogs: Array<{ msg: string; details: Record<string, unknown> }> = []

  const store: CareVisitWorkspaceStore = {
    resolveLiveVisit: vi.fn(async () => liveVisit),
    findWorkspace: vi.fn(async () => row),
    findPriorEvaluationContext: vi.fn(async () => null),
    listPriorReferralHoldCandidates: vi.fn(async () => ({
      candidates: opts.priorHolds ?? [],
      truncated: false,
    })),
    hasLaterVisitTakenPlace: vi.fn(async () => opts.hasLaterVisit ?? false),
    resolveActorDisplayNames: vi.fn(async (ids) => {
      const out = new Map<number, string>()
      for (const id of ids) {
        const name = userNames.get(id)
        if (name != null) out.set(id, name)
      }
      return out
    }),
    upsertSectionAtomic: vi.fn(async (params, beforeCommit) => {
      if (liveVisit == null) return { kind: 'not_found' as const }
      const key = params.sectionKey as CareVisitWorkspaceSectionKey
      const currentCell = row?.sections[key] ?? { raw: null, version: 0 }
      if (params.expectedVersion !== currentCell.version) {
        return {
          kind: 'version_conflict' as const,
          sectionKey: key,
          currentVersion: currentCell.version,
        }
      }
      let payloadToStore = params.payload
      let referralTransition: string | readonly string[] | undefined
      let clearedPriorHoldVisitSlug: string | undefined

      if (params.validateTransition != null) {
        const decision = await params.validateTransition({
          previousRaw: currentCell.raw,
          otherSectionsRaw: {
            intakeReview: row?.sections.intakeReview.raw ?? null,
            resultsOutcome: row?.sections.resultsOutcome.raw ?? null,
          },
          getHasLaterVisitTakenPlace: async () => opts.hasLaterVisit ?? false,
          getActivePriorHoldVisitSlug: async () =>
            deriveActivePriorReferralHold(
              opts.priorHolds ?? [],
              CARE_VISIT_WORKSPACE_SECTION_SCHEMAS,
              CARE_VISIT_WORKSPACE_STATUS_EXTRACTORS,
            ).activePriorReferralHold?.visitSlug ?? null,
          verifyPatientIntakeSnapshot: async (slug: string, version: number) =>
            slug === OWNED_SNAPSHOT_SLUG && version === 1,
          resolveActorDisplayNames: async (ids: readonly number[]) => {
            const out = new Map<number, string>()
            for (const id of ids) {
              const name = userNames.get(id)
              if (name != null) out.set(id, name)
            }
            return out
          },
        })
        if (decision.kind === 'rejected') {
          return {
            kind: 'transition_rejected' as const,
            status: decision.status,
            code: decision.code,
            message: decision.message,
          }
        }
        if (decision.payloadToStore !== undefined) payloadToStore = decision.payloadToStore
        referralTransition = decision.referralTransition
        clearedPriorHoldVisitSlug = decision.clearedPriorHoldVisitSlug
      }

      const nextVer = currentCell.version + 1
      await beforeCommit({
        workspaceId: 777,
        workspaceSlug: WORKSPACE_SLUG,
        version: nextVer,
        ...(referralTransition != null ? { referralTransition: referralTransition as never } : {}),
        ...(clearedPriorHoldVisitSlug != null ? { clearedPriorHoldVisitSlug } : {}),
      })
      if (row == null) row = emptyRow()
      row.sections[key] = { raw: payloadToStore, version: nextVer }
      return {
        kind: 'ok' as const,
        workspaceId: 777,
        workspaceSlug: WORKSPACE_SLUG,
        version: nextVer,
        storedPayload: payloadToStore,
        ...(referralTransition != null ? { referralTransition: referralTransition as never } : {}),
        ...(clearedPriorHoldVisitSlug != null ? { clearedPriorHoldVisitSlug } : {}),
      }
    }),
  }

  const service = createCareVisitWorkspaceService(store, {
    ...(opts.clearancePolicyMode != null ? { clearancePolicyMode: opts.clearancePolicyMode } : {}),
    info: (msg, details) => infoLogs.push({ msg, details }),
    warn: (msg, details) => warnLogs.push({ msg, details }),
    now: () => clock,
  })

  const app = express()
  app.use(express.json())
  const principal =
    opts.principal ??
    testPrincipal({
      userId: 10,
      homeUserId: 10,
      homeRoleKeys: ['practice_provider'],
      orgId: ORG_ID,
      effectiveOrgId: ORG_ID,
      canAccessPhi: true,
    })

  app.use((req, _res, next) => {
    req.principal = principal
    req.audit = {
      log: vi.fn(async (entry) => {
        auditLogs.push(entry as unknown as Record<string, unknown>)
      }),
    } as never
    next()
  })

  app.use(
    '/api/cdr',
    createCdrRouter({
      dataSource: { getRepository: () => ({}) } as unknown as DataSource,
      encryptedFields: {} as never,
      platformSettings: {} as never,
      careVisitWorkspaceService: service,
      isCareVisitWorkspaceEnabled: async () => true,
    }),
  )

  return {
    app,
    auditLogs,
    infoLogs,
    warnLogs,
    advanceClock: (iso: string) => {
      clock = new Date(iso)
    },
    getRow: () => row,
  }
}

const URL = `/api/cdr/patients/${PATIENT_SLUG}/visits/${VISIT_SLUG}/workspace`

describe('QVR-222 intakeReview HTTP routes (T1–T10, X1–X4, AC 15, AC 16, AC 17, AC 22, AC 23)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    grant(['cdr.clinical-review.read'])
  })

  it('AC 17: enforces strict workspace guards (403 no feature, bullseye.viewer-only, canAccessPhi=false; 404 missing/cross-org)', async () => {
    // bullseye.viewer only -> 403
    grant(['bullseye.viewer'])
    const hBullseye = buildHarness()
    expect((await request(hBullseye.app).get(URL)).status).toBe(403)
    expect(
      (
        await request(hBullseye.app)
          .patch(URL)
          .send({
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: { schemaVersion: 1, hold: { kind: 'none' } },
          })
      ).status,
    ).toBe(403)

    // No feature -> 403
    grant([])
    const hNoFeat = buildHarness()
    expect((await request(hNoFeat.app).get(URL)).status).toBe(403)

    // canAccessPhi=false -> 403
    grant(['cdr.clinical-review.read'])
    const hNoPhi = buildHarness({
      principal: testPrincipal({
        userId: 10,
        homeUserId: 10,
        orgId: ORG_ID,
        effectiveOrgId: ORG_ID,
        canAccessPhi: false,
      }),
    })
    expect((await request(hNoPhi.app).get(URL)).status).toBe(403)

    // Cross-org / deactivated / reassigned visit -> 404
    const hMissing = buildHarness({ liveVisit: null })
    expect((await request(hMissing.app).get(URL)).status).toBe(404)
    expect(
      (
        await request(hMissing.app)
          .patch(URL)
          .send({
            sectionKey: 'intakeReview',
            expectedVersion: 0,
            payload: { schemaVersion: 1, hold: { kind: 'none' } },
          })
      ).status,
    ).toBe(404)
  })

  it('T1, T2, T7, T3, T8, T9 + AC 15 & AC 22: full lifecycle, zero numeric user IDs on wire, strict audit redaction', async () => {
    const secretNote = 'Sensitive free-text hold note that must NEVER enter audit or info logs'
    const h = buildHarness()

    // T1: Record hold (with forged actor/date ignored)
    const t1 = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: {
            kind: 'held',
            reasonCode: 'other_medical_concern',
            note: secretNote,
            recordedAt: '1999-01-01T00:00:00.000Z',
            recordedByDisplayName: 'Forged Name',
            recordedByUserId: 99999,
          },
          review: null,
        },
      })
    expect(t1.status).toBe(200)
    expect(t1.body.version).toBe(1)
    const parsedWire = intakeReviewWireSectionSchema.parse(t1.body.data)
    expect(parsedWire.hold.kind).toBe('held')
    if (parsedWire.hold.kind === 'held') {
      expect(parsedWire.hold.recordedByDisplayName).toBe('Dr. Pat Example')
      expect(parsedWire.hold.recordedAt).toBe('2026-12-10T09:00:00.000Z')
    }
    expect(JSON.stringify(t1.body)).not.toContain('UserId')

    // AC 22: audit details & info log never contain note or reasonCode
    const lastAudit = h.auditLogs.at(-1)!
    expect(lastAudit.action).toBe(CARE_VISIT_WORKSPACE_AUDIT_ACTIONS.sectionUpdated)
    expect(lastAudit.resourceType).toBe(CARE_VISIT_WORKSPACE_AUDIT_RESOURCE)
    expect(lastAudit.details).toEqual({
      patientSlug: PATIENT_SLUG,
      visitSlug: VISIT_SLUG,
      sectionKey: 'intakeReview',
      version: 1,
      referralTransition: 'hold_recorded',
    })
    expect(JSON.stringify(h.auditLogs)).not.toContain(secretNote)
    expect(JSON.stringify(h.auditLogs)).not.toContain('other_medical_concern')
    expect(JSON.stringify(h.infoLogs)).not.toContain(secretNote)
    expect(JSON.stringify(h.infoLogs)).not.toContain('other_medical_concern')

    // P-5 round-trip GET parses stored row cleanly (never unreadable) and returns wire DTO
    const getAfterT1 = await request(h.app).get(URL)
    expect(getAfterT1.status).toBe(200)
    expect(getAfterT1.body.sections.intakeReview.unreadable).toBeUndefined()
    expect(getAfterT1.body.stepStatuses.intake).toEqual({ status: 'done' })
    expect(getAfterT1.body.stepStatuses.results).toEqual({
      status: 'not_needed',
      reason: 'medical_referral_hold',
    })
    expect(
      intakeReviewWireSectionSchema.safeParse(getAfterT1.body.sections.intakeReview.data).success,
    ).toBe(true)

    // T7: remove with no reason -> 400 REFERRAL_REMOVAL_REASON_REQUIRED
    const t7 = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1, hold: { kind: 'none' }, review: null },
      })
    expect(t7.status).toBe(400)
    expect(t7.body.code).toBe('REFERRAL_REMOVAL_REASON_REQUIRED')

    // T2: edit note keeps recordedAt
    h.advanceClock('2026-12-10T09:15:00.000Z')
    const t2 = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: 'Updated' },
          review: null,
        },
      })
    expect(t2.status).toBe(200)
    expect(t2.body.data.hold.recordedAt).toBe('2026-12-10T09:00:00.000Z')
    expect(t2.body.data.hold.updatedAt).toBe('2026-12-10T09:15:00.000Z')
    expect(h.auditLogs.at(-1)?.details).toMatchObject({ referralTransition: 'hold_edited' })

    // AC 15 append-only rejection when client drops history
    const dropped = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 2,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: 'Updated 2' },
          review: null,
          history: [],
        },
      })
    expect(dropped.status).toBe(400)
    expect(dropped.body.code).toBe('HISTORY_APPEND_ONLY_VIOLATION')

    // T3: removed entered in error
    h.advanceClock('2026-12-10T09:30:00.000Z')
    const t3 = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 2,
        payload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      })
    expect(t3.status).toBe(200)
    expect(h.auditLogs.at(-1)?.details).toMatchObject({
      referralTransition: 'removed_entered_in_error',
    })

    // T8 + T9: record new hold + mark reviewed with owned snapshot in one save
    h.advanceClock('2026-12-10T09:45:00.000Z')
    const badSnap = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 3,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'removed_in_error' },
          markReviewed: true,
          review: { snapshotSlug: OTHER_PATIENT_SNAPSHOT_SLUG, snapshotVersion: 1 },
        },
      })
    expect(badSnap.status).toBe(400)
    expect(badSnap.body.code).toBe('INVALID_INTAKE_SNAPSHOT')

    const t8t9 = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 3,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'sudden_or_rapidly_worsening_hearing', note: '' },
          markReviewed: true,
          review: { snapshotSlug: OWNED_SNAPSHOT_SLUG, snapshotVersion: 1 },
        },
      })
    expect(t8t9.status).toBe(200)
    expect(h.auditLogs.at(-1)?.details).toMatchObject({
      referralTransition: ['hold_recorded', 'intake_reviewed'],
    })
  })

  it('T4, T5, T6, X1, X3, X4 + T3 locked: cross-step and carried-hold transitions over HTTP', async () => {
    const priorHeld: PriorReferralHoldCandidate = {
      visitSlug: PRIOR_VISIT_SLUG,
      visitDate: '2026-12-01',
      intakeReview: {
        schemaVersion: 1,
        hold: {
          kind: 'held',
          reasonCode: 'dizziness_or_one_sided_tinnitus',
          note: '',
          recordedAt: '2026-12-01T09:00:00.000Z',
          recordedByUserId: 10,
          recordedActingAsUserId: null,
          updatedAt: '2026-12-01T09:00:00.000Z',
          updatedByUserId: 10,
          updatedActingAsUserId: null,
        },
        review: null,
        history: [],
      },
      resultsOutcome: null,
    }

    // T6: no hold active -> 400 NO_ACTIVE_HOLD_TO_CLEAR
    const hEmpty = buildHarness()
    const t6 = await request(hEmpty.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      })
    expect(t6.status).toBe(400)
    expect(t6.body.code).toBe('NO_ACTIVE_HOLD_TO_CLEAR')

    // T5: carried hold active -> cleared_prior_hold with real prior visit slug
    const hPrior = buildHarness({ priorHolds: [priorHeld] })
    const t5 = await request(hPrior.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'cleared', clearedPriorHoldVisitSlug: 'forged-slug' },
          review: null,
        },
      })
    expect(t5.status).toBe(200)
    expect(t5.body.data.hold.clearedPriorHoldVisitSlug).toBe(PRIOR_VISIT_SLUG)
    expect(hPrior.auditLogs.at(-1)?.details).toMatchObject({
      referralTransition: 'cleared_prior_hold',
      clearedPriorHoldVisitSlug: PRIOR_VISIT_SLUG,
    })

    // X3: carried hold + new intake hold -> T4 clears both with both audit tokens
    const hX3 = buildHarness({ priorHolds: [priorHeld] })
    await request(hX3.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'ear_pain_drainage_or_infection', note: '' },
          review: null,
        },
      })
    const t4X3 = await request(hX3.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      })
    expect(t4X3.status).toBe(200)
    expect(hX3.auditLogs.at(-1)?.details).toMatchObject({
      referralTransition: ['cleared_medical_clearance', 'cleared_prior_hold'],
      clearedPriorHoldVisitSlug: PRIOR_VISIT_SLUG,
    })

    // X4: carried hold already cleared on resultsOutcome -> intake T5 rejected 400
    const rowX4 = emptyRow()
    rowX4.sections.resultsOutcome = {
      version: 1,
      raw: {
        schemaVersion: 1,
        outcome: 'proceedsToRecommendation',
        reasonCode: null,
        summaryNote: null,
        medicalClearanceReceived: true,
        referralRemovedReason: null,
      },
    }
    const hX4 = buildHarness({ priorHolds: [priorHeld], initialRow: rowX4 })
    const x4Res = await request(hX4.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      })
    expect(x4Res.status).toBe(400)
    expect(x4Res.body.code).toBe('NO_ACTIVE_HOLD_TO_CLEAR')

    // T3 locked when later visit took place -> 400 REFERRAL_ERROR_CORRECTION_LOCKED
    const hLocked = buildHarness({ hasLaterVisit: true })
    await request(hLocked.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
        },
      })
    const lockedRes = await request(hLocked.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1, hold: { kind: 'removed_in_error' }, review: null },
      })
    expect(lockedRes.status).toBe(400)
    expect(lockedRes.body.code).toBe('REFERRAL_ERROR_CORRECTION_LOCKED')
  })

  it('T10 & BH222P-2: corrupt stored intakeReview fails closed on intakeReview PATCH while allowing resultsOutcome PATCH', async () => {
    const corruptRow = emptyRow()
    corruptRow.sections.intakeReview = { raw: { schemaVersion: 1, corrupt: true }, version: 3 }
    const h = buildHarness({ initialRow: corruptRow })

    const getRes = await request(h.app).get(URL)
    expect(getRes.status).toBe(200)
    expect(getRes.body.sections.intakeReview).toEqual({
      data: null,
      version: 3,
      unreadable: true,
    })

    const patchIntake = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 3,
        payload: { schemaVersion: 1, hold: { kind: 'none' }, markReviewed: true, review: null },
      })
    expect(patchIntake.status).toBe(400)
    expect(patchIntake.body.code).toBe('SECTION_UNREADABLE')

    // Other sections still save normally!
    const patchResults = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'resultsOutcome',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          outcome: 'proceedsToRecommendation',
          reasonCode: null,
          summaryNote: null,
          medicalClearanceReceived: false,
          referralRemovedReason: null,
        },
      })
    expect(patchResults.status).toBe(200)
  })

  it('AC 16 & BH222P-1: returns capabilities on GET, stamps both names when impersonating hold, refuses impersonated clearance (403)', async () => {
    const hImp = buildHarness({
      principal: testPrincipal({
        userId: 42,
        homeUserId: 10,
        homeRoleKeys: ['practice_provider'],
        actingAsUserId: 42,
        orgId: ORG_ID,
        effectiveOrgId: ORG_ID,
        canAccessPhi: true,
      }),
    })
    const getRes = await request(hImp.app).get(URL)
    expect(getRes.status).toBe(200)
    expect(getRes.body.capabilities).toEqual({
      canRecordReferralHold: true,
      canEditReferralHold: true,
      canMarkIntakeReviewed: true,
      canClearReferralHold: false,
      canRemoveReferralInError: false,
    })

    const holdRes = await request(hImp.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
        },
      })
    expect(holdRes.status).toBe(200)
    expect(holdRes.body.data.hold.recordedByDisplayName).toBe('Dr. Pat Example')
    expect(holdRes.body.data.hold.recordedActingAsDisplayName).toBe('Practice Clinician')
    expect(holdRes.body.data.history[0].actingAsDisplayName).toBe('Practice Clinician')

    const clearRes = await request(hImp.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      })
    expect(clearRes.status).toBe(403)
    expect(clearRes.body.code).toBe('REFERRAL_CLEARANCE_FORBIDDEN')

    // Under practice_provider_only, PCC gets capabilities.canClearReferralHold=false and 403 on clear
    const hPcc = buildHarness({
      clearancePolicyMode: 'practice_provider_only',
      principal: testPrincipal({
        userId: 20,
        homeUserId: 20,
        homeRoleKeys: ['practice_pcc'],
        orgId: ORG_ID,
        effectiveOrgId: ORG_ID,
        canAccessPhi: true,
      }),
    })
    const getPcc = await request(hPcc.app).get(URL)
    expect(getPcc.body.capabilities.canClearReferralHold).toBe(false)
    await request(hPcc.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'held', reasonCode: 'wax_needs_medical_removal', note: '' },
          review: null,
        },
      })
    const clearPcc = await request(hPcc.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { schemaVersion: 1, hold: { kind: 'cleared' }, review: null },
      })
    expect(clearPcc.status).toBe(403)
    expect(clearPcc.body.code).toBe('REFERRAL_CLEARANCE_FORBIDDEN')
  })

  it('AC 11: rejects any demographic difference field on PATCH with 400 INVALID_SECTION_PAYLOAD', async () => {
    const h = buildHarness()
    const res = await request(h.app)
      .patch(URL)
      .send({
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: {
          schemaVersion: 1,
          hold: { kind: 'none' },
          review: null,
          discrepancies: [{ conceptKey: 'email', action: 'keep' }],
        },
      })
    expect(res.status).toBe(400)
    expect(res.body.code).toBe('INVALID_SECTION_PAYLOAD')
  })
})
