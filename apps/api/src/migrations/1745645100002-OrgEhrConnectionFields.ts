import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Practice org ↔ EHR instance binding (vendor system code + external practice id).
 * @see docs/identity-and-auth-operations.md §2.2
 */
export class OrgEhrConnectionFields1745645100003 implements MigrationInterface {
  name = 'OrgEhrConnectionFields1745645100003'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
        ADD COLUMN \`ehr_system\` tinyint unsigned NULL AFTER \`is_hipaa_ce\`,
        ADD COLUMN \`ehr_practice_id\` varchar(255) NULL AFTER \`ehr_system\`,
        ADD KEY \`IX_org_ehr_system\` (\`ehr_system\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
        DROP INDEX \`IX_org_ehr_system\`,
        DROP COLUMN \`ehr_practice_id\`,
        DROP COLUMN \`ehr_system\`
    `)
  }
}
