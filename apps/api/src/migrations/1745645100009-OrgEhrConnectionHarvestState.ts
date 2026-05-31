import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Per-org harvest cursor state (JSON) for windowed appointment harvest and future kinds.
 */
export class OrgEhrConnectionHarvestState1745645100009 implements MigrationInterface {
  name = 'OrgEhrConnectionHarvestState1745645100009'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      ADD COLUMN \`harvest_state\` json NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      DROP COLUMN \`harvest_state\`
    `)
  }
}
