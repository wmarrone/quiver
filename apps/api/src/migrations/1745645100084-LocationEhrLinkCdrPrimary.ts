import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * One EHR clinic may attach to several Locations. CDR facts follow the primary
 * link. Unique (org, ehr_system, ehr_id) is replaced by unique
 * (org, ehr_system, ehr_id, location_id) plus a STORED generated column that
 * allows only one primary per clinic id in an org.
 */
export class LocationEhrLinkCdrPrimary1745645100084 implements MigrationInterface {
  name = 'LocationEhrLinkCdrPrimary1745645100084'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location_ehr_link\`
        DROP INDEX \`UQ_location_ehr_link_org_ehr\`,
        ADD COLUMN \`is_cdr_primary\` tinyint(1) NOT NULL DEFAULT 1 AFTER \`deactivated_at\`,
        ADD COLUMN \`cdr_primary_ehr_id\` varchar(128)
          GENERATED ALWAYS AS (IF(\`is_cdr_primary\`, \`ehr_id\`, NULL)) STORED AFTER \`is_cdr_primary\`,
        ADD UNIQUE KEY \`UQ_location_ehr_link_org_ehr_location\`
          (\`org_id\`, \`ehr_system\`, \`ehr_id\`, \`location_id\`),
        ADD UNIQUE KEY \`UQ_location_ehr_link_org_ehr_primary\`
          (\`org_id\`, \`ehr_system\`, \`cdr_primary_ehr_id\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`location_ehr_link\`
        DROP INDEX \`UQ_location_ehr_link_org_ehr_primary\`,
        DROP INDEX \`UQ_location_ehr_link_org_ehr_location\`,
        DROP COLUMN \`cdr_primary_ehr_id\`,
        DROP COLUMN \`is_cdr_primary\`,
        ADD UNIQUE KEY \`UQ_location_ehr_link_org_ehr\` (\`org_id\`, \`ehr_system\`, \`ehr_id\`)
    `)
  }
}
