import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: expand
 *
 * Noah ES certification follow-up. Lifecycle columns and tombstones are
 * expand-only. `event_at` is created with the new tombstone table. The
 * locator index is an online secondary index on MySQL 8.
 */
export class NoahEsCertFollowup1745645100115 implements MigrationInterface {
  name = 'NoahEsCertFollowup1745645100115'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        ADD COLUMN \`noah_deleted_at\` datetime(3) NULL,
        ADD COLUMN \`noah_merged_into_patient_id\` int NULL,
        ADD KEY \`IX_cdr_patient_org_noah_deleted\` (\`org_id\`, \`noah_deleted_at\`),
        ADD KEY \`IX_cdr_patient_noah_merged_into\` (\`noah_merged_into_patient_id\`),
        ADD CONSTRAINT \`FK_cdr_patient_noah_merged_into\`
          FOREIGN KEY (\`noah_merged_into_patient_id\`) REFERENCES \`cdr_patient\` (\`id\`)
          ON DELETE RESTRICT
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_action_locator\`
        ADD COLUMN \`removed_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_action_locator\`
        ADD KEY \`IX_noah_es_action_locator_org_removed\` (\`org_id\`, \`removed_at\`),
        ALGORITHM=INPLACE, LOCK=NONE
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_event\`
        ADD COLUMN \`transmission_at\` datetime(3) NULL,
        ADD COLUMN \`merge_survivor_guid\` varchar(36) NULL,
        ADD COLUMN \`reference_ids_json\` text NULL
    `)
    await queryRunner.query(`
      CREATE TABLE \`noah_es_guid_tombstone\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`noah_guid\` varchar(36) NOT NULL,
        \`kind\` varchar(16) NOT NULL,
        \`merged_into_guid\` varchar(36) NULL,
        \`patient_id\` int NULL,
        \`transmission_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`event_at\` datetime(3) GENERATED ALWAYS AS (COALESCE(\`transmission_at\`, \`created_at\`)) STORED,
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_guid_tombstone_org_guid\` (\`org_id\`, \`noah_guid\`),
        KEY \`IX_noah_es_guid_tombstone_merged_into\` (\`org_id\`, \`merged_into_guid\`),
        KEY \`IX_noah_es_guid_tombstone_org_kind_event\` (\`org_id\`, \`kind\`, \`event_at\`, \`id\`),
        KEY \`IX_noah_es_guid_tombstone_patient\` (\`org_id\`, \`patient_id\`, \`kind\`),
        CONSTRAINT \`FK_noah_es_guid_tombstone_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT,
        CONSTRAINT \`FK_noah_es_guid_tombstone_patient\`
          FOREIGN KEY (\`patient_id\`) REFERENCES \`cdr_patient\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      CREATE TABLE \`noah_es_action_tombstone\` (
        \`id\` bigint NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`action_id\` varchar(128) NOT NULL,
        \`transmission_at\` datetime(3) NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_noah_es_action_tombstone_org_action\` (\`org_id\`, \`action_id\`),
        CONSTRAINT \`FK_noah_es_action_tombstone_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`
      ALTER TABLE \`audit_log\` MODIFY \`resource_id\` int NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`audit_log\` MODIFY \`resource_id\` int NOT NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_guid_tombstone\` DROP FOREIGN KEY \`FK_noah_es_guid_tombstone_patient\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_guid_tombstone\` DROP FOREIGN KEY \`FK_noah_es_guid_tombstone_org\`
    `)
    await queryRunner.query(`DROP TABLE \`noah_es_action_tombstone\``)
    await queryRunner.query(`DROP TABLE \`noah_es_guid_tombstone\``)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\` DROP FOREIGN KEY \`FK_cdr_patient_noah_merged_into\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        DROP INDEX \`IX_cdr_patient_noah_merged_into\`,
        DROP INDEX \`IX_cdr_patient_org_noah_deleted\`,
        DROP COLUMN \`noah_merged_into_patient_id\`,
        DROP COLUMN \`noah_deleted_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_action_locator\` DROP INDEX \`IX_noah_es_action_locator_org_removed\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_action_locator\` DROP COLUMN \`removed_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`noah_es_event\`
        DROP COLUMN \`reference_ids_json\`,
        DROP COLUMN \`merge_survivor_guid\`,
        DROP COLUMN \`transmission_at\`
    `)
  }
}
