import { afterAll, expect, it, vi } from 'vitest'
import { DEFINITION_VERSION } from '@quiver/definitions'
import { generateSlug } from '@quiver/types'
import type { QueryRunner } from 'typeorm'
import { AppDataSource } from '../../../apps/api/src/db/data-source'
import { CohortDefinitionVersion1745645100118 } from '../../../apps/api/src/migrations/1745645100118-CohortDefinitionVersion'
import { ScheduledWorkActingAs1745645100120 } from '../../../apps/api/src/migrations/1745645100120-ScheduledWorkActingAs'
import {
  acquireCohortRecomputeLock,
  releaseCohortRecomputeLock,
} from '../../../apps/api/src/services/rpt/cohortRecomputeLock'
import { PLANNER_SNAPSHOT_COMPUTATION_VERSION } from '../../../apps/api/src/services/vcp/vcpPlannerMetricSnapshot'
import { precomputeAllOrgs } from '../../../apps/api/src/services/vcp/precomputeVcpPlanner'
import type * as vcpPatientCohortQueries from '../../../apps/api/src/services/vcp/vcpPatientCohortQueries'
import {
  materializeOrgMonth,
  queryVcpPlannerPatientCohortFacts,
} from '../../../apps/api/src/services/vcp/vcpPlannerPatientCohortFacts'
import { trailingMonthWindow } from '../../../apps/api/src/services/vcp/vcpTrailingWindow'
import { describeDb } from '../setup'
import { COMPLETED, INTENT, detailsOf, makeOrg } from './cohortRecomputeFixture'

vi.mock('@quiver/definitions', async () => {
  const actual = await import('../../../packages/definitions/src/index.ts')
  return { ...actual, DEFINITION_VERSION: 2 }
})

vi.mock('../../../apps/api/src/services/vcp/vcpPatientCohortQueries', async (importOriginal) => {
  const actual = await importOriginal<typeof vcpPatientCohortQueries>()
  return {
    ...actual,
    queryPatientCohortMembershipForMonth: async () => ({
      newPatientMembers: [{ patientId: 424242, testDate: '2026-06-02', locationId: 0 }],
      repurchaseMembers: [],
    }),
  }
})

const asOf = new Date('2026-06-15T18:00:00.000Z')
const storedPatientId = 111001
const orgsToDelete: number[] = []

const PROBE_TABLES = [
  'rpt_org_monthly_cohort_member',
  'rpt_org_monthly_cohort_materialized',
  'rpt_org_planner_metric_snapshot',
  'scheduled_work_item',
] as const

/**
 * Up/down/up runs against scratch tables in the test database. The migration
 * class keeps its real table names; this redirects only those identifiers.
 * Dropping the live column races the other integration files.
 */
async function withMigrationProbe(
  createTables: readonly string[],
  body: (queryRunner: QueryRunner) => Promise<void>,
): Promise<void> {
  const queryRunner = AppDataSource.createQueryRunner()
  await queryRunner.connect()
  const current = (await queryRunner.query(`SELECT DATABASE() AS db`)) as Array<{ db: string }>
  const appDb = current[0]?.db
  if (appDb == null || !/test|integration/i.test(appDb)) {
    await queryRunner.release()
    throw new Error('refusing a migration probe outside a test database')
  }
  const suffix = generateSlug()
  const probeName = (table: string) => `mig_${suffix}_${table}`
  const created = PROBE_TABLES.map((table) => probeName(table))
  const run = queryRunner.query.bind(queryRunner)
  queryRunner.query = (sql: string, parameters?: unknown[]) => {
    let next = sql
    for (const table of PROBE_TABLES) {
      next = next.replaceAll(`\`${table}\``, `\`${probeName(table)}\``)
    }
    return run(next, parameters)
  }
  try {
    for (const sql of createTables) {
      await run(sql.replaceAll('__PROBE__', suffix))
    }
    await body(queryRunner)
  } finally {
    for (const table of created) {
      await run(`DROP TABLE IF EXISTS \`${table}\``)
    }
    await queryRunner.release()
  }
}

async function auditsFor(action: string, orgId: number): Promise<Array<Record<string, unknown>>> {
  return (await AppDataSource.query(
    `SELECT details FROM audit_log WHERE action = ? AND effective_org_id = ?`,
    [action, orgId],
  )) as Array<Record<string, unknown>>
}

