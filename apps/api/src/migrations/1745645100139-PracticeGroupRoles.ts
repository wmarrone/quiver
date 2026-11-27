import { isIwmsFeatureKey } from '@quiver/types'
import type { MigrationInterface, QueryRunner } from 'typeorm'
import type { GrantCell } from '../services/featureAccess/materializeOrgFeatureGrants'
import {
  checkRolloutGrantDifference,
  computePracticeGroupOnGrants,
  type RolloutMembershipRow,
} from '../services/featureAccess/rekeyPracticeGroupGrants'
import { diffOrgFeatureOverrides } from '../util/featureAccessAuditDiff'

export const PRACTICE_GROUP_ROLES_BACKFILL_ACTOR = '1745645100139-PracticeGroupRoles'

const BULK_INSERT_CHUNK = 200

type FeatureDefaultRow = {
  feature_key: string
  role_key: string
  enabled: number | boolean
}

type OrgRow = {
  id: number | string
  slug: string
}

type GrantDbRow = {
  role_key: string
  feature_key: string
  enabled: number | boolean
}

type MembershipDbRow = {
  user_id: number | string
  is_admin: number | boolean
  is_provider: number | boolean
}

function toBool(v: number | boolean): boolean {
  return v === true || Number(v) === 1
}

function extractAffectedRows(result: { affectedRows?: number | string }): number {
  return Number(result.affectedRows ?? 0)
}

async function seedPracticeGroupFeatureDefaults(queryRunner: QueryRunner): Promise<void> {
  const networkRows = (await queryRunner.query(
    `SELECT \`feature_key\`, \`role_key\`, \`enabled\`
     FROM \`feature_default\`
     WHERE \`org_type\` = 1 AND \`role_key\` IN ('org_admin', 'org_user')`,
  )) as FeatureDefaultRow[]

  const computed: Array<{ roleKey: string; featureKey: string; enabled: number }> = []
  for (const row of networkRows) {
    const enabledBit = toBool(row.enabled) ? 1 : 0
    if (row.role_key === 'org_admin') {
      computed.push({
        roleKey: 'practice_manager',
        featureKey: row.feature_key,
        enabled: enabledBit,
      })
    } else if (row.role_key === 'org_user') {
      const nonAdminBit = isIwmsFeatureKey(row.feature_key) ? 0 : enabledBit
      computed.push({
        roleKey: 'practice_provider',
        featureKey: row.feature_key,
        enabled: nonAdminBit,
      })
      computed.push({ roleKey: 'practice_pcc', featureKey: row.feature_key, enabled: nonAdminBit })
    }
  }

  await queryRunner.query(
    `DELETE FROM \`feature_default\`
     WHERE \`org_type\` = 1
       AND \`role_key\` IN ('practice_manager', 'practice_provider', 'practice_pcc')`,
  )

  for (let i = 0; i < computed.length; i += BULK_INSERT_CHUNK) {
    const slice = computed.slice(i, i + BULK_INSERT_CHUNK)
    const placeholders = slice.map(() => '(1, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))')
    const params: Array<string | number> = []
    for (const row of slice) {
      params.push(row.roleKey, row.featureKey, row.enabled)
    }
    await queryRunner.query(
      `INSERT INTO \`feature_default\`
         (\`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
       VALUES ${placeholders.join(',')}`,
      params,
    )
  }
}

