/**
 * Intra-org non-clinical access: membership.nonclinical_scope plus
 * user_operating_unit_grant for unit-scoped hats.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class UserOperatingUnitGrant1745645100067 implements MigrationInterface {
  name = 'UserOperatingUnitGrant1745645100067'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`user_org_membership\`
        ADD COLUMN \`nonclinical_scope\` tinyint unsigned NOT NULL DEFAULT 0 AFTER \`is_provider\`
    `)

    await queryRunner.query(`
      CREATE TABLE \`user_operating_unit_grant\` (
        \`user_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`operating_unit_id\` int NOT NULL,
        PRIMARY KEY (\`user_id\`, \`org_id\`, \`operating_unit_id\`),
        KEY \`IX_user_operating_unit_grant_org\` (\`org_id\`),
        KEY \`IX_user_operating_unit_grant_unit\` (\`operating_unit_id\`),
        CONSTRAINT \`FK_user_operating_unit_grant_user\` FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_user_operating_unit_grant_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_user_operating_unit_grant_unit\` FOREIGN KEY (\`operating_unit_id\`) REFERENCES \`operating_unit\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE \`user_operating_unit_grant\``)
    await queryRunner.query(`
      ALTER TABLE \`user_org_membership\`
        DROP COLUMN \`nonclinical_scope\`
    `)
  }
}