describeDb('definition version on cohort rows', () => {
  afterAll(async () => {
    if (!AppDataSource.isInitialized || orgsToDelete.length === 0) return
    const ids = orgsToDelete
    for (const table of [
      'rpt_org_planner_metric_snapshot',
      'rpt_org_location_monthly_kpi_snapshot',
      'rpt_location_monthly_hours',
      'rpt_org_monthly_cohort_member',
      'rpt_org_monthly_cohort_materialized',
      'rpt_org_cohort_recompute_lock',
      'scheduled_work_item',
    ]) {
      await AppDataSource.query(`DELETE FROM ${table} WHERE org_id IN (?)`, [ids])
    }
    await AppDataSource.query(`DELETE FROM audit_log WHERE effective_org_id IN (?)`, [ids])
    await AppDataSource.query(`DELETE FROM org WHERE id IN (?)`, [ids])
  })

  it('migrates definition_version up, down, and up without changing patient_id', async () => {
    const migration = new CohortDefinitionVersion1745645100118()
    await withMigrationProbe(
      [
        `
        CREATE TABLE \`mig___PROBE___rpt_org_monthly_cohort_member\` (
          patient_id int NOT NULL,
          definition_version int NULL
        )
        `,
        `CREATE TABLE \`mig___PROBE___rpt_org_monthly_cohort_materialized\` (id int NOT NULL, definition_version int NULL)`,
        `CREATE TABLE \`mig___PROBE___rpt_org_planner_metric_snapshot\` (id int NOT NULL, definition_version int NULL)`,
      ],
      async (queryRunner) => {
        await migration.down(queryRunner)
        await queryRunner.query(
          `INSERT INTO \`rpt_org_monthly_cohort_member\` (patient_id) VALUES (?)`,
          [storedPatientId],
        )
        await migration.up(queryRunner)
        await migration.down(queryRunner)
        await migration.up(queryRunner)
        const rows = (await queryRunner.query(
          `
          SELECT patient_id AS patientId, definition_version AS definitionVersion
          FROM \`rpt_org_monthly_cohort_member\`
          `,
        )) as Array<{ patientId: number; definitionVersion: number | null }>
        expect(rows).toEqual([{ patientId: storedPatientId, definitionVersion: null }])
      },
    )
  })

  it('migrates acting_as_user_id up, down, and up without changing the work slug', async () => {
    const slug = generateSlug()
    const migration = new ScheduledWorkActingAs1745645100120()
    await withMigrationProbe(
      [
        `
        CREATE TABLE \`mig___PROBE___scheduled_work_item\` (
          slug varchar(32) NOT NULL,
          acting_as_user_id int NULL
        )
        `,
      ],
      async (queryRunner) => {
        await migration.down(queryRunner)
        await queryRunner.query(`INSERT INTO \`scheduled_work_item\` (slug) VALUES (?)`, [slug])
        await migration.up(queryRunner)
        await migration.down(queryRunner)
        await migration.up(queryRunner)
        const rows = (await queryRunner.query(
          `SELECT slug, acting_as_user_id AS actingAsUserId FROM \`scheduled_work_item\``,
        )) as Array<{ slug: string; actingAsUserId: number | null }>
        expect(rows).toEqual([{ slug, actingAsUserId: null }])
      },
    )
  })

  it('stamps the deployed definition version on member and watermark rows', async () => {
    expect(DEFINITION_VERSION).toBe(2)
    const org = await makeOrg(`stamp-${generateSlug()}`, false)
    orgsToDelete.push(org.id)
    const holder = `stamp-${generateSlug()}`
    expect(await acquireCohortRecomputeLock(AppDataSource, org.id, holder)).toBe(true)
    try {
      await materializeOrgMonth(AppDataSource, org.id, 2026, 6, { fence: { holder } })
    } finally {
      await releaseCohortRecomputeLock(AppDataSource, org.id, holder)
    }
    const members = (await AppDataSource.query(
      `SELECT patient_id AS patientId, definition_version AS definitionVersion
       FROM rpt_org_monthly_cohort_member WHERE org_id = ?`,
      [org.id],
    )) as Array<{ patientId: number; definitionVersion: number | null }>
    const watermarks = (await AppDataSource.query(
      `SELECT definition_version AS definitionVersion
       FROM rpt_org_monthly_cohort_materialized WHERE org_id = ?`,
      [org.id],
    )) as Array<{ definitionVersion: number | null }>
    expect(members).toEqual([{ patientId: 424242, definitionVersion: DEFINITION_VERSION }])
    expect(watermarks.every((row) => row.definitionVersion === DEFINITION_VERSION)).toBe(true)
    expect(watermarks.length).toBeGreaterThan(0)
  })

  it('returns the stored cohort figure and does not rewrite a version-1 row', async () => {
    const org = await makeOrg(`read-${generateSlug()}`, false)
    orgsToDelete.push(org.id)
    const window = trailingMonthWindow('T3', asOf)
    await AppDataSource.query(
      `
      INSERT INTO rpt_org_monthly_cohort_member
        (org_id, location_id, year, month, cohort_type, patient_id, test_date, computed_at, definition_version)
      VALUES (?, 0, 2026, 5, 'new_patient', ?, '2026-05-02', NOW(3), 1)
      `,
      [org.id, storedPatientId],
    )
    await AppDataSource.query(
      `
      INSERT INTO rpt_org_monthly_cohort_materialized
        (org_id, year, month, computed_at, definition_version)
      VALUES (?, 2026, 5, NOW(3), 1)
      `,
      [org.id],
    )
    const facts = await queryVcpPlannerPatientCohortFacts(AppDataSource, {
      orgIds: [org.id],
      window,
    })
    const after = (await AppDataSource.query(
      `
      SELECT patient_id AS patientId, definition_version AS definitionVersion
      FROM rpt_org_monthly_cohort_member WHERE org_id = ?
      `,
      [org.id],
    )) as Array<{ patientId: number; definitionVersion: number | null }>
    expect(facts.newPatientCount).toBe(1)
    expect(after).toEqual([{ patientId: storedPatientId, definitionVersion: 1 }])
    const audits = (await AppDataSource.query(
      `SELECT id FROM audit_log WHERE effective_org_id = ?`,
      [org.id],
    )) as unknown[]
    expect(audits).toHaveLength(0)
  })

  it('nightly precompute rewrites two orgs onto the deployed version', async () => {
    const first = await makeOrg(`night-a-${generateSlug()}`, false)
    const second = await makeOrg(`night-b-${generateSlug()}`, false)
    orgsToDelete.push(first.id, second.id)
    for (const orgId of [first.id, second.id]) {
      await AppDataSource.query(
        `
        INSERT INTO rpt_org_monthly_cohort_member
          (org_id, location_id, year, month, cohort_type, patient_id, test_date, computed_at, definition_version)
        VALUES (?, 0, 2026, 6, 'new_patient', ?, '2026-06-02', NOW(3), 1)
        `,
        [orgId, storedPatientId],
      )
    }
    const result = await precomputeAllOrgs(AppDataSource, {
      orgIds: [first.id, second.id],
      asOf,
    })
    expect(result.orgIds.map(Number).sort((a, b) => a - b)).toEqual(
      [first.id, second.id].sort((a, b) => a - b),
    )
    for (const org of [first, second]) {
      const versions = (await AppDataSource.query(
        `SELECT DISTINCT definition_version AS definitionVersion
         FROM rpt_org_monthly_cohort_member WHERE org_id = ?`,
        [org.id],
      )) as Array<{ definitionVersion: number | null }>
      expect(versions).toEqual([{ definitionVersion: 2 }])
      const snapshots = (await AppDataSource.query(
        `SELECT DISTINCT computation_version AS computationVersion, definition_version AS definitionVersion
         FROM rpt_org_planner_metric_snapshot WHERE org_id = ?`,
        [org.id],
      )) as Array<{ computationVersion: number; definitionVersion: number | null }>
      expect(snapshots.length).toBeGreaterThan(0)
      expect(
        snapshots.every(
          (row) =>
            row.computationVersion === PLANNER_SNAPSHOT_COMPUTATION_VERSION &&
            row.definitionVersion === 2,
        ),
      ).toBe(true)
      const intents = await auditsFor(INTENT, org.id)
      expect(intents.length).toBeGreaterThan(0)
      const completions = await auditsFor(COMPLETED, org.id)
      expect(completions.length).toBeGreaterThan(0)
      expect(detailsOf(intents[0]!)).toMatchObject({
        oldVersion: 1,
        newVersion: 2,
        start: 'scheduled',
      })
      expect(String(detailsOf(intents[0]!).systemActor)).toMatch(/^vcp-nightly:/)
      expect(detailsOf(completions[0]!)).toMatchObject({ oldVersion: 1, newVersion: 2 })
      expect(typeof detailsOf(completions[0]!).snapshotRows).toBe('number')
    }
  }, 180_000)

  it('writes no snapshot for an org whose cohort lock is held', async () => {
    const locked = await makeOrg(`lock-a-${generateSlug()}`, false)
    const open = await makeOrg(`lock-b-${generateSlug()}`, false)
    orgsToDelete.push(locked.id, open.id)
    const holder = `held-${generateSlug()}`
    expect(await acquireCohortRecomputeLock(AppDataSource, locked.id, holder)).toBe(true)
    try {
      await precomputeAllOrgs(AppDataSource, { orgIds: [locked.id, open.id], asOf })
      const lockedSnapshots = (await AppDataSource.query(
        `SELECT id FROM rpt_org_planner_metric_snapshot WHERE org_id = ?`,
        [locked.id],
      )) as unknown[]
      const openSnapshots = (await AppDataSource.query(
        `SELECT id FROM rpt_org_planner_metric_snapshot WHERE org_id = ?`,
        [open.id],
      )) as unknown[]
      expect(lockedSnapshots).toHaveLength(0)
      expect(openSnapshots.length).toBeGreaterThan(0)
    } finally {
      await releaseCohortRecomputeLock(AppDataSource, locked.id, holder)
    }
  }, 180_000)
})
