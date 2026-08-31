/**
 * @migration-phase: contract
 * @migration-contract: adr-0008-per-practice-parallel-ingest
 *
 * Per-org ingest leases + millisecond acquire latch. Drops the single-row
 * global harvest lock (`cdr_scheduled_harvest_lock`) that starved other
 * practices during a long walk. The singleton cannot hold per-org rows
 * (tinyint PK always 1); reuse would keep the starvation bug. No live
 * scheduled tick should hold that row across this deploy — EventBridge
 * tasks exit after each fire.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'
export class CdrOrgIngestLease1745645100081 implements MigrationInterface {
  name = 'CdrOrgIngestLease1745645100081'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_org_ingest_lease\` (
        \`org_id\` int NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`class\` varchar(16) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`org_id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_ingest_acquire_latch\` (
        \`id\` tinyint NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`cdr_ingest_acquire_latch\` (\`id\`) VALUES (1)
    `)

    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_scheduled_harvest_lock\``)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_org_ingest_lease\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_ingest_acquire_latch\``)
    await queryRunner.query(`
      CREATE TABLE \`cdr_scheduled_harvest_lock\` (
        \`id\` tinyint NOT NULL,
        \`holder\` varchar(128) NOT NULL,
        \`acquired_at\` datetime(3) NOT NULL,
        \`expires_at\` datetime(3) NOT NULL,
        PRIMARY KEY (\`id\`)
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }
}
