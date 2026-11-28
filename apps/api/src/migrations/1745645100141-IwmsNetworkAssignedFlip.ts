import type { MigrationInterface, QueryRunner } from 'typeorm'

export const IWMS_NETWORK_ASSIGNED_FLIP_ACTOR = '1745645100141-IwmsNetworkAssignedFlip'

const FLIPPED_KEYS = ['operational.facilities.manage', 'operational.equipment.manage'] as const

type PlatformOrgRow = {
  id: number | string
}

type KeyCountRow = {
  feature_key: string
  cnt: number | string
}

type DistinctCountRow = {
  cnt: number | string
}

/**
 * QVR-176 R7: Strict cutover audit for flipping `operational.facilities.manage`
 * and `operational.equipment.manage` to `networkAssigned: true` on regular
 * Networks (`org.type = 1 AND org.is_practice_group = 0`).
 *
 * Creates NO `user_feature_assignment` rows — Network staff must receive
 * explicit per-person assignments from a Network Admin or platform operator.
 * Writes one summary `audit_log` row containing counts only (zero user IDs).
 */
export class IwmsNetworkAssignedFlip1745645100141 implements MigrationInterface {
  name = 'IwmsNetworkAssignedFlip1745645100141'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const platformRows = (await queryRunner.query(
      `SELECT id FROM \`org\` WHERE type = 0 ORDER BY id ASC LIMIT 1`,
    )) as PlatformOrgRow[]
    const platformOrg = platformRows[0]

    const byKeyRows = (await queryRunner.query(
      `SELECT g.feature_key AS feature_key, COUNT(DISTINCT CONCAT(m.user_id, ':', m.org_id)) AS cnt
       FROM \`user_org_membership\` m
       INNER JOIN \`org\` o ON o.id = m.org_id
       INNER JOIN \`user\` u ON u.id = m.user_id
       INNER JOIN \`org_feature_grant\` g
         ON g.org_id = o.id
        AND g.role_key = IF(m.is_admin = 1, 'org_admin', 'org_user')
        AND g.enabled = 1
       LEFT JOIN \`user_feature_assignment\` a
         ON a.user_id = m.user_id
        AND a.org_id = m.org_id
        AND a.feature_key = g.feature_key
        AND a.revoked_at IS NULL
       WHERE o.type = 1
         AND o.is_practice_group = 0
         AND o.deactivated_at IS NULL
         AND m.deactivated_at IS NULL
         AND u.deactivated_at IS NULL
         AND g.feature_key IN (?, ?)
         AND a.id IS NULL
       GROUP BY g.feature_key`,
      [FLIPPED_KEYS[0], FLIPPED_KEYS[1]],
    )) as KeyCountRow[]

    const distinctRows = (await queryRunner.query(
      `SELECT COUNT(DISTINCT CONCAT(m.user_id, ':', m.org_id)) AS cnt
       FROM \`user_org_membership\` m
       INNER JOIN \`org\` o ON o.id = m.org_id
       INNER JOIN \`user\` u ON u.id = m.user_id
       INNER JOIN \`org_feature_grant\` g
         ON g.org_id = o.id
        AND g.role_key = IF(m.is_admin = 1, 'org_admin', 'org_user')
        AND g.enabled = 1
       LEFT JOIN \`user_feature_assignment\` a
         ON a.user_id = m.user_id
        AND a.org_id = m.org_id
        AND a.feature_key = g.feature_key
        AND a.revoked_at IS NULL
       WHERE o.type = 1
         AND o.is_practice_group = 0
         AND o.deactivated_at IS NULL
         AND m.deactivated_at IS NULL
         AND u.deactivated_at IS NULL
         AND g.feature_key IN (?, ?)
         AND a.id IS NULL`,
      [FLIPPED_KEYS[0], FLIPPED_KEYS[1]],
    )) as DistinctCountRow[]

    const membershipsLostByKey: Record<string, number> = {
      [FLIPPED_KEYS[0]]: 0,
      [FLIPPED_KEYS[1]]: 0,
    }
    for (const r of byKeyRows) {
      membershipsLostByKey[r.feature_key] = Number(r.cnt ?? 0)
    }
    const distinctMembershipsLost = Number(distinctRows[0]?.cnt ?? 0)

    if (platformOrg != null) {
      const platformOrgId = Number(platformOrg.id)
      const details = {
        systemActor: IWMS_NETWORK_ASSIGNED_FLIP_ACTOR,
        flippedKeys: [...FLIPPED_KEYS],
        membershipsLostByKey,
        distinctMembershipsLost,
      }
      await queryRunner.query(
        `INSERT INTO \`audit_log\` (
           actor_user_id, actor_org_id, effective_org_id, acting_as_user_id, actor_grant_id,
           action, resource_type, resource_id, details,
           user_agent, request_path, request_method, ip_address, created_at
         ) VALUES (
           NULL, ?, NULL, NULL, NULL,
           'IWMS_NETWORK_ASSIGNED_FLIP', 'feature_access', NULL, ?,
           NULL, NULL, NULL, '0.0.0.0', CURRENT_TIMESTAMP(3)
         )`,
        [platformOrgId, JSON.stringify(details)],
      )
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Forward-only summary-audit migration: this migration writes a point-in-time
    // cutover audit row and creates no schema or assignment rows to roll back.
  }
}
