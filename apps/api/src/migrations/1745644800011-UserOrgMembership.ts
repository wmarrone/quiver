import type { MigrationInterface, QueryRunner } from 'typeorm'

export class UserOrgMembership1745644800011 implements MigrationInterface {
  name = 'UserOrgMembership1745644800011'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`user_org_membership\` (
        \`user_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`is_admin\` tinyint(1) NOT NULL DEFAULT 0,
        \`is_provider\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        \`deactivated_at\` datetime(3) NULL,
        PRIMARY KEY (\`user_id\`, \`org_id\`),
        KEY \`IX_user_org_membership_org_active\` (\`org_id\`, \`deactivated_at\`),
        KEY \`IX_user_org_membership_user_active\` (\`user_id\`, \`deactivated_at\`),
        CONSTRAINT \`FK_user_org_membership_user\`
          FOREIGN KEY (\`user_id\`) REFERENCES \`user\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_user_org_membership_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`user_org_membership\`
        (\`user_id\`, \`org_id\`, \`is_admin\`, \`is_provider\`, \`created_at\`, \`updated_at\`, \`deactivated_at\`)
      SELECT
        \`id\`,
        \`org_id\`,
        \`is_admin\`,
        \`is_provider\`,
        \`created_at\`,
        \`updated_at\`,
        NULL
      FROM \`user\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`user_org_membership\``)
  }
}
