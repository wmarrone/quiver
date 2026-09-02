import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Lock #1: deal book is scoped to a Network (or Investor) org.
 * Also adds the staff “requesting NDA” mark for the confidentiality overlay.
 */
export class AcquisitionDealNetworkBook1745645100086 implements MigrationInterface {
  name = 'AcquisitionDealNetworkBook1745645100086'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const hasOrgId = await queryRunner.query(`
      SELECT COUNT(*) AS c
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'acquisition_deal'
        AND COLUMN_NAME = 'org_id'
    `)
    if (Number(hasOrgId[0]?.c ?? 0) === 0) {
      await queryRunner.query(`
        ALTER TABLE \`acquisition_deal\`
          ADD COLUMN \`org_id\` int NOT NULL,
          ADD KEY \`IX_acquisition_deal_org_stage\` (\`org_id\`, \`stage\`, \`status\`),
          ADD CONSTRAINT \`FK_acquisition_deal_org\`
            FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`)
            ON DELETE RESTRICT ON UPDATE CASCADE
      `)
    }
    const hasNdaRequesting = await queryRunner.query(`
      SELECT COUNT(*) AS c
      FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE()
        AND TABLE_NAME = 'acquisition_deal'
        AND COLUMN_NAME = 'nda_requesting'
    `)
    if (Number(hasNdaRequesting[0]?.c ?? 0) === 0) {
      await queryRunner.query(`
        ALTER TABLE \`acquisition_deal\`
          ADD COLUMN \`nda_requesting\` tinyint(1) NOT NULL DEFAULT 0
      `)
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`acquisition_deal\`
        DROP FOREIGN KEY \`FK_acquisition_deal_org\`,
        DROP KEY \`IX_acquisition_deal_org_stage\`,
        DROP COLUMN \`org_id\`,
        DROP COLUMN \`nda_requesting\`
    `)
  }
}
