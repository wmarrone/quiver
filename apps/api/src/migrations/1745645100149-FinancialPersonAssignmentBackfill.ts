import type { MigrationInterface, QueryRunner } from 'typeorm'
import {
  ALL_ORGS_PERSON_ASSIGNED_FEATURE_KEYS,
  PLATFORM_ORG_TYPE_CODE,
  generateSlug,
  isPracticeOrgTypeCode,
  roleKeysForUser,
  type FeatureKey,
} from '@quiver/types'

export const FINANCIAL_PERSON_ASSIGNMENT_BACKFILL_ACTOR =
  '1745645100149-FinancialPersonAssignmentBackfill'

const KEYS = ALL_ORGS_PERSON_ASSIGNED_FEATURE_KEYS

type MembershipRow = {
  user_id: number | string
  org_id: number | string
  is_admin: number | boolean
  is_provider: number | boolean
  org_type: number | string
  is_practice_group: number | boolean
}

type GrantRow = {
  org_id: number | string
  role_key: string
  feature_key: string
}

type ExistingRow = {
  user_id: number | string
  org_id: number | string
  feature_key: string
}

type PlatformOrgRow = {
  id: number | string
}

function asBool(value: number | boolean): boolean {
  return value === true || value === 1
}

function keyApplies(orgType: number, featureKey: string): boolean {
  if (featureKey === 'financial.dashboard.practice') return isPracticeOrgTypeCode(orgType)
  if (featureKey === 'financial.dashboard.portfolio') {
    return !isPracticeOrgTypeCode(orgType) && orgType !== PLATFORM_ORG_TYPE_CODE
  }
  return true
}

/**
 * QVR-281: one all-practices assignment for every active member who can already
 * use a financial or VCP key, so the per-person check does not remove access.
 * Counts only in the summary audit row. No user identifiers.
 */
export async function backfillFinancialPersonAssignments(
  queryRunner: QueryRunner,
): Promise<{ rowsCreated: number; rowsCreatedByKey: Record<string, number> }> {
  const rowsCreatedByKey: Record<string, number> = {}
  for (const key of KEYS) rowsCreatedByKey[key] = 0

  const memberships = (await queryRunner.query(
    `SELECT m.user_id AS user_id, m.org_id AS org_id, m.is_admin AS is_admin,
            m.is_provider AS is_provider, o.type AS org_type, o.is_practice_group AS is_practice_group
       FROM \`user_org_membership\` m
       INNER JOIN \`org\` o ON o.id = m.org_id
       INNER JOIN \`user\` u ON u.id = m.user_id
      WHERE m.deactivated_at IS NULL
        AND o.deactivated_at IS NULL
        AND u.deactivated_at IS NULL`,
  )) as MembershipRow[]

  const grants = (await queryRunner.query(
    `SELECT org_id, role_key, feature_key
       FROM \`org_feature_grant\`
      WHERE enabled = 1
        AND feature_key IN (${KEYS.map(() => '?').join(', ')})`,
    [...KEYS],
  )) as GrantRow[]

  const existing = (await queryRunner.query(
    `SELECT user_id, org_id, feature_key
       FROM \`user_feature_assignment\`
      WHERE revoked_at IS NULL
        AND feature_key IN (${KEYS.map(() => '?').join(', ')})`,
    [...KEYS],
  )) as ExistingRow[]

  const grantSet = new Set(grants.map((g) => `${g.org_id}:${g.role_key}:${g.feature_key}`))
  const have = new Set(existing.map((r) => `${r.user_id}:${r.org_id}:${r.feature_key}`))
  const slugs = new Set<string>()

  const pending: Array<{ userId: number; orgId: number; featureKey: FeatureKey; slug: string }> = []
  const touchedMemberships = new Set<string>()

  for (const m of memberships) {
    const orgType = Number(m.org_type)
    const isPracticeGroup = asBool(m.is_practice_group)
    const roles = roleKeysForUser(
      orgType,
      isPracticeGroup,
      asBool(m.is_admin),
      asBool(m.is_provider),
    )
    for (const featureKey of KEYS) {
      if (!keyApplies(orgType, featureKey)) continue
      const eligible = roles.some((role) => grantSet.has(`${m.org_id}:${role}:${featureKey}`))
      if (!eligible) continue
      const pair = `${m.user_id}:${m.org_id}:${featureKey}`
      if (have.has(pair)) continue
      let slug = generateSlug()
      while (slugs.has(slug)) slug = generateSlug()
      slugs.add(slug)
      pending.push({
        userId: Number(m.user_id),
        orgId: Number(m.org_id),
        featureKey,
        slug,
      })
      have.add(pair)
      touchedMemberships.add(`${m.user_id}:${m.org_id}`)
      rowsCreatedByKey[featureKey] = (rowsCreatedByKey[featureKey] ?? 0) + 1
    }
  }

  for (const row of pending) {
    await queryRunner.query(
      `INSERT INTO \`user_feature_assignment\` (
         slug, user_id, org_id, feature_key, all_practices, reason_code, note,
         granted_by_user_id, granted_at, granted_via, revoked_at, revoked_by_user_id, revoked_via,
         created_at, updated_at
       ) VALUES (
         ?, ?, ?, ?, 1, 'role_responsibility', NULL,
         NULL, CURRENT_TIMESTAMP(3), 'system', NULL, NULL, NULL,
         CURRENT_TIMESTAMP(3), CURRENT_TIMESTAMP(3)
       )`,
      [row.slug, row.userId, row.orgId, row.featureKey],
    )
  }

  const platformRows = (await queryRunner.query(
    `SELECT id FROM \`org\` WHERE type = ? AND deactivated_at IS NULL ORDER BY id ASC LIMIT 1`,
    [PLATFORM_ORG_TYPE_CODE],
  )) as PlatformOrgRow[]
  const platformOrg = platformRows[0]
  if (platformOrg != null) {
    const details = {
      systemActor: FINANCIAL_PERSON_ASSIGNMENT_BACKFILL_ACTOR,
      keys: [...KEYS],
      rowsCreatedByKey,
      distinctMemberships: touchedMemberships.size,
    }
    await queryRunner.query(
      `INSERT INTO \`audit_log\` (
         actor_user_id, actor_org_id, effective_org_id, acting_as_user_id, actor_grant_id,
         action, resource_type, resource_id, details,
         user_agent, request_path, request_method, ip_address, created_at
       ) VALUES (
         NULL, ?, NULL, NULL, NULL,
         'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL', 'feature_access', NULL, ?,
         NULL, NULL, NULL, '0.0.0.0', CURRENT_TIMESTAMP(3)
       )`,
      [Number(platformOrg.id), JSON.stringify(details)],
    )
  }

  return { rowsCreated: pending.length, rowsCreatedByKey }
}

export class FinancialPersonAssignmentBackfill1745645100149 implements MigrationInterface {
  name = 'FinancialPersonAssignmentBackfill1745645100149'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await backfillFinancialPersonAssignments(queryRunner)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DELETE FROM \`user_feature_assignment\`
        WHERE granted_via = 'system'
          AND granted_by_user_id IS NULL
          AND feature_key IN (${KEYS.map(() => '?').join(', ')})`,
      [...KEYS],
    )
    await queryRunner.query(
      `DELETE FROM \`audit_log\` WHERE action = 'FINANCIAL_PERSON_ASSIGNMENT_BACKFILL'`,
    )
  }
}