async function bulkInsertOrgGrants(
  queryRunner: QueryRunner,
  orgId: number,
  cells: readonly GrantCell[],
): Promise<void> {
  for (let i = 0; i < cells.length; i += BULK_INSERT_CHUNK) {
    const slice = cells.slice(i, i + BULK_INSERT_CHUNK)
    const placeholders = slice.map(() => '(?, ?, ?, ?, CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3))')
    const params: Array<string | number> = []
    for (const cell of slice) {
      params.push(orgId, cell.roleKey, cell.featureKey, cell.enabled ? 1 : 0)
    }
    await queryRunner.query(
      `INSERT INTO \`org_feature_grant\`
         (\`org_id\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`)
       VALUES ${placeholders.join(',')}`,
      params,
    )
  }
}

async function insertAuditRow(
  queryRunner: QueryRunner,
  args: {
    actorOrgId: number
    effectiveOrgId: number | null
    action: string
    resourceId: number | null
    details: Record<string, unknown>
  },
): Promise<void> {
  await queryRunner.query(
    `INSERT INTO \`audit_log\` (
       actor_user_id, actor_org_id, effective_org_id, acting_as_user_id, actor_grant_id,
       action, resource_type, resource_id, details,
       user_agent, request_path, request_method, ip_address, created_at
     ) VALUES (
       NULL, ?, ?, NULL, NULL,
       ?, 'organization', ?, ?,
       NULL, NULL, NULL, '0.0.0.0', CURRENT_TIMESTAMP(3)
     )`,
    [
      args.actorOrgId,
      args.effectiveOrgId,
      args.action,
      args.resourceId,
      JSON.stringify(args.details),
    ],
  )
}

async function loadOrgGrantCells(queryRunner: QueryRunner, orgId: number): Promise<GrantCell[]> {
  const grantRows = (await queryRunner.query(
    `SELECT \`role_key\`, \`feature_key\`, \`enabled\`
     FROM \`org_feature_grant\`
     WHERE \`org_id\` = ?
     ORDER BY \`id\` ASC`,
    [orgId],
  )) as GrantDbRow[]
  return grantRows.map((r) => ({
    roleKey: r.role_key,
    featureKey: r.feature_key,
    enabled: toBool(r.enabled),
  }))
}

async function loadActiveRolloutMemberships(
  queryRunner: QueryRunner,
  orgId: number,
): Promise<RolloutMembershipRow[]> {
  const membershipRows = (await queryRunner.query(
    `SELECT \`user_id\`, \`is_admin\`, \`is_provider\`
     FROM \`user_org_membership\`
     WHERE \`org_id\` = ? AND \`deactivated_at\` IS NULL
     ORDER BY \`user_id\` ASC`,
    [orgId],
  )) as MembershipDbRow[]
  return membershipRows.map((m) => ({
    userId: Number(m.user_id),
    isAdmin: toBool(m.is_admin),
    isProvider: toBool(m.is_provider),
  }))
}

async function markNonAdminMembershipsAsProvider(
  queryRunner: QueryRunner,
  orgId: number,
): Promise<number> {
  const membershipResult = await queryRunner.query(
    `UPDATE \`user_org_membership\`
     SET \`is_provider\` = 1, \`updated_at\` = CURRENT_TIMESTAMP(3)
     WHERE \`org_id\` = ? AND \`is_admin\` = 0 AND \`is_provider\` = 0`,
    [orgId],
  )
  await queryRunner.query(
    `UPDATE \`user\`
     SET \`is_provider\` = 1, \`updated_at\` = CURRENT_TIMESTAMP(3)
     WHERE \`org_id\` = ? AND \`is_admin\` = 0 AND \`is_provider\` = 0`,
    [orgId],
  )
  return extractAffectedRows(membershipResult as { affectedRows?: number | string })
}

async function migratePracticeGroupOrg(
  queryRunner: QueryRunner,
  orgId: number,
  orgSlug: string,
  platformOrgId: number,
): Promise<{ membershipsSetToProvider: number; membershipsLostIwms: number }> {
  const beforeCells = await loadOrgGrantCells(queryRunner, orgId)
  const activeMemberships = await loadActiveRolloutMemberships(queryRunner, orgId)

  const hasGrants = beforeCells.length > 0
  const afterCells = hasGrants ? computePracticeGroupOnGrants(beforeCells) : []
  const diffCheck = checkRolloutGrantDifference(beforeCells, afterCells, activeMemberships)
  if (!diffCheck.ok) {
    throw new Error(
      `Practice-group roles rollout blocked for org ${orgSlug}: ${diffCheck.violations.length} active membership(s) had unexpected feature grant differences.`,
    )
  }

  if (hasGrants) {
    await queryRunner.query(`DELETE FROM \`org_feature_grant\` WHERE \`org_id\` = ?`, [orgId])
    await bulkInsertOrgGrants(queryRunner, orgId, afterCells)
  }

  const membershipsSetToProvider = await markNonAdminMembershipsAsProvider(queryRunner, orgId)
  const featureChanges = hasGrants
    ? diffOrgFeatureOverrides(beforeCells, afterCells)
    : { added: [], changed: [], removed: [] }
  await insertAuditRow(queryRunner, {
    actorOrgId: platformOrgId,
    effectiveOrgId: orgId,
    action: 'FEATURE_OVERRIDE_UPDATED',
    resourceId: orgId,
    details: {
      mode: 'practice-group-roles-rollout',
      orgSlug,
      systemActor: PRACTICE_GROUP_ROLES_BACKFILL_ACTOR,
      featureChanges,
    },
  })

  return {
    membershipsSetToProvider,
    membershipsLostIwms: diffCheck.membershipsLostIwms,
  }
}

