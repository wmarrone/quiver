/**
 * @migration-contract: location_ehr_link_contract
 * @migration-phase: contract
 * Drops inline EHR identity columns from `location` after harvest resolves
 * through `location_ehr_link`. Descriptive fields (email, phone_type,
 * ehr_updated_at / ehr_created_at as optional timestamps) remain.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export class LocationDropInlineEhrIdentity1745645100042 implements MigrationInterface {
  name = 'LocationDropInlineEhrIdentity1745645100042'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        DROP FOREIGN KEY \`FK_location_source_capture\`,
        DROP INDEX \`IX_location_org_source_capture\`,
        DROP INDEX \`UQ_location_org_ehr\`,
        DROP COLUMN \`source_capture_id\`,
        DROP COLUMN \`ehr_id\`,
        DROP COLUMN \`ehr_system\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD COLUMN \`ehr_system\` tinyint unsigned NULL AFTER \`org_id\`,
        ADD COLUMN \`ehr_id\` varchar(128) NULL AFTER \`ehr_system\`,
        ADD COLUMN \`source_capture_id\` bigint NULL AFTER \`ehr_id\`
    `)

    // Restore at most one link identity per location (first by id) so the unique
    // (org, ehr_system, ehr_id) constraint can be re-applied.
    await queryRunner.query(`
      UPDATE \`location\` l
      INNER JOIN \`location_ehr_link\` link ON link.\`location_id\` = l.\`id\`
      INNER JOIN (
        SELECT \`location_id\`, MIN(\`id\`) AS min_id
        FROM \`location_ehr_link\`
        GROUP BY \`location_id\`
      ) first_link ON first_link.\`location_id\` = link.\`location_id\`
        AND first_link.min_id = link.\`id\`
      SET
        l.\`ehr_system\` = link.\`ehr_system\`,
        l.\`ehr_id\` = link.\`ehr_id\`,
        l.\`source_capture_id\` = link.\`source_capture_id\`
    `)

    await queryRunner.query(`
      ALTER TABLE \`location\`
        ADD UNIQUE KEY \`UQ_location_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`),
        ADD KEY \`IX_location_org_source_capture\` (\`org_id\`, \`source_capture_id\`),
        ADD CONSTRAINT \`FK_location_source_capture\` FOREIGN KEY (\`source_capture_id\`) REFERENCES \`cdr_source_capture\` (\`id\`) ON DELETE RESTRICT ON UPDATE CASCADE
    `)
  }
}
