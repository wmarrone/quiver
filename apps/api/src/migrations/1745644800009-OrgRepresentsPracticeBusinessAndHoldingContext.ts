import type { MigrationInterface, QueryRunner } from 'typeorm'

export class OrgRepresentsPracticeBusinessAndHoldingContext1745644800009 implements MigrationInterface {
  name = 'OrgRepresentsPracticeBusinessAndHoldingContext1745644800009'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
      ADD COLUMN \`represents_practice_business\` tinyint(1) NOT NULL DEFAULT 0
      AFTER \`is_hipaa_ce\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`org\`
      DROP COLUMN \`represents_practice_business\`
    `)
  }
}
