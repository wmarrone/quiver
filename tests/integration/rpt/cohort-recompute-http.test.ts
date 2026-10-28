import { expect, it, vi } from 'vitest'
import request from 'supertest'
import { generateSlug, orgUsesNonclinicalGrants } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CdrAppointmentType } from '../../../apps/api/src/entities/CdrAppointmentType'
import { OperatingUnit } from '../../../apps/api/src/entities/OperatingUnit'
import { ScheduledWorkItem } from '../../../apps/api/src/entities/ScheduledWorkItem'
import { setAuditContextModeForTests } from '../../../apps/api/src/middleware/auditContext'
import * as cohortLock from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import * as workQueue from '../../../apps/api/src/services/workQueue/scheduledWorkQueue'
import { describeDb } from '../setup'
import {
  COMPUTATION_VERSION,
  COMPLETED,
  INTENT,
  auditRows,
  asRecord,
  cohortWorkCount,
  detailsOf,
  installCohortRecomputeFixture,
  lockCount,
  memberCount,
  tick,
  workRow,
} from './cohortRecomputeFixture'

describeDb('QVR-84 cohort recompute HTTP and appointment-type audit', () => {
  const fx = installCohortRecomputeFixture()

  it('queues one org, refuses a second caller, and ignores body version', async () => {
    fx.http = fx.bareAgent
    const missingFeature = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(missingFeature.status).toBe(403)

    fx.http = fx.unitsAgent
    expect((await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})).status).toBe(403)
    fx.http = fx.noneAgent
    expect((await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})).status).toBe(403)

    const bearer = await request(fx.app)
      .post('/api/rpt/patient-cohorts/recompute')
      .set('Authorization', 'Bearer not-a-token')
      .send({})
    expect(bearer.status).toBe(401)
    expect(bearer.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(await memberCount(fx.org.id)).toBe(0)

    fx.http = fx.adminAgent
    const bodyVersion = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ definitionVersion: 999 })
    expect(bodyVersion.status).toBe(400)
    expect(await memberCount(fx.org.id)).toBe(0)
    expect(await cohortWorkCount(fx.org.id)).toBe(0)

    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-01', to: '2026-02', version: 'ignored' })
    expect(accepted.status).toBe(202)
    expect(typeof accepted.body.slug).toBe('string')
    expect(accepted.body.slug).toHaveLength(24)
    expect(await memberCount(fx.org.id)).toBe(0)
    const row = await workRow(accepted.body.slug as string)
    expect(row?.kind).toBe('rpt.patient_cohorts_recompute')
    const payload = asRecord(row?.payloadJson) as {
      newVersion: number
      oldVersion: number
      lockHolder: string
    }
    expect(payload.newVersion).toBe(COMPUTATION_VERSION)
    expect(payload.oldVersion).toBe(COMPUTATION_VERSION)
    const intents = await auditRows(INTENT, accepted.body.slug as string)
    expect(intents).toHaveLength(1)
    expect(intents[0]?.resourceType).toBe('rpt_org_monthly_cohort_materialized')
    expect(Number(intents[0]?.resourceId)).toBe(fx.org.id)
    expect(detailsOf(intents[0]!).lockHolder).toBeUndefined()

    const holderBeforeConflict = payload.lockHolder
    const conflict = await fx.otherAgent.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(conflict.status).toBe(409)
    expect(conflict.body.detail).toBe('A recompute is already running for this org.')
    expect(asRecord((await workRow(accepted.body.slug as string))?.payloadJson).lockHolder).toBe(
      holderBeforeConflict,
    )
    expect(await auditRows(INTENT, accepted.body.slug as string)).toHaveLength(1)

    const status = await fx.http.get(
      `/api/rpt/patient-cohorts/recomputes/${accepted.body.slug as string}`,
    )
    expect(status.status).toBe(200)
    expect(status.body.status).toBe('pending')
    expect(status.body.lockHolder).toBeUndefined()

    fx.http = fx.foreignAgent
    const foreignStatus = await fx.http.get(
      `/api/rpt/patient-cohorts/recomputes/${accepted.body.slug as string}`,
    )
    const foreignUnknown = await fx.http.get(
      `/api/rpt/patient-cohorts/recomputes/${generateSlug()}`,
    )
    expect(foreignStatus.status).toBe(404)
    expect(foreignStatus.body).toEqual(foreignUnknown.body)
    expect(foreignStatus.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(foreignStatus.body).not.toHaveProperty('monthsVisited')
    fx.http = fx.adminAgent
  })
  it('returns another org the same not-found body as an unknown slug', async () => {
    const accepted = await fx.adminAgent.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    await AppDataSource.query(
      `UPDATE scheduled_work_item
       SET status = 'succeeded', outcome = 'completed'
       WHERE slug = ? AND org_id = ?`,
      [slug, fx.org.id],
    )
    await AppDataSource.query(
      `INSERT INTO audit_log (
         actor_user_id, actor_org_id, effective_org_id, action, resource_type, resource_id, details, ip_address
       ) VALUES (NULL, ?, ?, ?, 'rpt_org_monthly_cohort_materialized', ?, ?, '127.0.0.1')`,
      [
        fx.org.id,
        fx.org.id,
        COMPLETED,
        fx.org.id,
        JSON.stringify({
          runSlug: slug,
          outcome: 'succeeded',
          monthsVisited: 4,
          rowsDeleted: 1,
          rowsInserted: 2,
        }),
      ],
    )

    const own = await fx.adminAgent.get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    expect(own.status).toBe(200)
    expect(own.body).toMatchObject({
      slug,
      status: 'succeeded',
      monthsVisited: 4,
      rowsDeleted: 1,
      rowsInserted: 2,
    })

    const foreignHit = await fx.foreignAgent.get(`/api/rpt/patient-cohorts/recomputes/${slug}`)
    const foreignUnknown = await fx.foreignAgent.get(
      `/api/rpt/patient-cohorts/recomputes/${generateSlug()}`,
    )
    expect(foreignHit.status).toBe(foreignUnknown.status)
    expect(foreignHit.status).toBe(404)
    expect(foreignHit.body).toEqual(foreignUnknown.body)
    expect(foreignHit.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(foreignHit.body).not.toHaveProperty('monthsVisited')

    const otherRun = await fx.adminAgent.get(
      `/api/rpt/patient-cohorts/recomputes/${generateSlug()}`,
    )
    const ownUnknown = await fx.adminAgent.get(
      `/api/rpt/patient-cohorts/recomputes/${generateSlug()}`,
    )
    expect(otherRun.status).toBe(404)
    expect(otherRun.body).toEqual(ownUnknown.body)
  })
  it('audits an appointment-type mapping before the write and refuses a narrow scope', async () => {
    expect(orgUsesNonclinicalGrants(fx.org.type)).toBe(true)
    const activeUnits = await AppDataSource.getRepository(OperatingUnit).count({
      where: { orgId: fx.org.id },
    })
    expect(activeUnits).toBeGreaterThan(0)

    fx.http = fx.unitsAgent
    const denied = await fx.http
      .patch(`/api/cdr/appointment-types/${fx.appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(denied.status).toBe(403)
    fx.http = fx.noneAgent
    expect(
      (
        await fx.http
          .patch(`/api/cdr/appointment-types/${fx.appointmentSlug}`)
          .send({ quiverAppointmentTypeKey: 'testing' })
      ).status,
    ).toBe(403)

    fx.http = fx.adminAgent
    setAuditContextModeForTests('missing')
    const missing = await fx.http
      .patch(`/api/cdr/appointment-types/${fx.appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(missing.status).toBe(500)
    expect(missing.headers['content-type']).toMatch(/application\/problem\+json/)
    const unchanged = await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({
      id: fx.appointmentId,
    })
    expect(unchanged.quiverAppointmentTypeKey).toBeNull()

    setAuditContextModeForTests('throwing')
    const thrown = await fx.http
      .patch(`/api/cdr/appointment-types/${fx.appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(thrown.status).toBe(500)
    expect(thrown.headers['content-type']).toMatch(/application\/problem\+json/)
    setAuditContextModeForTests('present')
    expect(
      (
        await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({
          id: fx.appointmentId,
        })
      ).quiverAppointmentTypeKey,
    ).toBeNull()

    const saved = await fx.http
      .patch(`/api/cdr/appointment-types/${fx.appointmentSlug}`)
      .send({ quiverAppointmentTypeKey: 'testing' })
    expect(saved.status).toBe(200)
    const rows = await auditRows('cdr_appointment_type.update')
    const match = rows.filter((row) => Number(row.resourceId) === fx.appointmentId)
    expect(match).toHaveLength(1)
    expect(detailsOf(match[0]!).typeSlug).toBe(fx.appointmentSlug)
    expect(
      (
        await AppDataSource.getRepository(CdrAppointmentType).findOneByOrFail({
          id: fx.appointmentId,
        })
      ).quiverAppointmentTypeKey,
    ).toBe('testing')
  })
  it('does not queue a recompute when the audit writer is missing or throws', async () => {
    fx.http = fx.adminAgent
    const before = await cohortWorkCount(fx.org.id)
    const membersBefore = await memberCount(fx.org.id)
    const acquire = vi.spyOn(cohortLock, 'acquireCohortRecomputeLock')
    setAuditContextModeForTests('missing')
    const missing = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(missing.status).toBe(500)
    expect(missing.headers['content-type']).toMatch(/application\/problem\+json/)
    expect(acquire).not.toHaveBeenCalled()
    expect(await lockCount(fx.org.id)).toBe(0)
    acquire.mockClear()
    setAuditContextModeForTests('throwing')
    const thrown = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(thrown.status).toBe(500)
    expect(thrown.headers['content-type']).toMatch(/application\/problem\+json/)
    setAuditContextModeForTests('present')
    expect(acquire).toHaveBeenCalled()
    expect(await lockCount(fx.org.id)).toBe(0)
    expect(await cohortWorkCount(fx.org.id)).toBe(before)
    expect(await memberCount(fx.org.id)).toBe(membersBefore)

    fx.http = fx.unitsAgent
    expect(
      (await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${generateSlug()}`)).status,
    ).toBe(403)
    fx.http = fx.noneAgent
    expect(
      (await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${generateSlug()}`)).status,
    ).toBe(403)
    const bearerGet = await request(fx.app)
      .get(`/api/rpt/patient-cohorts/recomputes/${generateSlug()}`)
      .set('Authorization', 'Bearer not-a-token')
    expect(bearerGet.status).toBe(401)
    expect(bearerGet.headers['content-type']).toMatch(/application\/problem\+json/)

    fx.http = fx.adminAgent
    const otherKind = new ScheduledWorkItem()
    otherKind.slug = generateSlug()
    otherKind.orgId = fx.org.id
    otherKind.kind = 'vcp.precompute'
    otherKind.payloadJson = {}
    otherKind.status = 'succeeded'
    otherKind.availableAt = new Date(fx.clock.getTime())
    otherKind.attempt = 0
    await AppDataSource.getRepository(ScheduledWorkItem).save(otherKind)
    const wrongKind = await fx.http.get(`/api/rpt/patient-cohorts/recomputes/${otherKind.slug}`)
    expect(wrongKind.status).toBe(404)
  })
  it('lets a different org acquire while this org holds the lock', async () => {
    const held = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(held.status).toBe(202)
    fx.http = fx.foreignAgent
    const other = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(other.status).toBe(202)
    const locks = (await AppDataSource.query(
      'SELECT org_id AS orgId FROM rpt_org_cohort_recompute_lock WHERE org_id IN (?, ?)',
      [fx.org.id, fx.foreignOrg.id],
    )) as Array<{ orgId: number }>
    expect(locks.map((row) => Number(row.orgId)).sort((a, b) => a - b)).toEqual(
      [fx.org.id, fx.foreignOrg.id].sort((a, b) => a - b),
    )
  })
  it('refuses a second post at minute 10 and still claims the same holder at minute 31', async () => {
    const accepted = await fx.http
      .post('/api/rpt/patient-cohorts/recompute')
      .send({ from: '2026-07', to: '2026-07' })
    expect(accepted.status).toBe(202)
    const slug = accepted.body.slug as string
    const holder = asRecord((await workRow(slug))?.payloadJson).lockHolder
    fx.clock = new Date(fx.clock.getTime() + 10 * 60 * 1000)
    const second = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(second.status).toBe(409)
    expect(await auditRows(INTENT, slug)).toHaveLength(1)
    expect(asRecord((await workRow(slug))?.payloadJson).lockHolder).toBe(holder)

    fx.clock = new Date(fx.clock.getTime() + 21 * 60 * 1000)
    await tick([fx.org.id])
    const finished = await workRow(slug)
    expect(finished?.status).toBe('succeeded')
    expect(asRecord(finished?.payloadJson).lockHolder).toBe(holder)
  })
  it('releases the lock and returns 500 when the work insert fails after the intent', async () => {
    const before = (await auditRows(COMPLETED)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    ).length
    vi.spyOn(workQueue, 'insertCohortRecomputeWork').mockRejectedValueOnce(new Error('insert down'))
    const response = await fx.http.post('/api/rpt/patient-cohorts/recompute').send({})
    expect(response.status).toBe(500)
    expect(await lockCount(fx.org.id)).toBe(0)
    const after = (await auditRows(COMPLETED)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    ).length
    expect(after).toBe(before + 1)
    const added = (await auditRows(COMPLETED)).filter(
      (row) => detailsOf(row).reason === 'enqueue_failed',
    )
    expect(detailsOf(added[added.length - 1]!).outcome).toBe('failed')
  })
})
