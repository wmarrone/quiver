import { afterAll, expect, it } from 'vitest'
import {
  CARE_PRESENTER_CLOSE_GRACE_MS,
  CARE_PRESENTER_STALE_AFTER_MS,
  generateSlug,
  ORG_TYPE_BY_KEY,
} from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { createCarePresenterService } from '../../../apps/api/src/services/carePresenter/carePresenterService'
import {
  DuplicateOpenSessionError,
  type NewPresenterScreen,
} from '../../../apps/api/src/services/carePresenter/carePresenterStore'
import { createTypeormCarePresenterStore } from '../../../apps/api/src/services/carePresenter/typeormCarePresenterStore'
import { seedOrg, seedUser } from '../seed'
import { describeDb } from '../setup'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code

describeDb('care presenter store against MySQL', () => {
  const orgIds: number[] = []

  afterAll(async () => {
    if (!AppDataSource.isInitialized || orgIds.length === 0) return
    for (const table of [
      'care_presenter_screen_shown',
      'care_presenter_session',
      'cdr_visit',
      'cdr_patient',
      'cdr_source_capture',
      'cdr_ingestion_run',
    ]) {
      await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
    }
    await AppDataSource.query(`DELETE FROM location WHERE org_id IN (?)`, [orgIds])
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

  it('enforces one open session, a conditional end, screen dedupe, a hide, and the sweep', async () => {
    const org = await seedOrg(AppDataSource, { name: 'Presenter store', type: PRACTICE })
    orgIds.push(org.id)
    const tag = generateSlug()
    const user = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `presenter-${tag}@example.test`,
    })
    const held = await seedUser(AppDataSource, { orgId: org.id, email: `held-${tag}@example.test` })
    const quiet = await seedUser(AppDataSource, {
      orgId: org.id,
      email: `quiet-${tag}@example.test`,
    })

    const run = new CdrIngestionRun()
    run.orgId = org.id
    run.slug = generateSlug()
    run.importMechanism = 2
    run.sourceRef = 'presenter-store'
    run.startedAt = new Date('2026-11-22T15:00:00.000Z')
    run.status = 'succeeded'
    const savedRun = await AppDataSource.getRepository(CdrIngestionRun).save(run)
    const cap = new CdrSourceCapture()
    cap.orgId = org.id
    cap.firstRunId = savedRun.id
    cap.lastRunId = savedRun.id
    cap.ehrRecordKind = 'patient'
    cap.ehrRecordId = generateSlug()
    cap.payloadHash = generateSlug().padEnd(64, '0').slice(0, 64)
    cap.hashVersion = 1
    cap.rawPayload = {}
    cap.firstSeenAt = run.startedAt
    cap.lastSeenAt = run.startedAt
    const savedCap = await AppDataSource.getRepository(CdrSourceCapture).save(cap)
    const patient = new CdrPatient()
    patient.orgId = org.id
    patient.sourceCaptureId = savedCap.id
    patient.givenName = 'Pat'
    patient.familyName = 'Fixture'
    patient.deactivatedAt = null
    const savedPatient = await AppDataSource.getRepository(CdrPatient).save(patient)
    const location = new Location()
    location.orgId = org.id
    location.name = 'Presenter clinic'
    location.type = 'clinic'
    location.timeZone = 'America/Chicago'
    const savedLocation = await AppDataSource.getRepository(Location).save(location)
    const visit = new CdrVisit()
    visit.orgId = org.id
    visit.patientId = savedPatient.id
    visit.locationId = savedLocation.id
    visit.sourceCaptureId = savedCap.id
    visit.scheduledAt = new Date('2026-11-22T15:30:00.000Z')
    visit.status = 'completed'
    visit.visitAnchorDate = '2026-11-22'
    visit.deactivatedAt = null
    const savedVisit = await AppDataSource.getRepository(CdrVisit).save(visit)

    const store = createTypeormCarePresenterStore(AppDataSource)
    const started = new Date('2026-11-22T16:00:00.000Z')
    const open = await store.insertSession({
      orgId: org.id,
      patientId: savedPatient.id,
      visitId: savedVisit.id,
      presenterUserId: user.id,
      startedAt: started,
    })
    expect(open.actingAsUserId).toBeNull()
    await expect(
      store.insertSession({
        orgId: org.id,
        patientId: savedPatient.id,
        visitId: savedVisit.id,
        presenterUserId: user.id,
        startedAt: started,
      }),
    ).rejects.toBeInstanceOf(DuplicateOpenSessionError)

    const endedAt = new Date('2026-11-22T16:10:00.000Z')
    expect(await store.endSessionIfOpen(open.id, endedAt, 'provider_end')).toBe(true)
    expect(
      await store.endSessionIfOpen(open.id, new Date('2026-11-22T16:11:00.000Z'), 'provider_end'),
    ).toBe(false)
    const ended = await store.findSessionBySlug(org.id, open.slug)
    expect(ended?.endReason).toBe('provider_end')
    expect(ended?.endedAt?.toISOString()).toBe(endedAt.toISOString())

    const again = await store.insertSession({
      orgId: org.id,
      patientId: savedPatient.id,
      visitId: savedVisit.id,
      presenterUserId: user.id,
      startedAt: new Date('2026-11-22T16:20:00.000Z'),
    })
    const shown = (key: string, at: string, isTestScreen = true): NewPresenterScreen => ({
      sessionId: again.id,
      orgId: org.id,
      visitId: savedVisit.id,
      screenKey: key,
      isTestScreen,
      readiness: 'ready',
      shownAt: new Date(at),
    })
    const p01Shown = await store.showScreen(
      shown('p01-before-testing', '2026-11-22T16:20:30.000Z', false),
    )
    expect(p01Shown.kind).toBe('ok')
    if (p01Shown.kind !== 'ok') throw new Error('p01 screen was not shown')
    expect(p01Shown.deduped).toBe(false)
    expect(p01Shown.screen).toMatchObject({
      screenKey: 'p01-before-testing',
      isTestScreen: false,
      readiness: 'ready',
    })
    const p01Persisted = await store.listScreens([again.id])
    expect(p01Persisted.find((row) => row.screenKey === 'p01-before-testing')).toMatchObject({
      screenKey: 'p01-before-testing',
      isTestScreen: false,
      readiness: 'ready',
    })

    const first = await store.showScreen(shown('test-a', '2026-11-22T16:21:00.000Z'))
    const duplicate = await store.showScreen(shown('test-a', '2026-11-22T16:22:00.000Z'))
    expect(first.kind).toBe('ok')
    expect(duplicate).toMatchObject({ kind: 'ok', deduped: true })
    if (first.kind !== 'ok' || duplicate.kind !== 'ok') throw new Error('screen was not shown')
    expect(duplicate.screen.seq).toBe(first.screen.seq)
    const second = await store.showScreen(shown('test-b', '2026-11-22T16:23:00.000Z'))
    if (second.kind !== 'ok') throw new Error('second screen was not shown')
    expect(second.deduped).toBe(false)
    const afterSwitch = await store.listScreens([again.id])
    expect(afterSwitch.find((row) => row.screenKey === 'test-a')?.hiddenAt).not.toBeNull()
    const hidden = await store.hideOpenScreen(again.id, new Date('2026-11-22T16:24:00.000Z'))
    expect(hidden.kind).toBe('ok')
    const reshown = await store.showScreen(shown('test-b', '2026-11-22T16:25:00.000Z'))
    if (reshown.kind !== 'ok') throw new Error('reshown screen was not shown')
    expect(reshown.deduped).toBe(false)
    expect(reshown.screen.seq).toBeGreaterThan(second.screen.seq)

    const now = new Date('2026-11-22T18:00:00.000Z')
    await store.touchSession(again.id, { lastSeenAt: now, suspendedAt: null })
    const suspendedAt = new Date(now.getTime() - CARE_PRESENTER_CLOSE_GRACE_MS - 500)
    const suspended = await store.insertSession({
      orgId: org.id,
      patientId: savedPatient.id,
      visitId: savedVisit.id,
      presenterUserId: held.id,
      startedAt: suspendedAt,
    })
    await store.touchSession(suspended.id, { lastSeenAt: suspendedAt, suspendedAt })
    const silentAt = new Date(now.getTime() - CARE_PRESENTER_STALE_AFTER_MS - 1_000)
    const silent = await store.insertSession({
      orgId: org.id,
      patientId: savedPatient.id,
      visitId: savedVisit.id,
      presenterUserId: quiet.id,
      startedAt: silentAt,
    })
    const service = createCarePresenterService(store, () => now)
    const finalized = await service.sweep({ orgId: org.id, userId: user.id })
    expect(finalized.find((row) => row.sessionId === suspended.id)?.endReason).toBe(
      'unplanned_close',
    )
    expect(finalized.find((row) => row.sessionId === silent.id)?.endReason).toBe('unknown')
    expect(finalized.find((row) => row.sessionId === again.id)).toBeUndefined()
    const stillOpen = await store.findOpenSessionForUser(org.id, user.id)
    expect(stillOpen?.id).toBe(again.id)

    const acted = await store.insertSession({
      orgId: org.id,
      patientId: savedPatient.id,
      visitId: savedVisit.id,
      presenterUserId: held.id,
      actingAsUserId: user.id,
      startedAt: now,
    })
    expect(acted.actingAsUserId).toBe(user.id)
    const mismatch = await service.resume({
      orgId: org.id,
      presenterUserId: held.id,
      slug: acted.slug,
      actingAsUserId: null,
    })
    expect(mismatch.kind).toBe('acting_as_mismatch')
    if (mismatch.kind !== 'acting_as_mismatch') throw new Error('expected a mismatch')
    expect(mismatch.finalized?.endReason).toBe('acting_as_change')
    expect(mismatch.finalized?.actingAsUserId).toBe(user.id)
    const closed = await store.findSessionBySlug(org.id, acted.slug)
    expect(closed?.endReason).toBe('acting_as_change')
    expect(closed?.endedAt).not.toBeNull()
    expect(await store.endSessionIfOpen(acted.id, now, 'acting_as_change')).toBe(false)
  })
})
