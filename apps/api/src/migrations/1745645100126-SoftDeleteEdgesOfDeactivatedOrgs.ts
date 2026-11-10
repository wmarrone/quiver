import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  ORG_RELATIONSHIP_EDGE_BACKFILL_ACTOR,
  emptyEdgeDeactivationCounts,
} from '../services/orgRelationships/edgeDeactivationCounts'

/**
 * Soft-delete every active org_relationship whose source or target org is
 * already deactivated. Context-free, so retired and unknown codes are included.
 * Counts go to one audit_log row, action ORG_RELATIONSHIP_EDGE_BACKFILL.
 * edgesDeactivated uses context-code keys. orgsTouched counts deactivated orgs
 * only. No edge payloads. down() is a no-op: a revert cannot tell these rows
 * from an operator soft-delete.
 */
export class SoftDeleteEdgesOfDeactivatedOrgs1745645100126 implements MigrationInterface {
  name = 'SoftDeleteEdgesOfDeactivatedOrgs1745645100126'

  public async up(queryRunner: QueryRunner): Promise<void> {
    const matchFrom = `
      FROM \`org_relationship\` r
      INNER JOIN \`org\` s ON s.id = r.source_org_id
      INNER JOIN \`org\` t ON t.id = r.target_org_id
      WHERE r.deactivated_at IS NULL
        AND (s.deactivated_at IS NOT NULL OR t.deactivated_at IS NOT NULL)
    `
    const countRows = (await queryRunner.query(
      `SELECT r.context AS context, COUNT(*) AS cnt ${matchFrom} GROUP BY r.context`,
    )) as Array<{ context: number; cnt: number | string }>
    const [orgRow] = (await queryRunner.query(
      `SELECT COUNT(DISTINCT o.id) AS orgsTouched
       FROM \`org\` o
       WHERE o.deactivated_at IS NOT NULL
         AND (
           EXISTS (
             SELECT 1 FROM \`org_relationship\` r
             WHERE r.deactivated_at IS NULL AND r.source_org_id = o.id
           )
           OR EXISTS (
             SELECT 1 FROM \`org_relationship\` r
             WHERE r.deactivated_at IS NULL AND r.target_org_id = o.id
           )
         )`,
    )) as [{ orgsTouched: number | string }]

    const edgesDeactivated = emptyEdgeDeactivationCounts()
    let edgeTotal = 0
    for (const row of countRows) {
      const count = Number(row.cnt)
      edgesDeactivated[String(row.context)] = count
      edgeTotal += count
    }

    await queryRunner.query(
      `UPDATE \`org_relationship\` r
       INNER JOIN \`org\` s ON s.id = r.source_org_id
       INNER JOIN \`org\` t ON t.id = r.target_org_id
       SET r.deactivated_at = CURRENT_TIMESTAMP(3), r.updated_at = CURRENT_TIMESTAMP(3)
       WHERE r.deactivated_at IS NULL
         AND (s.deactivated_at IS NOT NULL OR t.deactivated_at IS NOT NULL)`,
    )

    const [left] = (await queryRunner.query(`SELECT COUNT(*) AS remaining ${matchFrom}`)) as [
      { remaining: number | string },
    ]
    if (Number(left.remaining) !== 0) {
      throw new Error(
        `org relationship backfill left ${left.remaining} active edges on deactivated orgs`,
      )
    }

    if (edgeTotal === 0) {
      return
    }

    const [platform] = (await queryRunner.query(
      `SELECT id FROM \`org\` WHERE \`type\` = 0 ORDER BY id ASC LIMIT 1`,
    )) as Array<{ id: number } | undefined>
    if (platform == null) {
      throw new Error('org relationship backfill requires a platform org to record audit counts')
    }

    await queryRunner.query(
      `INSERT INTO \`audit_log\` (
         actor_user_id, actor_org_id, effective_org_id, acting_as_user_id, actor_grant_id,
         action, resource_type, resource_id, details,
         user_agent, request_path, request_method, ip_address, created_at
       ) VALUES (
         NULL, ?, NULL, NULL, NULL,
         'ORG_RELATIONSHIP_EDGE_BACKFILL', 'org_relationship', NULL, ?,
         NULL, NULL, NULL, '0.0.0.0', CURRENT_TIMESTAMP(3)
       )`,
      [
        platform.id,
        JSON.stringify({
          edgesDeactivated,
          orgsTouched: Number(orgRow.orgsTouched),
          systemActor: ORG_RELATIONSHIP_EDGE_BACKFILL_ACTOR,
        }),
      ],
    )
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // A revert cannot tell a cascade soft-delete from an operator soft-delete.
  }
}
