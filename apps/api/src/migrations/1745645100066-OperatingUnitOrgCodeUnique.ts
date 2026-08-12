/**
 * @migration-contract: operating_unit_org_code_unique
 * Adds UNIQUE (org_id, code) so import/code lookup is deterministic.
 * MySQL permits multiple NULLs under a unique key.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OperatingUnitOrgCodeUnique1745645100066 implements MigrationInterface {
  name = 'OperatingUnitOrgCodeUnique1745645100066'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`operating_unit\`
        ADD UNIQUE KEY \`UQ_operating_unit_org_code\` (\`org_id\`, \`code\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`operating_unit\`
        DROP INDEX \`UQ_operating_unit_org_code\`
    `)
  }
}