/**
 * QVR-261 single-deploy rollout:
 * 1. Copy stored Network `feature_default` rows onto practice-group roles
 *    (`practice_manager` <- `org_admin`; `practice_provider` & `practice_pcc` <- `org_user`
 *    minus IWMS keys).
 * 2. Re-key every practice-group org (`is_practice_group = 1`, active and deactivated) from
 *    `org_admin`/`org_user` to `practice_manager`/`practice_provider`/`practice_pcc`, set
 *    `is_provider = 1` on non-admin memberships (active and deactivated) and the `user` mirror,
 *    verify zero unexpected feature changes on active memberships (rollback on violation), and
 *    record per-org `FEATURE_OVERRIDE_UPDATED` rows plus an unconditional
 *    `PRACTICE_GROUP_ROLES_BACKFILL` summary row whenever a platform org exists.
 *
 * `down()` is a forward-only no-op: reversing `is_provider` cannot distinguish rolled-out
 * Providers from members intentionally edited afterward. The per-org rollback lever is turning
 * `isPracticeGroup` off via `PATCH /api/orgs/:slug` (fail-closed off re-key).
 */
export class PracticeGroupRoles1745645100139 implements MigrationInterface {
  name = 'PracticeGroupRoles1745645100139'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await seedPracticeGroupFeatureDefaults(queryRunner)

    const orgs = (await queryRunner.query(
      `SELECT \`id\`, \`slug\` FROM \`org\` WHERE \`is_practice_group\` = 1 ORDER BY \`id\` ASC`,
    )) as OrgRow[]

    const [platformOrg] = (await queryRunner.query(
      `SELECT \`id\` FROM \`org\` WHERE \`type\` = 0 ORDER BY \`id\` ASC LIMIT 1`,
    )) as Array<{ id: number | string } | undefined>

    if (platformOrg == null && orgs.length > 0) {
      throw new Error('practice-group roles backfill requires a platform org to record audit rows')
    }

    let orgsRekeyed = 0
    let membershipsSetToProvider = 0
    let membershipsLostIwms = 0

    if (platformOrg != null) {
      const platformOrgId = Number(platformOrg.id)
      for (const org of orgs) {
        const res = await migratePracticeGroupOrg(
          queryRunner,
          Number(org.id),
          org.slug,
          platformOrgId,
        )
        orgsRekeyed += 1
        membershipsSetToProvider += res.membershipsSetToProvider
        membershipsLostIwms += res.membershipsLostIwms
      }

      await insertAuditRow(queryRunner, {
        actorOrgId: platformOrgId,
        effectiveOrgId: null,
        action: 'PRACTICE_GROUP_ROLES_BACKFILL',
        resourceId: null,
        details: {
          orgsRekeyed,
          membershipsSetToProvider,
          membershipsLostIwms,
          systemActor: PRACTICE_GROUP_ROLES_BACKFILL_ACTOR,
        },
      })
    }
  }

  public async down(_queryRunner: QueryRunner): Promise<void> {
    // Forward-only: a revert cannot tell rolled-out Providers from members edited afterward.
    // Per-org rollback is turning `isPracticeGroup` off via PATCH /api/orgs/:slug.
  }
}
