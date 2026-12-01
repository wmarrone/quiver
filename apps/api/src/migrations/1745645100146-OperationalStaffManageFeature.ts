import type { MigrationInterface, QueryRunner } from 'typeorm'

export const STAFF_MANAGE_FEATURE_BACKFILL_ACTOR = '1745645100146-OperationalStaffManageFeature'

const FEATURE_KEY = 'operational.staff.manage'

type PlatformOrgRow = {
  id: number | string
}

type CountRow = {
  cnt: number | string
}

/**
 * QVR-152: Seed `feature_default` and backfill `org_feature_grant` for
 * `operational.staff.manage`.
 *
 * Defaults ON for:
 * - Practice (`org.type IN (2, 3)`): `practice_manager` ON; `practice_provider`, `practice_pcc` OFF.
 * - Practice-group Network (`org.type = 1, is_practice_group = 1`): `practice_manager` ON;
 *   `practice_provider`, `practice_pcc` OFF.
 * - Regular Network (`org.type = 1, is_practice_group = 0`): `org_admin` ceiling ON
 *   (requires explicit per-person `user_feature_assignment` with practice scope; this migration
 *   creates ZERO `user_feature_assignment` rows); `org_user` OFF.
 * - Platform (`org.type = 0`): `platform_admin` ON, `platform_user` OFF (per ADR-0004).
 * - Support Service (`org.type = 5`) and Investor (`org.type = 7`): OFF for all roles.
 */
export class OperationalStaffManageFeature1745645100146 implements MigrationInterface {
  name = 'OperationalStaffManageFeature1745645100146'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const defaultRows: ReadonlyArray<readonly [number, string]> = [
      [1, 'org_admin'],
      [1, 'practice_manager'],
      [2, 'practice_manager'],
      [3, 'practice_manager'],
    ]

    for (const [orgType, roleKey] of defaultRows) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`feature_default\` (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`)
         VALUES (?, ?, ?, 1)`,
        [orgType, roleKey, FEATURE_KEY],
      )
    }

    // Backfill org_feature_grant only for orgs that already carry materialized grant rows.
    const grantBackfills: ReadonlyArray<{ whereSql: string; roleKey: string; enabled: 0 | 1 }> = [
      // Platform (type = 0)
      { whereSql: 'o.type = 0', roleKey: 'platform_admin', enabled: 1 },
      { whereSql: 'o.type = 0', roleKey: 'platform_user', enabled: 0 },
      // Practices (type IN (2, 3))
      { whereSql: 'o.type IN (2, 3)', roleKey: 'practice_manager', enabled: 1 },
      { whereSql: 'o.type IN (2, 3)', roleKey: 'practice_provider', enabled: 0 },
      { whereSql: 'o.type IN (2, 3)', roleKey: 'practice_pcc', enabled: 0 },
      // Practice-group Networks (type = 1 AND is_practice_group = 1)
      {
        whereSql: 'o.type = 1 AND o.is_practice_group = 1',
        roleKey: 'practice_manager',
        enabled: 1,
      },
      {
        whereSql: 'o.type = 1 AND o.is_practice_group = 1',
        roleKey: 'practice_provider',
        enabled: 0,
      },
      { whereSql: 'o.type = 1 AND o.is_practice_group = 1', roleKey: 'practice_pcc', enabled: 0 },
      // Regular Networks (type = 1 AND is_practice_group = 0) — zero user_feature_assignment rows created
      { whereSql: 'o.type = 1 AND o.is_practice_group = 0', roleKey: 'org_admin', enabled: 1 },
      { whereSql: 'o.type = 1 AND o.is_practice_group = 0', roleKey: 'org_user', enabled: 0 },
      // Support Service (type = 5) and Investor (type = 7) — OFF
      { whereSql: 'o.type IN (5, 7)', roleKey: 'org_admin', enabled: 0 },
      { whereSql: 'o.type IN (5, 7)', roleKey: 'org_user', enabled: 0 },
    ]

    for (const spec of grantBackfills) {
      await queryRunner.query(
        `INSERT IGNORE INTO \`org_feature_grant\` (\`org_id\`, \`role_key\`, \`feature_key\`, \`enabled\`)
         SELECT o.id, ?, ?, ?
         FROM \`org\` o
         WHERE ${spec.whereSql}
           AND EXISTS (SELECT 1 FROM \`org_feature_grant\` existing WHERE existing.org_id = o.id)`,
        [spec.roleKey, FEATURE_KEY, spec.enabled],
      )
    }

    const platformRows = (await queryRunner.query(
      `SELECT id FROM \`org\` WHERE type = 0 ORDER BY id ASC LIMIT 1`,
    )) as PlatformOrgRow[]
    const platformOrg = platformRows[0]

    if (platformOrg != null) {
      const enabledCountRows = (await queryRunner.query(
        `SELECT COUNT(*) AS cnt FROM \`org_feature_grant\` WHERE \`feature_key\` = ? AND \`enabled\` = 1`,
        [FEATURE_KEY],
      )) as CountRow[]
      const disabledCountRows = (await queryRunner.query(
        `SELECT COUNT(*) AS cnt FROM \`org_feature_grant\` WHERE \`feature_key\` = ? AND \`enabled\` = 0`,
        [FEATURE_KEY],
      )) as CountRow[]

      const details = {
        systemActor: STAFF_MANAGE_FEATURE_BACKFILL_ACTOR,
        featureKey: FEATURE_KEY,
        enabledGrantRows: Number(enabledCountRows[0]?.cnt ?? 0),
        disabledGrantRows: Number(disabledCountRows[0]?.cnt ?? 0),
      }
      await queryRunner.query(
        `INSERT INTO \`audit_log\` (
           actor_user_id, actor_org_id, effective_org_id, acting_as_user_id, actor_grant_id,
           action, resource_type, resource_id, details,
           user_agent, request_path, request_method, ip_address, created_at
         ) VALUES (
           NULL, ?, NULL, NULL, NULL,
           'STAFF_MANAGE_FEATURE_BACKFILL', 'feature_access', NULL, ?,
           NULL, NULL, NULL, '0.0.0.0', CURRENT_TIMESTAMP(3)
         )`,
        [Number(platformOrg.id), JSON.stringify(details)],
      )
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('DELETE FROM `org_feature_grant` WHERE `feature_key` = ?', [
      FEATURE_KEY,
    ])
    await queryRunner.query('DELETE FROM `feature_default` WHERE `feature_key` = ?', [FEATURE_KEY])
  }
}
