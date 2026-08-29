import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Index-backed default sort for Clinical Review patient list (OFFSET paging).
 * R0: deep OFFSET is acceptable only when the sort is index-ordered.
 */
export class CdrPatientOrgFamilyGivenIndex1745645100078 implements MigrationInterface {
  name = 'CdrPatientOrgFamilyGivenIndex1745645100078'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_cdr_patient_org_family_given\`
      ON \`cdr_patient\` (\`org_id\`, \`family_name\`, \`given_name\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX \`IX_cdr_patient_org_family_given\` ON \`cdr_patient\``)
  }
}
