import type { MigrationInterface, QueryRunner } from 'typeorm'

export class CdrEhrUserProviderOverride1745645100030 implements MigrationInterface {
  name = 'CdrEhrUserProviderOverride1745645100030'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_ehr_user\`
        ADD COLUMN \`is_provider_overridden\` tinyint(1) NOT NULL DEFAULT 0 AFTER \`is_provider\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_ehr_user\`
        DROP COLUMN \`is_provider_overridden\`
    `)
  }
}
