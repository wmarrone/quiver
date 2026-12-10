import { afterAll, expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { CdrIngestionRun } from '../../../apps/api/src/entities/CdrIngestionRun'
import { CdrPatient } from '../../../apps/api/src/entities/CdrPatient'
import { CdrSourceCapture } from '../../../apps/api/src/entities/CdrSourceCapture'
import { CdrVisit } from '../../../apps/api/src/entities/CdrVisit'
import { Location } from '../../../apps/api/src/entities/Location'
import { Org } from '../../../apps/api/src/entities/Org'
import { createTypeormCareVisitWorkspaceStore } from '../../../apps/api/src/services/careVisitWorkspace/typeormCareVisitWorkspaceStore'
import { createCdrLaunchLookupService } from '../../../apps/api/src/services/cdr/launchLookup/cdrLaunchLookupService'
import { createTypeormCdrLaunchLookupStore } from '../../../apps/api/src/services/cdr/launchLookup/typeormCdrLaunchLookupStore'
import { seedOrg } from '../seed'
import { describeDb } from '../setup'

const PRACTICE = ORG_TYPE_BY_KEY.get('aud_practice')!.code
const SUNO_EHR_SYSTEM = 1
const OTHER_EHR_SYSTEM = 2

async function seedLaunchFixtures(orgId: number) {
  const run = new CdrIngestionRun()
  run.orgId = orgId
  run.slug = generateSlug()
  run.importMechanism = 2
  run.sourceRef = 'launch-lookup-int'
  run.startedAt = new Date('2026-12-09T12:00:00.000Z')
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

  const makeLocation = async (name: string, timeZone: string | null) => {
    const loc = new Location()
    loc.orgId = orgId
    loc.name = name
    loc.type = 'clinic'
    loc.timeZone = timeZone
    return AppDataSource.getRepository(Location).save(loc)
  }

  const makePatient = async (givenName: string, deactivatedAt: Date | null = null) => {
    const cap = await makeCapture('patient')
    const p = new CdrPatient()
    p.orgId = orgId
    p.sourceCaptureId = cap.id
    p.givenName = givenName
    p.familyName = 'Synthetic'
    p.deactivatedAt = deactivatedAt
    return AppDataSource.getRepository(CdrPatient).save(p)
  }

  const makeType = async (
    name: string,
    quiverKey: string | null,
    deactivatedAt: Date | null = null,
  ) => {
    const cap = await makeCapture('appointment_type')
    const t = new CdrAppointmentType()
    t.orgId = orgId
    t.sourceCaptureId = cap.id
    t.name = name
    t.quiverAppointmentTypeKey = quiverKey
    t.deactivatedAt = deactivatedAt
    return AppDataSource.getRepository(CdrAppointmentType).save(t)
  }

  const makeVisit = async (opts: {
    patientId: number
    ehrSystem: number | null
    ehrId: string | null
    locationId?: number | null
    appointmentTypeId?: number | null
    scheduledAt: Date | null
    status?: string | null
    deactivatedAt?: Date | null
  }) => {
    const cap = await makeCapture('visit')
    const v = new CdrVisit()
    v.orgId = orgId
    v.patientId = opts.patientId
    v.ehrSystem = opts.ehrSystem
    v.ehrId = opts.ehrId
    v.locationId = opts.locationId ?? null
    v.appointmentTypeId = opts.appointmentTypeId ?? null
    v.sourceCaptureId = cap.id
    v.scheduledAt = opts.scheduledAt
    v.status = opts.status === undefined ? 'confirmed' : opts.status
    v.deactivatedAt = opts.deactivatedAt ?? null
    return AppDataSource.getRepository(CdrVisit).save(v)
  }

  return { makeLocation, makePatient, makeType, makeVisit }
}

describeDb('cdr launch lookup store & shared liveVisit fragment against MySQL (QVR-245)', () => {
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
      'location',
    ]) {
      await AppDataSource.query(`DELETE FROM \`${table}\` WHERE org_id IN (?)`, [orgIds])
    }
    await AppDataSource.query(`DELETE FROM org_feature_grant WHERE org_id IN (?)`, [orgIds])
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [orgIds])
  })

  it('enforces exact ehr_id + ehr_system match, near-match rejection, deactivated/reassigned exclusion, and UTC window bounds on real MySQL', async () => {
    const orgA = await seedOrg(AppDataSource, { name: 'Launch Lookup Org A', type: PRACTICE })
    const orgB = await seedOrg(AppDataSource, { name: 'Launch Lookup Org B', type: PRACTICE })
    orgIds.push(orgA.id, orgB.id)
    await AppDataSource.getRepository(Org).update({ id: orgA.id }, { ehrSystem: SUNO_EHR_SYSTEM })
    await AppDataSource.getRepository(Org).update({ id: orgB.id }, { ehrSystem: SUNO_EHR_SYSTEM })

    const ctxA = await seedLaunchFixtures(orgA.id)
    const locWest = await ctxA.makeLocation('West Clinic', 'America/Los_Angeles')
    const liveType = await ctxA.makeType('Hearing Evaluation', 'testing')
    const deadType = await ctxA.makeType(
      'Retired Type',
      'other',
      new Date('2026-12-01T00:00:00.000Z'),
    )

    const patientA = await ctxA.makePatient('Ada')
    const patientB = await ctxA.makePatient('Grace')
    const deadPatient = await ctxA.makePatient('Inactive', new Date('2026-12-01T00:00:00.000Z'))

    // 1. Exact ID hit pinned to orgA's SUNO_EHR_SYSTEM with location + live appointment type relations
    const exactHit = await ctxA.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000001',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T18:00:00.000Z'),
    })

    // 2. Exact ID hit with a deactivated appointmentType -> appointmentTypeName must be null
    const deadTypeVisit = await ctxA.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000002',
      locationId: locWest.id,
      appointmentTypeId: deadType.id,
      scheduledAt: new Date('2026-12-09T19:00:00.000Z'),
    })

    // 3. Same ehr_id in another EHR system -> must NEVER match orgA's SUNO_EHR_SYSTEM
    await ctxA.makeVisit({
      patientId: patientA.id,
      ehrSystem: OTHER_EHR_SYSTEM,
      ehrId: '9000003',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T20:00:00.000Z'),
    })

    // 4. Deactivated visit -> excluded from exact match and from window list
    await ctxA.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000004',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T21:00:00.000Z'),
      deactivatedAt: new Date('2026-12-09T10:00:00.000Z'),
    })

    // 5. Visit reassigned to another patient (patientB) -> excluded when looking up patientA
    await ctxA.makeVisit({
      patientId: patientB.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000005',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T22:00:00.000Z'),
    })

    const store = createTypeormCdrLaunchLookupStore(AppDataSource)
    const fixedNow = new Date('2026-12-09T18:30:00.000Z')
    const service = createCdrLaunchLookupService(store, () => fixedNow)

    // Active patient lookup + cross-org/deactivated denials
    expect(await store.findActivePatient(orgA.id, patientA.slug)).toEqual({
      id: patientA.id,
      slug: patientA.slug,
    })
    expect(await store.findActivePatient(orgB.id, patientA.slug)).toBeNull()
    expect(await store.findActivePatient(orgA.id, deadPatient.slug)).toBeNull()

    // Exact ID hit returns location timeZone and live appointment type name
    const hitRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000001',
      workspaceAvailable: true,
    })
    expect(hitRes.kind).toBe('ok')
    if (hitRes.kind === 'ok') {
      expect(hitRes.response.visit).toEqual({
        slug: exactHit.slug,
        scheduledAt: '2026-12-09T18:00:00.000Z',
        timeZone: 'America/Los_Angeles',
        appointmentTypeName: 'Hearing Evaluation',
        status: 'confirmed',
      })
    }

    // Deactivated appointmentType yields null appointmentTypeName
    const deadTypeRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000002',
      workspaceAvailable: true,
    })
    expect(deadTypeRes.kind === 'ok' && deadTypeRes.response.visit).toEqual({
      slug: deadTypeVisit.slug,
      scheduledAt: '2026-12-09T19:00:00.000Z',
      timeZone: 'America/Los_Angeles',
      appointmentTypeName: null,
      status: 'confirmed',
    })

    // Near-match IDs never match via SQL `=`
    for (const nearId of ['900000', '90000010', '09000001', '9000001%']) {
      const nearRow = await store.findVisitByEhrId(orgA.id, SUNO_EHR_SYSTEM, nearId)
      expect(nearRow, `near-match must be null: ${nearId}`).toBeNull()
    }

    // Different EHR system ID returns null via service and store
    expect(await store.findVisitByEhrId(orgA.id, SUNO_EHR_SYSTEM, '9000003')).toBeNull()
    const otherSysRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000003',
      workspaceAvailable: true,
    })
    expect(otherSysRes.kind === 'ok' && otherSysRes.response.visit).toBeNull()

    // Deactivated visit returns visit: null
    const deactivatedRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000004',
      workspaceAvailable: true,
    })
    expect(deactivatedRes.kind === 'ok' && deactivatedRes.response.visit).toBeNull()

    // Visit reassigned to patientB returns visit: null when querying patientA
    const reassignedRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000005',
      workspaceAvailable: true,
    })
    expect(reassignedRes.kind === 'ok' && reassignedRes.response.visit).toBeNull()

    // UTC window boundaries (MySQL DATETIME(3) exact ms boundary via Between)
    const windowPatient = await ctxA.makePatient('Window')
    const windowStart = new Date('2026-12-08T00:00:00.000Z')
    const windowEnd = new Date('2026-12-10T23:59:59.999Z')

    const beforeWindow = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000101',
      scheduledAt: new Date(windowStart.getTime() - 1), // 2026-12-07T23:59:59.999Z (outside)
    })
    const atStart = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000102',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: windowStart, // exact lower bound (inside)
    })
    const atEnd = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000103',
      locationId: locWest.id,
      appointmentTypeId: liveType.id,
      scheduledAt: windowEnd, // exact upper bound (inside)
    })
    const afterWindow = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000104',
      scheduledAt: new Date(windowEnd.getTime() + 1), // 2026-12-11T00:00:00.000Z (outside)
    })
    const nullScheduled = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000105',
      scheduledAt: null, // excluded by Between
    })
    const deactivatedInWindow = await ctxA.makeVisit({
      patientId: windowPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000106',
      scheduledAt: new Date('2026-12-09T15:00:00.000Z'),
      deactivatedAt: new Date('2026-12-09T10:00:00.000Z'), // excluded by liveVisitWhere
    })
    const otherPatientInWindow = await ctxA.makeVisit({
      patientId: patientB.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000107',
      scheduledAt: new Date('2026-12-09T15:00:00.000Z'), // excluded by patientId
    })

    const inWindow = await store.listPatientVisitsInWindow(
      orgA.id,
      windowPatient.id,
      windowStart,
      windowEnd,
    )
    expect(inWindow.map((r) => r.slug)).toEqual([atStart.slug, atEnd.slug])
    expect(inWindow.map((r) => r.slug)).not.toContain(beforeWindow.slug)
    expect(inWindow.map((r) => r.slug)).not.toContain(afterWindow.slug)
    expect(inWindow.map((r) => r.slug)).not.toContain(nullScheduled.slug)
    expect(inWindow.map((r) => r.slug)).not.toContain(deactivatedInWindow.slug)
    expect(inWindow.map((r) => r.slug)).not.toContain(otherPatientInWindow.slug)
    expect(inWindow[0]?.locationTimeZone).toBe('America/Los_Angeles')
    expect(inWindow[0]?.appointmentTypeName).toBe('Hearing Evaluation')
  })

  it('enforces cross-org ehr_id isolation, end-to-end todaysVisits filtering/ordering, and org with null ehrSystem on real MySQL', async () => {
    const orgA = await seedOrg(AppDataSource, { name: 'Launch Isolation Org A', type: PRACTICE })
    const orgB = await seedOrg(AppDataSource, { name: 'Launch Isolation Org B', type: PRACTICE })
    const orgNoEhr = await seedOrg(AppDataSource, { name: 'Launch No-EHR Org', type: PRACTICE })
    orgIds.push(orgA.id, orgB.id, orgNoEhr.id)
    await AppDataSource.getRepository(Org).update({ id: orgA.id }, { ehrSystem: SUNO_EHR_SYSTEM })
    await AppDataSource.getRepository(Org).update({ id: orgB.id }, { ehrSystem: SUNO_EHR_SYSTEM })
    await AppDataSource.getRepository(Org).update({ id: orgNoEhr.id }, { ehrSystem: null })

    const ctxA = await seedLaunchFixtures(orgA.id)
    const ctxB = await seedLaunchFixtures(orgB.id)
    const ctxNoEhr = await seedLaunchFixtures(orgNoEhr.id)

    const locA = await ctxA.makeLocation('West Clinic A', 'America/Los_Angeles')
    const locB = await ctxB.makeLocation('West Clinic B', 'America/Los_Angeles')
    const locNoEhr = await ctxNoEhr.makeLocation('No-EHR Clinic', 'America/Los_Angeles')
    const liveTypeA = await ctxA.makeType('Hearing Eval A', 'testing')
    const deadTypeA = await ctxA.makeType(
      'Retired Eval A',
      'other',
      new Date('2026-12-01T00:00:00.000Z'),
    )
    const liveTypeB = await ctxB.makeType('Hearing Eval B', 'testing')

    const patientA = await ctxA.makePatient('Clara')
    const patientB = await ctxB.makePatient('Nora')
    const noEhrPatient = await ctxNoEhr.makePatient('Mina')

    // 1. Cross-org ehr_id isolation: same ehr_system + same ehr_id in orgB must never leak to orgA
    const onlyOrgBVisit = await ctxB.makeVisit({
      patientId: patientB.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000901',
      locationId: locB.id,
      appointmentTypeId: liveTypeB.id,
      scheduledAt: new Date('2026-12-09T18:00:00.000Z'),
    })
    const sharedOrgAVisit = await ctxA.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000902',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      scheduledAt: new Date('2026-12-09T18:00:00.000Z'),
    })
    const sharedOrgBVisit = await ctxB.makeVisit({
      patientId: patientB.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000902',
      locationId: locB.id,
      appointmentTypeId: liveTypeB.id,
      scheduledAt: new Date('2026-12-09T19:00:00.000Z'),
    })

    // 2. End-to-end todaysVisits via service.lookup against real MySQL
    // fixedNow = 2026-12-10T01:30:00.000Z => 2026-12-09 17:30 PST in America/Los_Angeles
    const fixedNow = new Date('2026-12-10T01:30:00.000Z')
    const todayPatient = await ctxA.makePatient('TodayPatient')

    // Insert intentionally out of chronological order to prove earliest-first sorting
    const lateToday = await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000911',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      // UTC Dec 10 02:00 is still Dec 9 18:00 PST; NULL status must be kept
      scheduledAt: new Date('2026-12-10T02:00:00.000Z'),
      status: null,
    })
    const earlyToday = await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000912',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      scheduledAt: new Date('2026-12-09T17:00:00.000Z'),
      status: 'confirmed',
    })
    const midTodayDeadType = await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000913',
      locationId: locA.id,
      appointmentTypeId: deadTypeA.id,
      scheduledAt: new Date('2026-12-09T20:00:00.000Z'),
      status: 'arrived',
    })
    // Excluded statuses today (including mixed-case + surrounding whitespace)
    for (const [idx, status] of (
      ['canceled', ' Canceled ', 'no_show', 'rescheduled', 'draft'] as const
    ).entries()) {
      await ctxA.makeVisit({
        patientId: todayPatient.id,
        ehrSystem: SUNO_EHR_SYSTEM,
        ehrId: `900092${idx}`,
        locationId: locA.id,
        appointmentTypeId: liveTypeA.id,
        scheduledAt: new Date(`2026-12-09T18:${String(idx * 10).padStart(2, '0')}:00.000Z`),
        status,
      })
    }
    // Yesterday in America/Los_Angeles (2026-12-08 23:59:59 PST)
    await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000931',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      scheduledAt: new Date('2026-12-09T07:59:59.000Z'),
      status: 'confirmed',
    })
    // Tomorrow in America/Los_Angeles (2026-12-10 00:00:00 PST)
    await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000932',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      scheduledAt: new Date('2026-12-10T08:00:00.000Z'),
      status: 'confirmed',
    })
    // Deactivated visit scheduled today
    await ctxA.makeVisit({
      patientId: todayPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000933',
      locationId: locA.id,
      appointmentTypeId: liveTypeA.id,
      scheduledAt: new Date('2026-12-09T19:00:00.000Z'),
      status: 'confirmed',
      deactivatedAt: new Date('2026-12-09T10:00:00.000Z'),
    })

    // 3. Org with no EHR system (ehrSystem = null)
    const noEhrVisit = await ctxNoEhr.makeVisit({
      patientId: noEhrPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000950',
      locationId: locNoEhr.id,
      scheduledAt: new Date('2026-12-09T18:00:00.000Z'),
      status: 'confirmed',
    })

    const store = createTypeormCdrLaunchLookupStore(AppDataSource)
    const service = createCdrLaunchLookupService(store, () => fixedNow)

    // Cross-org isolation assertions
    expect(await store.findVisitByEhrId(orgA.id, SUNO_EHR_SYSTEM, '9000901')).toBeNull()
    expect((await store.findVisitByEhrId(orgB.id, SUNO_EHR_SYSTEM, '9000901'))?.slug).toBe(
      onlyOrgBVisit.slug,
    )
    const orgAMiss = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000901',
      workspaceAvailable: true,
    })
    expect(orgAMiss.kind === 'ok' && orgAMiss.response.visit).toBeNull()

    const orgAShared = await service.lookup({
      orgId: orgA.id,
      patientSlug: patientA.slug,
      appointmentId: '9000902',
      workspaceAvailable: true,
    })
    expect(orgAShared.kind === 'ok' && orgAShared.response.visit?.slug).toBe(sharedOrgAVisit.slug)

    const orgBShared = await service.lookup({
      orgId: orgB.id,
      patientSlug: patientB.slug,
      appointmentId: '9000902',
      workspaceAvailable: true,
    })
    expect(orgBShared.kind === 'ok' && orgBShared.response.visit?.slug).toBe(sharedOrgBVisit.slug)

    // todaysVisits end-to-end assertions
    const todayRes = await service.lookup({
      orgId: orgA.id,
      patientSlug: todayPatient.slug,
      appointmentId: null,
      workspaceAvailable: true,
    })
    expect(todayRes.kind).toBe('ok')
    if (todayRes.kind === 'ok') {
      expect(todayRes.response.visit).toBeNull()
      expect(todayRes.response.todaysVisits).toEqual([
        {
          slug: earlyToday.slug,
          scheduledAt: '2026-12-09T17:00:00.000Z',
          timeZone: 'America/Los_Angeles',
          appointmentTypeName: 'Hearing Eval A',
          status: 'confirmed',
        },
        {
          slug: midTodayDeadType.slug,
          scheduledAt: '2026-12-09T20:00:00.000Z',
          timeZone: 'America/Los_Angeles',
          appointmentTypeName: null,
          status: 'arrived',
        },
        {
          slug: lateToday.slug,
          scheduledAt: '2026-12-10T02:00:00.000Z',
          timeZone: 'America/Los_Angeles',
          appointmentTypeName: 'Hearing Eval A',
          status: null,
        },
      ])
    }

    // Org with no EHR system assertions
    expect(await store.findOrgEhrSystem(orgNoEhr.id)).toBeNull()
    expect(await store.findOrgEhrSystem(999_999_999)).toBeNull()
    const noEhrRes = await service.lookup({
      orgId: orgNoEhr.id,
      patientSlug: noEhrPatient.slug,
      appointmentId: '9000950',
      workspaceAvailable: true,
    })
    expect(noEhrRes.kind).toBe('ok')
    if (noEhrRes.kind === 'ok') {
      expect(noEhrRes.response.visit).toBeNull()
      expect(noEhrRes.response.todaysVisits).toEqual([
        {
          slug: noEhrVisit.slug,
          scheduledAt: '2026-12-09T18:00:00.000Z',
          timeZone: 'America/Los_Angeles',
          appointmentTypeName: null,
          status: 'confirmed',
        },
      ])
    }
  })

  it('exercises shared liveVisit fragment via typeormCareVisitWorkspaceStore against real MySQL', async () => {
    const org = await seedOrg(AppDataSource, { name: 'LiveVisit Shared Org', type: PRACTICE })
    orgIds.push(org.id)
    const ctx = await seedLaunchFixtures(org.id)
    const loc = await ctx.makeLocation('East Clinic', 'America/New_York')
    const liveType = await ctx.makeType('Hearing Eval', 'testing')
    const deadType = await ctx.makeType(
      'Deactivated Type',
      'testing',
      new Date('2026-12-01T00:00:00.000Z'),
    )

    const patientA = await ctx.makePatient('LiveA')
    const patientB = await ctx.makePatient('LiveB')
    const deadPatient = await ctx.makePatient('DeadP', new Date('2026-12-01T00:00:00.000Z'))

    const liveVisit = await ctx.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000201',
      locationId: loc.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T15:00:00.000Z'),
    })
    const visitWithDeadType = await ctx.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000202',
      locationId: loc.id,
      appointmentTypeId: deadType.id,
      scheduledAt: new Date('2026-12-09T16:00:00.000Z'),
    })
    const deactivatedVisit = await ctx.makeVisit({
      patientId: patientA.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000203',
      locationId: loc.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T17:00:00.000Z'),
      deactivatedAt: new Date('2026-12-09T12:00:00.000Z'),
    })
    const deadPatientVisit = await ctx.makeVisit({
      patientId: deadPatient.id,
      ehrSystem: SUNO_EHR_SYSTEM,
      ehrId: '9000204',
      locationId: loc.id,
      appointmentTypeId: liveType.id,
      scheduledAt: new Date('2026-12-09T18:00:00.000Z'),
    })

    const workspaceStore = createTypeormCareVisitWorkspaceStore(AppDataSource)

    // Live visit resolves with live appointment type & location zone
    const ok = await workspaceStore.resolveLiveVisit(org.id, patientA.slug, liveVisit.slug)
    expect(ok).toMatchObject({
      patientId: patientA.id,
      visitSlug: liveVisit.slug,
      timeZone: 'America/New_York',
      appointmentTypeKey: 'testing',
      appointmentTypeName: 'Hearing Eval',
    })

    // Deactivated appointmentType yields null type via shared liveAppointmentType helper
    const deadTypeRow = await workspaceStore.resolveLiveVisit(
      org.id,
      patientA.slug,
      visitWithDeadType.slug,
    )
    expect(deadTypeRow).toMatchObject({
      patientId: patientA.id,
      visitSlug: visitWithDeadType.slug,
      appointmentTypeKey: null,
      appointmentTypeName: null,
    })

    // Shared liveVisitWhere rejects deactivated visit, reassigned patient, and deactivated patient
    expect(
      await workspaceStore.resolveLiveVisit(org.id, patientA.slug, deactivatedVisit.slug),
    ).toBeNull()
    expect(await workspaceStore.resolveLiveVisit(org.id, patientB.slug, liveVisit.slug)).toBeNull()
    expect(
      await workspaceStore.resolveLiveVisit(org.id, deadPatient.slug, deadPatientVisit.slug),
    ).toBeNull()
  })
})
