import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Practice metadata catalogs (Phase 3): tags, managed-care plans, referral sources,
 * plus `org_ehr_connection.metadata_hydrated_at`.
 */
export class CdrMetadataReferenceTables1745645100083 implements MigrationInterface {
  name = 'CdrMetadataReferenceTables1745645100083'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`cdr_tag\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NOT NULL,
        \`color\` varchar(32) NULL,
        \`tooltip\` varchar(512) NULL,
        \`tag_type\` varchar(64) NULL,
        \`verified\` tinyint(1) NOT NULL DEFAULT 0,
        \`ehr_updated_at\` datetime(3) NULL,
        \`ehr_created_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_tag_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_tag_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_tag_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_tag_org_ehr_name\` (\`org_id\`, \`ehr_system\`, \`name\`),
        CONSTRAINT \`FK_cdr_tag_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_tag_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_managed_care_plan\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NOT NULL,
        \`managed_care_provider_ehr_id\` varchar(128) NULL,
        \`managed_care_provider_name\` varchar(255) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`ehr_created_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_managed_care_plan_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_managed_care_plan_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_managed_care_plan_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_managed_care_plan_org_ehr_name\` (\`org_id\`, \`ehr_system\`, \`name\`),
        CONSTRAINT \`FK_cdr_managed_care_plan_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_managed_care_plan_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      CREATE TABLE \`cdr_referral_source\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`slug\` varchar(24) NOT NULL,
        \`source_capture_id\` bigint NOT NULL,
        \`ehr_system\` tinyint unsigned NULL,
        \`ehr_id\` varchar(128) NULL,
        \`name\` varchar(255) NOT NULL,
        \`parent_ehr_id\` varchar(128) NULL,
        \`ehr_updated_at\` datetime(3) NULL,
        \`ehr_created_at\` datetime(3) NULL,
        \`deactivated_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_cdr_referral_source_slug\` (\`slug\`),
        UNIQUE KEY \`UQ_cdr_referral_source_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        KEY \`IX_cdr_referral_source_org_deactivated\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_cdr_referral_source_org_ehr_name\` (\`org_id\`, \`ehr_system\`, \`name\`),
        CONSTRAINT \`FK_cdr_referral_source_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE,
        CONSTRAINT \`FK_cdr_referral_source_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD COLUMN \`metadata_hydrated_at\` datetime(3) NULL
        AFTER \`pending_full_resync_at\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        DROP COLUMN \`metadata_hydrated_at\`
    `)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_referral_source\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_managed_care_plan\``)
    await queryRunner.query(`DROP TABLE IF EXISTS \`cdr_tag\``)
  }
}
