import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Operator tenant entry for FEAT-50 Increment-001.
 * `claimed_tenant_id` is the in-flight claim before HIMSA accepts a tenant.
 */
export class NoahEsTenantEntry1745645100108 implements MigrationInterface {
  name = 'NoahEsTenantEntry1745645100108'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`claimed_tenant_id\` varchar(36) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`claimed_tenant_id\`
    `)
  }
}
