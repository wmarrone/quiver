import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Index-backed `ehrId` sort for Clinical Review patient list (OFFSET paging).
 * `UQ_cdr_patient_org_ehr` is `(org_id, ehr_system, ehr_id)` — ehr_system sits
 * in the middle, so `WHERE org_id = ? ORDER BY ehr_id` cannot use it.
 */
export class CdrPatientOrgEhrIdIndex1745645100079 implements MigrationInterface {
  name = 'CdrPatientOrgEhrIdIndex1745645100079'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_patient_org_ehr_id\`
      ON \`cdr_patient\` (\`org_id\`, \`ehr_id\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_cdr_patient_org_ehr_id\` ON \`cdr_patient\``)
  }
}
