import type { MigrationInterface, QueryRunner } from 'typeorm'

export class NoahEsParseRejections1745645100136 implements MigrationInterface {
  name = 'NoahEsParseRejections1745645100136'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_source_capture\`
        ADD COLUMN \`parse_rejections_json\` json NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`cdr_source_capture\`
        DROP COLUMN \`parse_rejections_json\`
    `)
  }
}
