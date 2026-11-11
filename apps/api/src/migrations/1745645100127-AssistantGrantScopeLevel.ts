import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AssistantGrantScopeLevel1745645100127 implements MigrationInterface {
  name = 'AssistantGrantScopeLevel1745645100127'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_grant\`
        ADD COLUMN \`scope_level\` varchar(16) NOT NULL DEFAULT 'read',
        ADD CONSTRAINT \`CK_assistant_oauth_grant_scope_level\`
          CHECK (\`scope_level\` IN ('read', 'read_write'))
    `)
    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_transaction\`
        ADD COLUMN \`connector_requested_write\` tinyint(1) NOT NULL DEFAULT 0,
        ADD COLUMN \`token_has_write\` tinyint(1) NOT NULL DEFAULT 0
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_transaction\`
        DROP COLUMN \`token_has_write\`,
        DROP COLUMN \`connector_requested_write\`
    `)
    await queryRunner.query(`
      ALTER TABLE \`assistant_oauth_grant\`
        DROP CHECK \`CK_assistant_oauth_grant_scope_level\`,
        DROP COLUMN \`scope_level\`
    `)
  }
}
