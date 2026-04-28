import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Seeds the Arrow Audiology platform org, its cognito_native auth domain, and a default
 * platform admin user. Domain is derived from QUIVER_ENV:
 *   prod            -> arwaud.com
 *   <env> (default) -> <env>.arwaud.com  (e.g. dev.arwaud.com, staging.arwaud.com)
 *
 * All INSERTs are IGNORE-based so re-running on a populated DB is safe.
 * down() removes only the rows seeded here (by fixed slug) — it does not touch
 * any other data.
 */
export class BootstrapArrowAudiology1745644800001 implements MigrationInterface {
  name = 'BootstrapArrowAudiology1745644800001'

  // Fixed 24-char lowercase alphanumeric slugs — same shape as generateSlug() output.
  private static readonly ORG_SLUG = 'arrowaudiologyplatform01'
  private static readonly AD_SLUG = 'arrowaudiologyauthdom001'
  private static readonly USER_SLUG = 'arrowaudiologyadmin00001'

  private static platformDomain(): string {
    const env = process.env.QUIVER_ENV ?? process.env.ENV_NAME ?? 'dev'
    return env === 'prod' ? 'arwaud.com' : `${env}.arwaud.com`
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const { ORG_SLUG, AD_SLUG, USER_SLUG } = BootstrapArrowAudiology1745644800001
    const domain = BootstrapArrowAudiology1745644800001.platformDomain()
    const adminEmail = `admin@${domain}`

    await queryRunner.query(
      `INSERT IGNORE INTO \`org\`
         (slug, name, type, is_hipaa_ce, created_at, updated_at)
       VALUES
         (?, 'Arrow Audiology', 0, 0, NOW(3), NOW(3))`,
      [ORG_SLUG],
    )

    const [orgRow] = (await queryRunner.query(`SELECT id FROM \`org\` WHERE slug = ? LIMIT 1`, [
      ORG_SLUG,
    ])) as [{ id: number }]
    const orgId = orgRow.id

    await queryRunner.query(
      `INSERT IGNORE INTO \`auth_domain\`
         (slug, org_id, domain, provider_type, cognito_idp_name, provider_config,
          verification_token, verified_at, sync_status, allow_jit_provisioning,
          created_at, updated_at)
       VALUES
         (?, ?, ?, 'cognito_native', NULL, '{}', NULL, NOW(3), 'active', 0, NOW(3), NOW(3))`,
      [AD_SLUG, orgId, domain],
    )

    await queryRunner.query(
      `INSERT IGNORE INTO \`user\`
         (slug, email, first_name, last_name, org_id, is_admin, cognito_sub, created_at, updated_at)
       VALUES
         (?, ?, 'Arrow', 'Admin', ?, 1, NULL, NOW(3), NOW(3))`,
      [USER_SLUG, adminEmail, orgId],
    )
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const { ORG_SLUG, AD_SLUG, USER_SLUG } = BootstrapArrowAudiology1745644800001

    await queryRunner.query(`DELETE FROM \`user\` WHERE slug = ?`, [USER_SLUG])
    await queryRunner.query(`DELETE FROM \`auth_domain\` WHERE slug = ?`, [AD_SLUG])
    await queryRunner.query(`DELETE FROM \`org\` WHERE slug = ?`, [ORG_SLUG])
  }
}
