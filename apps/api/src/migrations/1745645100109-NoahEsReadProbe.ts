import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Stores the last NOAH ES patient-list and chart check. The JSON has no patient id.
 */
export class NoahEsReadProbe1745645100109 implements MigrationInterface {
  name = 'NoahEsReadProbe1745645100109'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        ADD COLUMN \`read_probe_json\` json NULL
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`noah_es_connection\`
        DROP COLUMN \`read_probe_json\`
    `)
  }
}
