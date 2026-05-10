import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Re-aligns the bootstrapped Arrow Audiology auth_domain + admin user with the
 * **per-env separate-domain** decision recorded in the deploy-test changelog
 * (test owns `arwaud.com`, prod owns `arrowaud.io`). The original bootstrap
 * migration assumed a single-zone subdomain pattern (`<env>.arwaud.com`,
 * `arwaud.com` for prod), which doesn't match the actual deployed reality and
 * leaves the seeded admin un-loginable: their email lives at
 * `admin@test.arwaud.com` while Cognito users sign in with `admin@arwaud.com`.
 *
 * Idempotent: the UPDATEs match by the bootstrap migration's fixed slugs
 * (`arrowaudiologyauthdom001`, `arrowaudiologyadmin00001`) and write the
 * desired state directly. Re-running on rows already at the target value is a
 * no-op as far as application semantics go (TypeORM tracks the migration by
 * name, so it only runs once anyway).
 *
 * Domain mapping:
 *   prod -> arrowaud.io
 *   test -> arwaud.com
 *   <env> -> <env>.arwaud.com  (dev / future ad-hoc envs)
 *
 * Down() restores the previous (broken) per-env mapping so the migration is
 * symmetric, but in practice you'd never want to roll back to it.
 */
export class FixPlatformDomainPerEnv1745644800005 implements MigrationInterface {
  name = 'FixPlatformDomainPerEnv1745644800005'

  private static readonly AD_SLUG = 'arrowaudiologyauthdom001'
  private static readonly USER_SLUG = 'arrowaudiologyadmin00001'

  /** Correct per-env-separate-domain mapping (matches the deployed reality). */
  private static currentDomain(): string {
    const env = process.env.QUIVER_ENV ?? process.env.ENV_NAME ?? 'dev'
    if (env === 'prod') return 'arrowaud.io'
    if (env === 'test') return 'arwaud.com'
    return `${env}.arwaud.com`
  }

  /** Original (incorrect) mapping from the bootstrap migration; used only by down(). */
  private static legacyDomain(): string {
    const env = process.env.QUIVER_ENV ?? process.env.ENV_NAME ?? 'dev'
    return env === 'prod' ? 'arwaud.com' : `${env}.arwaud.com`
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const domain = FixPlatformDomainPerEnv1745644800005.currentDomain()
    const adminEmail = `admin@${domain}`

    await queryRunner.query(
      `UPDATE \`auth_domain\` SET domain = ?, updated_at = NOW(3) WHERE slug = ?`,
      [domain, FixPlatformDomainPerEnv1745644800005.AD_SLUG],
    )

    await queryRunner.query(`UPDATE \`user\` SET email = ?, updated_at = NOW(3) WHERE slug = ?`, [
      adminEmail,
      FixPlatformDomainPerEnv1745644800005.USER_SLUG,
    ])
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const domain = FixPlatformDomainPerEnv1745644800005.legacyDomain()
    const adminEmail = `admin@${domain}`

    await queryRunner.query(
      `UPDATE \`auth_domain\` SET domain = ?, updated_at = NOW(3) WHERE slug = ?`,
      [domain, FixPlatformDomainPerEnv1745644800005.AD_SLUG],
    )

    await queryRunner.query(`UPDATE \`user\` SET email = ?, updated_at = NOW(3) WHERE slug = ?`, [
      adminEmail,
      FixPlatformDomainPerEnv1745644800005.USER_SLUG,
    ])
  }
}
