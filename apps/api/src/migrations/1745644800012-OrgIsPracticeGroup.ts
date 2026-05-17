import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OrgIsPracticeGroup1745644800012 implements MigrationInterface {
  name = 'OrgIsPracticeGroup1745644800012'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
      CHANGE COLUMN \`represents_practice_business\` \`is_practice_group\` tinyint(1) NOT NULL DEFAULT 0
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
      CHANGE COLUMN \`is_practice_group\` \`represents_practice_business\` tinyint(1) NOT NULL DEFAULT 0
    `)
  }
}
