import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OrgEhrConnectionPendingFileImport1745645100094 implements MigrationInterface {
  name = 'OrgEhrConnectionPendingFileImport1745645100094'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      ADD COLUMN \`pending_file_import_at\` datetime(3) NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
      DROP COLUMN \`pending_file_import_at\`
    `)
  }
}
