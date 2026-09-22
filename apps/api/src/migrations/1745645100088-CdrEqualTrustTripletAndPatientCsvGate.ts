import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Expand-only. Triplet on the dual-written three; gate column unset (Phase 5 setter). */
export class CdrEqualTrustTripletAndPatientCsvGate1745645100088 implements MigrationInterface {
  name = 'CdrEqualTrustTripletAndPatientCsvGate1745645100088'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        ADD \`csv_source_updated_at\` datetime(3) NULL,
        ADD \`api_source_updated_at\` datetime(3) NULL,
        ADD \`shared_fields_source_updated_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        ADD \`csv_source_updated_at\` datetime(3) NULL,
        ADD \`api_source_updated_at\` datetime(3) NULL,
        ADD \`shared_fields_source_updated_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        ADD \`csv_source_updated_at\` datetime(3) NULL,
        ADD \`api_source_updated_at\` datetime(3) NULL,
        ADD \`shared_fields_source_updated_at\` datetime(3) NULL
    `)
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        ADD \`patient_csv_imported_at\` datetime(3) NULL
        COMMENT 'Set when a feed patient import applied ≥1 patient row. Header-only ok drop does not set it. File-level wait, not patients exist in CDR.'
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org_ehr_connection\`
        DROP COLUMN \`patient_csv_imported_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_line_item\`
        DROP COLUMN \`shared_fields_source_updated_at\`,
        DROP COLUMN \`api_source_updated_at\`,
        DROP COLUMN \`csv_source_updated_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_visit\`
        DROP COLUMN \`shared_fields_source_updated_at\`,
        DROP COLUMN \`api_source_updated_at\`,
        DROP COLUMN \`csv_source_updated_at\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        DROP COLUMN \`shared_fields_source_updated_at\`,
        DROP COLUMN \`api_source_updated_at\`,
        DROP COLUMN \`csv_source_updated_at\`
    `)
  }
}
