/**
 * @migration-phase: expand
 *
 * QVR-155: guest download history. No email column. Grant and run FKs are RESTRICT.
 * Prod runs this only through the release migration task.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class MarketingGuestDownloadHistory1745645100129 implements MigrationInterface {
  name = 'MarketingGuestDownloadHistory1745645100129'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_guest_download\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`list_id\` int NOT NULL,
        \`grant_id\` int NOT NULL,
        \`downloaded_at\` datetime(3) NOT NULL,
        \`mode\` varchar(8) NOT NULL,
        \`includes_earlier_items\` tinyint(1) NOT NULL,
        \`row_count\` int NOT NULL,
        PRIMARY KEY (\`id\`),
        KEY \`IX_mslgd_grant\` (\`grant_id\`),
        CONSTRAINT \`FK_mslgd_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslgd_list\` FOREIGN KEY (\`list_id\`) REFERENCES \`marketing_support_list\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslgd_grant\` FOREIGN KEY (\`grant_id\`)
          REFERENCES \`marketing_support_list_download_grant\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`marketing_support_list_guest_download_run\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`download_id\` int NOT NULL,
        \`run_id\` int NOT NULL,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_mslgdr_download_run\` (\`download_id\`, \`run_id\`),
        KEY \`IX_mslgdr_run\` (\`run_id\`),
        CONSTRAINT \`FK_mslgdr_download\` FOREIGN KEY (\`download_id\`)
          REFERENCES \`marketing_support_list_guest_download\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_mslgdr_run\` FOREIGN KEY (\`run_id\`)
          REFERENCES \`marketing_support_list_run\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_guest_download_run\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`marketing_support_list_guest_download\``)
  }
}
