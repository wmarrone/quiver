import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OrgEhrConnectionPendingFullResync1745645100080 implements MigrationInterface {
  name = 'OrgEhrConnectionPendingFullResync1745645100080'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      ADD COLUMN \`pending_full_resync_at\` datetime(3) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      DROP COLUMN \`pending_full_resync_at\`
    `)
  }
}
