/**
 * @migration-phase: expand
 *
 * QVR-155: nullable first-added run on a membership. ON DELETE RESTRICT.
 * Prod runs this only through the release migration task.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class MarketingMembershipFirstAddedRun1745645100127 implements MigrationInterface {
  name = 'MarketingMembershipFirstAddedRun1745645100127'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_membership\`
        ADD COLUMN \`first_added_run_id\` int NULL,
        ADD KEY \`IX_mslm_first_added_run\` (\`first_added_run_id\`),
        ADD CONSTRAINT \`FK_mslm_first_added_run\`
          FOREIGN KEY (\`first_added_run_id\`) REFERENCES \`marketing_support_list_run\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`marketing_support_list_membership\`
        DROP FOREIGN KEY \`FK_mslm_first_added_run\`,
        DROP INDEX \`IX_mslm_first_added_run\`,
        DROP COLUMN \`first_added_run_id\`
    `)
  }
}
