import { afterAll, expect, it } from 'vitest'
import {
  generateSlug,
  ORG_TYPE_BY_KEY,
  type CareVisitWorkspaceSectionSchemaMap,
  type CareVisitWorkspaceStatusExtractorMap,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CareVisitWorkspace } from '../../../apps/api/src/entities/CareVisitWorkspace'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { PlatformSetting } from '../../../apps/api/src/entities/PlatformSetting'
import { isCareVisitWorkspaceEnabled } from '../../../apps/api/src/services/careVisitWorkspace/careVisitWorkspaceGate'
import { createCareVisitWorkspaceService } from '../../../apps/api/src/services/careVisitWorkspace/careVisitWorkspaceService'
import { createTypeormCareVisitWorkspaceStore } from '../../../apps/api/src/services/careVisitWorkspace/typeormCareVisitWorkspaceStore'
import { PlatformSettingsService } from '../../../apps/api/src/services/platformSettings/PlatformSettingsService'
import { seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

interface IntakePayload {
  done: boolean
  hold?: boolean
  cleared?: boolean
}
interface ResultsPayload {
  done: boolean
  hold?: boolean
  cleared?: boolean
  note?: string
}

function makeSimpleSchema<T>(
  check: (v: Record<string, unknown>) => v is T & Record<string, unknown>,
) {
  return {
    safeParse(input: unknown) {
      if (
        input != null &&
        typeof input === 'object' &&
        !Array.isArray(input) &&
        check(input as Record<string, unknown>)
      ) {
        return { success: true as const, data: input as T }
      }
      return { success: false as const, error: new Error('invalid payload') }
    },
  }
}

const isDoneObj = (v: Record<string, unknown>): v is { done: boolean } & Record<string, unknown> =>
  typeof v.done === 'boolean'

const isIntakePayload = (
  v: Record<string, unknown>,
): v is IntakePayload & Record<string, unknown> =>
  typeof v.done === 'boolean' &&
  (v.hold === undefined || typeof v.hold === 'boolean') &&
  (v.cleared === undefined || typeof v.cleared === 'boolean')

const isResultsPayload = (
  v: Record<string, unknown>,
): v is ResultsPayload & Record<string, unknown> =>
  isIntakePayload(v) && (v.note === undefined || typeof v.note === 'string')

const testSchemas = {
  intakeReview: makeSimpleSchema(isIntakePayload),
  earCheck: makeSimpleSchema(isDoneObj),
  resultsOutcome: makeSimpleSchema(isResultsPayload),
  styleSelection: makeSimpleSchema(isDoneObj),
  coveragePresentation: makeSimpleSchema(isDoneObj),
} as unknown as CareVisitWorkspaceSectionSchemaMap

const testExtractors: CareVisitWorkspaceStatusExtractorMap = {
  intakeReview: (p) => {
    const v = p as IntakePayload
    return {
      complete: v.done,
      referralHoldActive: v.hold === true,
      referralHoldCleared: v.cleared === true,
    }
  },
  earCheck: (p) => ({ complete: (p as { done: boolean }).done }),
  resultsOutcome: (p) => {
    const v = p as ResultsPayload
    return {
      complete: v.done,
      referralHoldActive: v.hold === true,
      referralHoldCleared: v.cleared === true,
    }
  },
  styleSelection: (p) => ({ complete: (p as { done: boolean }).done }),
  coveragePresentation: (p) => ({ complete: (p as { done: boolean }).done }),
}

async function seedCdrContext(orgId: number) {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'care-workspace-int'
  run.startedAt = new Date('2026-11-01T12:00:00.000Z')
  run.status = 'succeeded'
  const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)

  const makeCapture = async (kind: 'patient' | 'visit' | 'appointment_type') => {
    const cap = new CdrSourceCapture()
    cap.orgId = orgId
    cap.firstRunId = savedRun.id
    cap.lastRunId = savedRun.id
    cap.ehrRecordKind = kind
    cap.ehrRecordId = generateSlug()
    cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
    cap.hashVersion = 1
    cap.rawPayload = {}
    cap.firstSeenAt = run.startedAt
    cap.lastSeenAt = run.startedAt
    return AppDataSource.getRepository(CdrSourceCapture).save(cap)
  }

  const makePatient = async (givenName: string, deactivatedAt: Date | null = null) => {
    const cap = await makeCapture('patient')
    const p = new CdrPatient()
    p.orgId = orgId
    p.sourceCaptureId = cap.id
    p.givenName = givenName
    p.familyName = 'Workspace'
    p.deactivatedAt = deactivatedAt
    return AppDataSource.getRepository(CdrPatient).save(p)
  }

  const makeType = async (name: string, quiverKey: string | null) => {
    const cap = await makeCapture('appointment_type')
    const t = new CdrAppointmentType()
    t.orgId = orgId
    t.sourceCaptureId = cap.id
    t.name = name
    t.quiverAppointmentTypeKey = quiverKey
    t.deactivatedAt = null
    return AppDataSource.getRepository(CdrAppointmentType).save(t)
  }

  const makeVisit = async (opts: {
    patientId: number
    appointmentTypeId: number | null
    scheduledAt: Date
    deactivatedAt?: Date | null
  }) => {
    const cap = await makeCapture('visit')
    const v = new CdrVisit()
    v.orgId = orgId
    v.patientId = opts.patientId
    v.appointmentTypeId = opts.appointmentTypeId
    v.sourceCaptureId = cap.id
    v.scheduledAt = opts.scheduledAt
    v.deactivatedAt = opts.deactivatedAt ?? null
    return AppDataSource.getRepository(CdrVisit).save(v)
  }

  return { makePatient, makeType, makeVisit }
}

