import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * @migration-phase: contract
 * @migration-contract: FEAT-50
 *
 * Webhook history reads notices for one connection in a time window.
 */
export class NoahEsEventCreatedIndex1745645100114 implements MigrationInterface {
  name = 'NoahEsEventCreatedIndex1745645100114'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE INDEX \`IX_noah_es_event_connection_created\`
        ON \`noah_es_event\` (\`connection_id\`, \`created_at\`)
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DROP INDEX \`IX_noah_es_event_connection_created\` ON \`noah_es_event\`
    `)
  }
}
