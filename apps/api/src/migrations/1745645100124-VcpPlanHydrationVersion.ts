import type { MigrationInterface, QueryRunner } from 'typeorm'

export class VcpPlanHydrationVersion1745645100124 implements MigrationInterface {
  name = 'VcpPlanHydrationVersion1745645100124'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`vcp_plan\`
        ADD COLUMN \`hydration_version\` smallint unsigned NOT NULL DEFAULT 0
          AFTER \`notes\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('ALTER TABLE `vcp_plan` DROP COLUMN `hydration_version`')
  }
}
