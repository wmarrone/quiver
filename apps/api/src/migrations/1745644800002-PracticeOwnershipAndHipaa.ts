import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * - Audiology / ENT practices: backfill `is_hipaa_ce = 1`.
 * - `org_relationship`: allow multiple historical rows per (source, target, context) when
 *   deactivated; enforce at most one *active* row per triple; at most one active owner per practice.
 */
export class PracticeOwnershipAndHipaa1745644800002 implements MigrationInterface {
  name = 'PracticeOwnershipAndHipaa1745644800002'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      UPDATE \`org\`
      SET \`is_hipaa_ce\` = 1
      WHERE \`type\` IN (2, 3) AND \`is_hipaa_ce\` = 0
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_relationship\` DROP INDEX \`UQ_org_rel_source_target_context\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_relationship\`
      ADD COLUMN \`active_flag\` tinyint unsigned GENERATED ALWAYS AS (
        CASE WHEN \`deactivated_at\` IS NULL THEN 1 END
      ) VIRTUAL
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_relationship\`
      ADD COLUMN \`owner_active_target\` int GENERATED ALWAYS AS (
        CASE WHEN \`context\` = 0 AND \`deactivated_at\` IS NULL THEN \`target_org_id\` END
      ) VIRTUAL
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_relationship\`
      ADD UNIQUE KEY \`UQ_org_rel_source_target_context_active\` (
        \`source_org_id\`,
        \`target_org_id\`,
        \`context\`,
        \`active_flag\`
      )
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_relationship\`
      ADD UNIQUE KEY \`UQ_org_rel_owner_active_target\` (\`owner_active_target\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_relationship\` DROP INDEX \`UQ_org_rel_owner_active_target\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_relationship\` DROP INDEX \`UQ_org_rel_source_target_context_active\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_relationship\` DROP COLUMN \`owner_active_target\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_relationship\` DROP COLUMN \`active_flag\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_relationship\`
      ADD UNIQUE KEY \`UQ_org_rel_source_target_context\` (\`source_org_id\`, \`target_org_id\`, \`context\`)
    `)
  }
}
