import type { MigrationInterface, QueryRunner } from 'typeorm'

export class AuthDomainOrgMembership1745644800010 implements MigrationInterface {
  name = 'AuthDomainOrgMembership1745644800010'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`auth_domain_org_membership\` (
        \`auth_domain_id\` int NOT NULL,
        \`org_id\` int NOT NULL,
        \`is_owner\` tinyint(1) NOT NULL DEFAULT 0,
        \`jit_enabled\` tinyint(1) NOT NULL DEFAULT 0,
        \`is_primary_for_jit\` tinyint(1) NOT NULL DEFAULT 0,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`auth_domain_id\`, \`org_id\`),
        KEY \`IX_auth_domain_org_membership_org\` (\`org_id\`),
        CONSTRAINT \`FK_auth_domain_org_membership_auth_domain\`
          FOREIGN KEY (\`auth_domain_id\`) REFERENCES \`auth_domain\` (\`id\`)
          ON DELETE CASCADE ON UPDATE CASCADE,
        CONSTRAINT \`FK_auth_domain_org_membership_org\`
          FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`)
          ON DELETE RESTRICT ON UPDATE CASCADE
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    await queryRunner.query(`
      INSERT INTO \`auth_domain_org_membership\`
        (\`auth_domain_id\`, \`org_id\`, \`is_owner\`, \`jit_enabled\`, \`is_primary_for_jit\`, \`created_at\`)
      SELECT
        \`id\`,
        \`org_id\`,
        1,
        \`allow_jit_provisioning\`,
        \`allow_jit_provisioning\`,
        \`created_at\`
      FROM \`auth_domain\`
    `)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE IF EXISTS \`auth_domain_org_membership\``)
  }
}
