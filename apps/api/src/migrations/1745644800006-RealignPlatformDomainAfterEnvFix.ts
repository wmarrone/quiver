import type { MigrationInterface, QueryRunner } from 'typeorm'

/**
 * Re-runs the platform-domain realignment from `1745644800005` because that
 * migration first executed inside the ECS migrate task with `QUIVER_ENV`
 * unset — `scripts/cd/migrate-taskdef.template.json` only carried
 * `DB_SSL_CA_PATH`, so the lookup `process.env.QUIVER_ENV ?? ENV_NAME ?? 'dev'`
 * defaulted to `'dev'` and wrote `auth_domain.domain = 'dev.arwaud.com'` /
 * `user.email = 'admin@dev.arwaud.com'` instead of `arwaud.com` /
 * `admin@arwaud.com`. TypeORM tracks migrations by class name in
 * `typeorm_migrations`, so editing or rerunning `…1745644800005` is impossible
 * once recorded; the only correct fix is a new migration with a new name.
 *
 * `migrate-taskdef.template.json` now also injects `QUIVER_ENV`, so this
 * migration runs with the right env on its first execution. Logic mirrors
 * `…1745644800005`: idempotent UPDATEs against the bootstrap-migration slugs.
 *
 * Domain mapping (matches `infra/envs/test/ecs_service.tf` `local.app_domain`):
 *   prod -> arrowaud.io
 *   test -> arwaud.com
 *   <env> -> <env>.arwaud.com  (dev / future ad-hoc envs)
 */
export class RealignPlatformDomainAfterEnvFix1745644800006 implements MigrationInterface {
  name = 'RealignPlatformDomainAfterEnvFix1745644800006'

  private static readonly AD_SLUG = 'arrowaudiologyauthdom001'
  private static readonly USER_SLUG = 'arrowaudiologyadmin00001'

  private static currentDomain(): string {
    const env = process.env.QUIVER_ENV ?? process.env.ENV_NAME ?? 'dev'
    if (env === 'prod') return 'arrowaud.io'
    if (env === 'test') return 'arwaud.com'
    return `${env}.arwaud.com`
  }

  public async up(queryRunner: QueryRunner): Promise<void> {
    const domain = RealignPlatformDomainAfterEnvFix1745644800006.currentDomain()
    const adminEmail = `admin@${domain}`

    await queryRunner.query(
      `UPDATE \`auth_domain\` SET domain = ?, updated_at = NOW(3) WHERE slug = ?`,
      [domain, RealignPlatformDomainAfterEnvFix1745644800006.AD_SLUG],
    )

    await queryRunner.query(`UPDATE \`user\` SET email = ?, updated_at = NOW(3) WHERE slug = ?`, [
      adminEmail,
      RealignPlatformDomainAfterEnvFix1745644800006.USER_SLUG,
    ])
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // No-op: the previous state was the env-misdetection bug; rolling back
    // would intentionally re-introduce it. Use `1745644800005`'s down() if
    // you really need to revert to the legacy `<env>.arwaud.com` mapping.
  }
}