describeDb('care visit workspace against MySQL (QVR-268)', () => {
  const orgIds: number[] = []

  afterAll(async () => {
    if (!AppDataSource.isInitialized || orgIds.length === 0) return
    for (const table of [
      'care_visit_workspace',
      'cdr_visit',
      'cdr_appointment_type',
      'cdr_patient',
      'cdr_source_capture',
      'cdr_ingestion_run',
    ]) {
      await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
    }
    await AppDataSource.query(
      `DELETE m FROM user_org_membership m INNER JOIN user u ON u.id = m.user_id WHERE u.org_id IN (?)`,
      [orgIds],
    )
    await AppDataSource.query(
      `DELETE p FROM user_feature_assignment_practice p
         INNER JOIN user_feature_assignment a ON a.id = p.assignment_id
         INNER JOIN user u ON u.id = a.user_id
         WHERE u.org_id IN (?)`,
      [orgIds],
    )
    await AppDataSource.query(
      `DELETE a FROM user_feature_assignment a INNER JOIN user u ON u.id = a.user_id WHERE u.org_id IN (?)`,
      [orgIds],
    )
    await AppDataSource.query(`DELETE FROM user WHERE org_id IN (?)`, [orgIds])
    await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
  })

  it('enforces independent section versions, 409 conflicts, deterministic first-write race, and audit rollback (AC3a-d, AC6d)', async () => {
    const org = await seedOrg(AppDataSource, { name: 'Workspace Concurrency', type: PRACTICE })
    orgIds.push(org.id)
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `ws-${generateSlug()}@example.test`,
    })
    const { makePatient, makeType, makeVisit } = await seedCdrContext(org.id)
    const patient = await makePatient('Concurrency')
    const evalType = await makeType('Hearing Evaluation', 'testing')
    const visit = await makeVisit({
      patientId: patient.id,
      appointmentTypeId: evalType.id,
      scheduledAt: new Date('2026-11-20T15:00:00.000Z'),
    })

    // Transactional audit rollback: throw inside beforeCommit must leave zero row in DB.
    const svc = createCareVisitWorkspaceService(
      createTypeormCareVisitWorkspaceStore(AppDataSource),
      {
        sectionSchemas: testSchemas,
        statusExtractors: testExtractors,
      },
    )
    await expect(
      svc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { done: true },
        },
        async () => {
          throw new Error('simulated audit write failure')
        },
      ),
    ).rejects.toThrow('simulated audit write failure')

    const rowsAfterRollback = await AppDataSource.getRepository(CareVisitWorkspace).find({
      where: { orgId: org.id, cdrVisitId: String(visit.id) },
    })
    expect(rowsAfterRollback).toHaveLength(0)

    // Deterministic first-write race via onAfterEmptyLookup barrier (Bob R1 #5).
    let arrived = 0
    let releaseBarrier!: () => void
    const barrier = new Promise<void>((resolve) => {
      releaseBarrier = resolve
    })
    const raceSvc = createCareVisitWorkspaceService(
      createTypeormCareVisitWorkspaceStore(AppDataSource, {
        onAfterEmptyLookup: async () => {
          arrived += 1
          if (arrived === 2) releaseBarrier()
          await barrier
        },
      }),
      { sectionSchemas: testSchemas, statusExtractors: testExtractors },
    )

    const [raceA, raceB] = await Promise.all([
      raceSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { done: true },
        },
        async () => {},
      ),
      raceSvc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient.slug,
          visitSlug: visit.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { done: false },
        },
        async () => {},
      ),
    ])

    const outcomes = [raceA, raceB]
    const winner = outcomes.find((o) => o.kind === 'ok')
    const loser = outcomes.find((o) => o.kind === 'version_conflict')
    expect(winner).toMatchObject({ kind: 'ok', result: { sectionKey: 'intakeReview', version: 1 } })
    expect(loser).toEqual({
      kind: 'version_conflict',
      sectionKey: 'intakeReview',
      currentVersion: 1,
    })

    // Independent section version: earCheck still at 0 while intakeReview is at 1.
    const earWrite = await svc.patchSection(
      {
        orgId: org.id,
        actorUserId: user.id,
        actingAsUserId: null,
        patientSlug: patient.slug,
        visitSlug: visit.slug,
        sectionKey: 'earCheck',
        expectedVersion: 0,
        payload: { done: true },
      },
      async () => {},
    )
    expect(earWrite).toMatchObject({ kind: 'ok', result: { sectionKey: 'earCheck', version: 1 } })

    // Stale update on intakeReview (expected 0, current 1) -> 409 with currentVersion: 1.
    const stale = await svc.patchSection(
      {
        orgId: org.id,
        actorUserId: user.id,
        actingAsUserId: null,
        patientSlug: patient.slug,
        visitSlug: visit.slug,
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: { done: true },
      },
      async () => {},
    )
    expect(stale).toEqual({
      kind: 'version_conflict',
      sectionKey: 'intakeReview',
      currentVersion: 1,
    })
  })

  it('resolves prior evaluation, prior referral hold, corrupt JSON recovery, and tenancy isolation (AC2c, AC2e, AC3f, AC6b, AC6c)', async () => {
    const orgA = await seedOrg(AppDataSource, { name: 'Workspace Org A', type: PRACTICE })
    const orgB = await seedOrg(AppDataSource, { name: 'Workspace Org B', type: PRACTICE })
    orgIds.push(orgA.id, orgB.id)
    const userA = await seedUser(AppDataSource, {
      orgId: orgA.id,
      email: `wsa-${generateSlug()}@example.test`,
    })
    const ctxA = await seedCdrContext(orgA.id)
    const patientA = await ctxA.makePatient('Alice')
    const patientOther = await ctxA.makePatient('Bob')
    const deactivatedPatient = await ctxA.makePatient('Inactive', new Date('2026-11-01T00:00:00Z'))

    const evalType = await ctxA.makeType('Hearing Eval', 'testing')
    const fittingType = await ctxA.makeType('Hearing Aid Fitting', 'fitting')
    const otherType = await ctxA.makeType('Admin Call', 'other')

    const v1OldEval = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: evalType.id,
      scheduledAt: new Date('2026-10-01T10:00:00.000Z'),
    })
    const v2EmptyNewerEval = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: evalType.id,
      scheduledAt: new Date('2026-10-15T10:00:00.000Z'),
    })
    const v3CorruptHold = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: fittingType.id,
      scheduledAt: new Date('2026-10-20T10:00:00.000Z'),
    })
    const v4DeactivatedEval = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: evalType.id,
      scheduledAt: new Date('2026-10-25T10:00:00.000Z'),
      deactivatedAt: new Date('2026-10-26T00:00:00.000Z'),
    })
    const v5Fitting = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: fittingType.id,
      scheduledAt: new Date('2026-11-01T10:00:00.000Z'),
    })
    const v6Other = await ctxA.makeVisit({
      patientId: patientA.id,
      appointmentTypeId: otherType.id,
      scheduledAt: new Date('2026-11-05T10:00:00.000Z'),
    })
    const vDeactivatedPat = await ctxA.makeVisit({
      patientId: deactivatedPatient.id,
      appointmentTypeId: evalType.id,
      scheduledAt: new Date('2026-11-01T10:00:00.000Z'),
    })

    const svc = createCareVisitWorkspaceService(
      createTypeormCareVisitWorkspaceStore(AppDataSource),
      {
        sectionSchemas: testSchemas,
        statusExtractors: testExtractors,
      },
    )

    // Seed v1 with evaluation content + referral hold.
    await svc.patchSection(
      {
        orgId: orgA.id,
        actorUserId: userA.id,
        actingAsUserId: null,
        patientSlug: patientA.slug,
        visitSlug: v1OldEval.slug,
        sectionKey: 'resultsOutcome',
        expectedVersion: 0,
        payload: { done: true, hold: true, note: 'older eval' },
      },
      async () => {},
    )
    // Seed v2 with intake only (no eval sections) so v2 does NOT shadow v1 for prior evaluation.
    await svc.patchSection(
      {
        orgId: orgA.id,
        actorUserId: userA.id,
        actingAsUserId: null,
        patientSlug: patientA.slug,
        visitSlug: v2EmptyNewerEval.slug,
        sectionKey: 'intakeReview',
        expectedVersion: 0,
        payload: { done: true },
      },
      async () => {},
    )
    // Seed v3 with corrupt JSON in intake_review via raw SQL (tests AC3f + BH268P-5).
    await AppDataSource.query(
      `INSERT INTO care_visit_workspace (slug, org_id, cdr_visit_id, intake_review, intake_review_version, updated_by_user_id)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [generateSlug(), orgA.id, v3CorruptHold.id, JSON.stringify({ broken: 'schema' }), userA.id],
    )
    // Seed v4 (deactivated visit) workspace row directly — must be ignored by prior eval & hold!
    await AppDataSource.query(
      `INSERT INTO care_visit_workspace (slug, org_id, cdr_visit_id, results_outcome, results_outcome_version, updated_by_user_id)
       VALUES (?, ?, ?, ?, 1, ?)`,
      [
        generateSlug(),
        orgA.id,
        v4DeactivatedEval.id,
        JSON.stringify({ done: true, cleared: true }),
        userA.id,
      ],
    )

    // Fitting visit sees v1 as prior evaluation, v1's hold, AND priorReferralHoldUnknown=true from v3!
    const fittingRes = await svc.getWorkspace({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      visitSlug: v5Fitting.slug,
    })
    expect(fittingRes.kind).toBe('ok')
    if (fittingRes.kind === 'ok') {
      expect(fittingRes.workspace.priorEvaluationContext).toMatchObject({
        visitSlug: v1OldEval.slug,
        visitDate: '2026-10-01',
        resultsOutcome: { done: true, hold: true, note: 'older eval' },
      })
      expect(fittingRes.workspace.activePriorReferralHold).toEqual({
        visitSlug: v1OldEval.slug,
        visitDate: '2026-10-01',
        source: 'results_referral',
      })
      expect(fittingRes.workspace.priorReferralHoldUnknown).toBe(true)
    }

    // Corrupt visit itself still loads 200 with unreadable: true on intakeReview (AC3f).
    const corruptRes = await svc.getWorkspace({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      visitSlug: v3CorruptHold.slug,
    })
    expect(corruptRes.kind).toBe('ok')
    if (corruptRes.kind === 'ok') {
      expect(corruptRes.workspace.sections.intakeReview).toEqual({
        data: null,
        version: 1,
        unreadable: true,
      })
    }

    // 'other' visit still gets activePriorReferralHold (Flo R2 P-8), but null priorEvaluationContext.
    const otherRes = await svc.getWorkspace({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      visitSlug: v6Other.slug,
    })
    expect(otherRes.kind).toBe('ok')
    if (otherRes.kind === 'ok') {
      expect(otherRes.workspace.priorEvaluationContext).toBeNull()
      expect(otherRes.workspace.activePriorReferralHold?.visitSlug).toBe(v1OldEval.slug)
    }

    // Cross-org, mismatched patient/visit, and deactivated patient all return not_found (AC6b).
    expect(
      (
        await svc.getWorkspace({
          orgId: orgB.id,
          patientSlug: patientA.slug,
          visitSlug: v5Fitting.slug,
        })
      ).kind,
    ).toBe('not_found')
    expect(
      (
        await svc.getWorkspace({
          orgId: orgA.id,
          patientSlug: patientOther.slug,
          visitSlug: v5Fitting.slug,
        })
      ).kind,
    ).toBe('not_found')
    expect(
      (
        await svc.getWorkspace({
          orgId: orgA.id,
          patientSlug: deactivatedPatient.slug,
          visitSlug: vDeactivatedPat.slug,
        })
      ).kind,
    ).toBe('not_found')
  })

  it('clearAll keeps stored platform.care_visit_workspace while resetting other settings (FLO268C-1)', async () => {
    const repo = AppDataSource.getRepository(PlatformSetting)
    const snapshot = await repo.find()
    try {
      await repo.clear()
      await repo.insert([
        { settingKey: 'platform.care_visit_workspace', valueJson: true },
        { settingKey: 'suno.pageDelayMs', valueJson: 1750 },
      ])

      const settingsSvc = new PlatformSettingsService(AppDataSource)
      const result = await settingsSvc.clearAll()

      expect(result.changes['suno.pageDelayMs']).toEqual({ before: 1750, after: 1000 })
      expect(result.changes['platform.care_visit_workspace']).toBeUndefined()

      expect(await isCareVisitWorkspaceEnabled(AppDataSource, 0)).toBe(true)
      const effective = await settingsSvc.getEffective()
      expect(effective.platform.careVisitWorkspace).toBe(true)
      expect(effective.suno.pageDelayMs).toBe(1000)
    } finally {
      await repo.clear()
      if (snapshot.length > 0) {
        await repo.insert(
          snapshot.map((r) => ({
            settingKey: r.settingKey,
            valueJson: r.valueJson,
          })),
        )
      }
    }
  })

  it('replaceAll omitting careVisitWorkspace serializes behind a concurrent writer under FOR UPDATE (Bob 1 / BH268C-1)', async () => {
    const repo = AppDataSource.getRepository(PlatformSetting)
    const snapshot = await repo.find()
    const tx1 = AppDataSource.createQueryRunner()
    try {
      await repo.clear()
      await repo.insert([
        { settingKey: 'platform.care_visit_workspace', valueJson: false },
        { settingKey: 'suno.pageDelayMs', valueJson: 1000 },
      ])

      const settingsSvc = new PlatformSettingsService(AppDataSource)
      // Warm cache with careVisitWorkspace = false before the concurrent write.
      const before = await settingsSvc.getEffective()
      expect(before.platform.careVisitWorkspace).toBe(false)

      // Tx 1 locks platform.care_visit_workspace FOR UPDATE and prepares to flip it to true.
      await tx1.connect()
      await tx1.startTransaction()
      await tx1.query('SELECT setting_key FROM platform_setting WHERE setting_key = ? FOR UPDATE', [
        'platform.care_visit_workspace',
      ])

      // Tx 2 calls replaceAll omitting platform.careVisitWorkspace while Tx 1 holds the lock.
      let tx2Settled = false
      const { careVisitWorkspace: _omitted, ...platformWithoutCare } = before.platform
      const tx2Promise = settingsSvc
        .replaceAll({
          suno: { ...before.suno, pageDelayMs: 1600 },
          workQueue: before.workQueue,
          noahEs: before.noahEs,
          bullseye: before.bullseye,
          platform: platformWithoutCare,
        })
        .then((res) => {
          tx2Settled = true
          return res
        })

      // Give Tx 2 time to hit InnoDB row lock; it must still be blocked on Tx 1's FOR UPDATE lock.
      await new Promise((resolve) => setTimeout(resolve, 150))
      expect(tx2Settled).toBe(false)

      // Tx 1 writes true and commits; Tx 2 then completes without clobbering the concurrent write.
      await tx1.query('UPDATE platform_setting SET value_json = ? WHERE setting_key = ?', [
        JSON.stringify(true),
        'platform.care_visit_workspace',
      ])
      await tx1.commitTransaction()

      const tx2Result = await tx2Promise
      expect(tx2Settled).toBe(true)
      expect(tx2Result.changes['suno.pageDelayMs']).toEqual({ before: 1000, after: 1600 })
      expect(tx2Result.changes['platform.care_visit_workspace']).toBeUndefined()

      expect(await isCareVisitWorkspaceEnabled(AppDataSource, 0)).toBe(true)
      const after = await settingsSvc.getEffective()
      expect(after.platform.careVisitWorkspace).toBe(true)
      expect(after.suno.pageDelayMs).toBe(1600)
    } finally {
      if (tx1.isTransactionActive) {
        await tx1.rollbackTransaction()
      }
      if (!tx1.isReleased) {
        await tx1.release()
      }
      await repo.clear()
      if (snapshot.length > 0) {
        await repo.insert(
          snapshot.map((r) => ({
            settingKey: r.settingKey,
            valueJson: r.valueJson,
          })),
        )
      }
    }
  })

  it('sets priorReferralHoldUnknown=true when the 25-visit hold walk hits its limit unresolved (FLO268C-2)', async () => {
    const org = await seedOrg(AppDataSource, { name: 'Care Walk Limit Org', type: PRACTICE })
    orgIds.push(org.id)
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `walk-${generateSlug()}@example.test`,
    })
    const { makePatient, makeType, makeVisit } = await seedCdrContext(org.id)
    const testingType = await makeType('Testing Walk', 'testing')

    const patient26 = await makePatient('WalkLimit26')
    const patient25 = await makePatient('WalkLimit25')

    const store = createTypeormCareVisitWorkspaceStore(AppDataSource)
    const svc = createCareVisitWorkspaceService(store, {
      sectionSchemas: testSchemas,
      statusExtractors: testExtractors,
    })

    const baseMs = Date.parse('2026-01-01T12:00:00.000Z')
    const dayMs = 24 * 60 * 60 * 1000

    // Patient A: 26 earlier visits. Oldest (#1) has an active hold; #2..#26 are neutral.
    const priorVisits26: CdrVisit[] = []
    for (let i = 1; i <= 26; i += 1) {
      const v = await makeVisit({
        patientId: patient26.id,
        appointmentTypeId: testingType.id,
        scheduledAt: new Date(baseMs + i * dayMs),
      })
      priorVisits26.push(v)
      await svc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient26.slug,
          visitSlug: v.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: i === 1 ? { done: true, hold: true } : { done: true },
        },
        async () => {},
      )
    }
    const currentVisit26 = await makeVisit({
      patientId: patient26.id,
      appointmentTypeId: testingType.id,
      scheduledAt: new Date(baseMs + 30 * dayMs),
    })

    // Walk inspects #26..#2 (25 rows), sees row #1 exists past the cap, and cannot resolve -> unknown=true.
    const unresolvedRes = await svc.getWorkspace({
      orgId: org.id,
      patientSlug: patient26.slug,
      visitSlug: currentVisit26.slug,
    })
    expect(unresolvedRes.kind).toBe('ok')
    if (unresolvedRes.kind === 'ok') {
      expect(unresolvedRes.workspace.activePriorReferralHold).toBeNull()
      expect(unresolvedRes.workspace.priorReferralHoldUnknown).toBe(true)
    }

    // Recording clearance inside the 25-visit window (#26) resolves the walk -> unknown=false.
    const newestPrior = priorVisits26[priorVisits26.length - 1]!
    await svc.patchSection(
      {
        orgId: org.id,
        actorUserId: user.id,
        actingAsUserId: null,
        patientSlug: patient26.slug,
        visitSlug: newestPrior.slug,
        sectionKey: 'intakeReview',
        expectedVersion: 1,
        payload: { done: true, cleared: true },
      },
      async () => {},
    )
    const clearedRes = await svc.getWorkspace({
      orgId: org.id,
      patientSlug: patient26.slug,
      visitSlug: currentVisit26.slug,
    })
    expect(clearedRes.kind).toBe('ok')
    if (clearedRes.kind === 'ok') {
      expect(clearedRes.workspace.activePriorReferralHold).toBeNull()
      expect(clearedRes.workspace.priorReferralHoldUnknown).toBe(false)
    }

    // Patient B: exactly 25 neutral earlier visits -> NOT truncated -> unknown=false (no off-by-one).
    for (let i = 1; i <= 25; i += 1) {
      const v = await makeVisit({
        patientId: patient25.id,
        appointmentTypeId: testingType.id,
        scheduledAt: new Date(baseMs + i * dayMs),
      })
      await svc.patchSection(
        {
          orgId: org.id,
          actorUserId: user.id,
          actingAsUserId: null,
          patientSlug: patient25.slug,
          visitSlug: v.slug,
          sectionKey: 'intakeReview',
          expectedVersion: 0,
          payload: { done: true },
        },
        async () => {},
      )
    }
    const currentVisit25 = await makeVisit({
      patientId: patient25.id,
      appointmentTypeId: testingType.id,
      scheduledAt: new Date(baseMs + 30 * dayMs),
    })
    const exact25Res = await svc.getWorkspace({
      orgId: org.id,
      patientSlug: patient25.slug,
      visitSlug: currentVisit25.slug,
    })
    expect(exact25Res.kind).toBe('ok')
    if (exact25Res.kind === 'ok') {
      expect(exact25Res.workspace.activePriorReferralHold).toBeNull()
      expect(exact25Res.workspace.priorReferralHoldUnknown).toBe(false)
    }
  })
})
