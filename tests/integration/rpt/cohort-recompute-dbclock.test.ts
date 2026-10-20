import { afterEach, beforeAll, expect, it } from 'vitest'
import { generateSlug, ORG_TYPE_BY_KEY } from '@quiver/types'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { AuditLog } from '../../../apps/api/src/entities/AuditLog'
import { Org } from '../../../apps/api/src/entities/Org'
import {
  COHORT_RECOMPUTE_RUNNING_TTL_MS,
  setCohortRecomputeClockForTests,
} from '../../../apps/api/src/services/rpt/cohortRecomputeClock'
import {
  acquireCohortRecomputeLock,
  assertCohortFence,
  CohortFenceLostError,
  renewCohortRecomputeLock,
} from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { readCohortCompletion } from '../../../apps/api/src/services/rpt/cohortRecomputeRun'
import { describeDb } from '../setup'

const practiceType = ORG_TYPE_BY_KEY.get('aud_practice')!.code

async function makeOrg(name: string): Promise<Org> {
  const org = new Org()
  org.name = name
  org.type = practiceType
  org.isHipaaCe = true
  org.deactivatedAt = null
  return AppDataSource.getRepository(Org).save(org)
}

async function minutesUntilExpiry(orgId: number): Promise<number> {
  const rows = (await AppDataSource.query(
    `SELECT TIMESTAMPDIFF(MINUTE, acquired_at, expires_at) AS minutes
     FROM rpt_org_cohort_recompute_lock WHERE org_id = ?`,
    [orgId],
  )) as Array<{ minutes: number | string }>
  return Number(rows[0]?.minutes)
}

describeDb('QVR-84 cohort recompute database clock', () => {
  let orgA: Org
  let orgB: Org

  beforeAll(async () => {
    orgA = await makeOrg(`Clock ${generateSlug()}`)
    orgB = await makeOrg(`Clock other ${generateSlug()}`)
  })

  afterEach(() => {
    setCohortRecomputeClockForTests(null)
  })

  it('stores 45 minutes pending and 5 minutes after renew on the database clock', async () => {
    setCohortRecomputeClockForTests(null)
    const holder = generateSlug()
    expect(await acquireCohortRecomputeLock(AppDataSource, orgA.id, holder)).toBe(true)
    expect(await minutesUntilExpiry(orgA.id)).toBe(45)

    expect(
      await renewCohortRecomputeLock(
        AppDataSource,
        orgA.id,
        holder,
        COHORT_RECOMPUTE_RUNNING_TTL_MS,
      ),
    ).toBe(true)
    expect(await minutesUntilExpiry(orgA.id)).toBe(5)

    await AppDataSource.query(
      `UPDATE rpt_org_cohort_recompute_lock
       SET expires_at = DATE_SUB(NOW(3), INTERVAL 1 MINUTE)
       WHERE org_id = ?`,
      [orgA.id],
    )
    await expect(
      assertCohortFence(AppDataSource.query.bind(AppDataSource), orgA.id, holder),
    ).rejects.toBeInstanceOf(CohortFenceLostError)
  })

  it('does not read another org completion that reuses the run slug', async () => {
    const runSlug = generateSlug()
    const repo = AppDataSource.getRepository(AuditLog)
    await repo.save(
      repo.create({
        actorUserId: null,
        actorOrgId: orgA.id,
        effectiveOrgId: orgA.id,
        actingAsUserId: null,
        action: 'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED',
        resourceType: 'rpt_org_monthly_cohort_materialized',
        resourceId: orgA.id,
        details: {
          runSlug,
          outcome: 'succeeded',
          monthsVisited: 1,
          rowsDeleted: 0,
          rowsInserted: 2,
        },
        ipAddress: '127.0.0.1',
      }),
    )
    await repo.save(
      repo.create({
        actorUserId: null,
        actorOrgId: orgB.id,
        effectiveOrgId: orgB.id,
        actingAsUserId: null,
        action: 'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED',
        resourceType: 'rpt_org_monthly_cohort_materialized',
        resourceId: orgB.id,
        details: {
          runSlug,
          outcome: 'succeeded',
          monthsVisited: 9,
          rowsDeleted: 9,
          rowsInserted: 9,
        },
        ipAddress: '127.0.0.1',
      }),
    )

    const own = await readCohortCompletion(AppDataSource, orgA.id, runSlug)
    expect(own).toMatchObject({ outcome: 'succeeded', monthsVisited: 1, rowsInserted: 2 })
    const missing = await readCohortCompletion(AppDataSource, orgA.id, generateSlug())
    expect(missing).toBeNull()

    const explained = (await AppDataSource.query(
      `EXPLAIN SELECT details FROM audit_log
       WHERE resource_type = ?
         AND resource_id = ?
         AND action = ?
         AND JSON_UNQUOTE(JSON_EXTRACT(details, '$.runSlug')) = ?
       LIMIT 1`,
      [
        'rpt_org_monthly_cohort_materialized',
        orgA.id,
        'RPT_PATIENT_COHORTS_RECOMPUTE_COMPLETED',
        runSlug,
      ],
    )) as Array<Record<string, unknown>>
    const plan = explained[0] ?? {}
    expect(String(plan.key ?? plan.Key)).toBe('IX_audit_resource_type_id_created')
  })
})
