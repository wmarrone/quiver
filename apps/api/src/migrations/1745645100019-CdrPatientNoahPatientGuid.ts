import type { MigrationInterface, QueryRunner } from 'typeorm'

/** Add Noah ES patient GUID for KB import matching and noah-sessions hydration. */
export class CdrPatientNoahPatientGuid1745645100019 implements MigrationInterface {
  name = 'CdrPatientNoahPatientGuid1745645100019'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\`
        ADD COLUMN \`noah_patient_guid\` varchar(36) NULL AFTER \`ehr_id\`
    `)
    await queryRunner.query(`
      CREATE UNIQUE INDEX \`UQ_cdr_patient_org_noah_guid\`
        ON \`cdr_patient\` (\`org_id\`, \`noah_patient_guid\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX \`UQ_cdr_patient_org_noah_guid\` ON \`cdr_patient\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`cdr_patient\` DROP COLUMN \`noah_patient_guid\`
    `)
  }
}
