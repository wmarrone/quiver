import type { MigrationInterface, QueryRunner } from 'typeorm'

export class DocumentUploadPin1745645100135 implements MigrationInterface {
  name = 'DocumentUploadPin1745645100135'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`document\`
        ADD COLUMN \`uploaded_via_grant_id\` int NULL,
        ADD COLUMN \`storage_version_id\` varchar(1024) NULL,
        ADD COLUMN \`etag\` varchar(255) NULL,
        ADD COLUMN \`confirmed_at\` datetime(3) NULL,
        ADD COLUMN \`version_swept_at\` datetime(3) NULL,
        ADD CONSTRAINT \`FK_document_uploaded_via_grant\`
          FOREIGN KEY (\`uploaded_via_grant_id\`) REFERENCES \`assistant_oauth_grant\` (\`id\`)
          ON DELETE SET NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`document\`
        DROP FOREIGN KEY \`FK_document_uploaded_via_grant\`,
        DROP COLUMN \`version_swept_at\`,
        DROP COLUMN \`confirmed_at\`,
        DROP COLUMN \`etag\`,
        DROP COLUMN \`storage_version_id\`,
        DROP COLUMN \`uploaded_via_grant_id\`
    `)
  }
}
