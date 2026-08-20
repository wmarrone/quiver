/**
 * @migration-contract: org_feature_grant_freeze
 * @migration-phase: contract
 * One-shot freeze: materialize per-org feature grants from current overrides
 * + type defaults. Nobody's resolved access changes except platform_admin,
 * who receive every catalog key so operators hold real grants (replacing the
 * bypass). Drops `org_feature_override` after the backfill; the API no longer
 * reads or writes that table.
 *
 * `down()` restores `org_feature_override` as empty — it cannot reconstruct
 * the pre-freeze sparse override set. A `down()` then `up()` round trip
 * therefore resets every org to type defaults plus `platform_admin` all-on.
 */
import type { MigrationInterface, QueryRunner } from 'typeorm'

export const FREEZE_FEATURE_KEYS = [
  'acquisitions.summary',
  'acquisitions.pnl-summary',
  'acquisitions.parameters',
  'org-admin.users.manage',
  'org-admin.locations.manage',
  'cdr.clinical-review.read',
  'vcp.calculator',
  'vcp.planner',
  'bullseye.viewer',
  'bullseye.simulator',
  'financial.dashboard.practice',
  'financial.dashboard.portfolio',
  'operational.facilities.manage',
  'operational.equipment.manage',
  'guest-workflow-access',
] as const

function rolesForOrgType(orgType: number): readonly string[] {
  if (orgType === 0) {
    return ['platform_admin', 'platform_user']
  }
  if (orgType === 2 || orgType === 3) {
    return ['practice_manager', 'practice_provider', 'practice_pcc']
  }
  return ['org_admin', 'org_user']
}

export function mergeOverride(
  role: string,
  rows: readonly { role_key: string; enabled: number }[],
): boolean | null {
  const specific = rows.filter((r) => r.role_key !== '*' && r.role_key === role)
  if (specific.some((r) => r.enabled === 1)) {
    return true
  }
  if (specific.some((r) => r.enabled === 0)) {
    return false
  }
  const wild = rows.find((r) => r.role_key === '*')
  if (wild != null) {
    return wild.enabled === 1
  }
  return null
}

/** Pre-freeze resolver: override (incl. `*`) then type default. */
export function resolveFrozenEnabled(
  role: string,
  overrideRows: readonly { role_key: string; enabled: number }[],
  defaultOn: ReadonlySet<string>,
  orgType: number,
  feature: string,
): boolean {
  const fromOvr = mergeOverride(role, overrideRows)
  return fromOvr != null ? fromOvr : defaultOn.has(`${orgType}\0${role}\0${feature}`)
}

export type FrozenGrantRow = {
  orgId: number
  roleKey: string
  featureKey: string
  enabled: boolean
}

export function buildFrozenGrantRows(
  orgs: readonly { id: number; type: number }[],
  overrideRows: readonly {
    org_id: number
    role_key: string
    feature_key: string
    enabled: number
  }[],
  defaultRows: readonly {
    org_type: number
    role_key: string
    feature_key: string
    enabled: number
  }[],
): FrozenGrantRow[] {
  const overridesByOrgFeature = new Map<string, { role_key: string; enabled: number }[]>()
  for (const row of overrideRows) {
    const k = `${row.org_id}\0${row.feature_key}`
    const list = overridesByOrgFeature.get(k) ?? []
    list.push({ role_key: row.role_key, enabled: Number(row.enabled) })
    overridesByOrgFeature.set(k, list)
  }

  const defaultOn = new Set(
    defaultRows.map((r) => `${r.org_type}\0${r.role_key}\0${r.feature_key}`),
  )

  const rows: FrozenGrantRow[] = []
  for (const org of orgs) {
    const roles = rolesForOrgType(Number(org.type))
    for (const role of roles) {
        for (const feature of FREEZE_FEATURE_KEYS) {
        const ovr = overridesByOrgFeature.get(`${org.id}\0${feature}`) ?? []
        let enabled = resolveFrozenEnabled(role, ovr, defaultOn, Number(org.type), feature)
        if (Number(org.type) === 0 && role === 'platform_admin') {
          enabled = true
        }
        rows.push({ orgId: org.id, roleKey: role, featureKey: feature, enabled })
      }
    }
  }
  return rows
}

export class OrgFeatureGrantFreeze1745645100070 implements MigrationInterface {
  name = 'OrgFeatureGrantFreeze1745645100070'

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`org_feature_grant\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`feature_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_feature_grant_org_role_feature\` (\`org_id\`, \`role_key\`, \`feature_key\`),
        CONSTRAINT \`FK_org_feature_grant_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)

    const orgs = (await queryRunner.query(
      `SELECT \`id\`, \`type\` FROM \`org\` WHERE \`deactivated_at\` IS NULL`,
    )) as { id: number; type: number }[]

    const overrideRows = (await queryRunner.query(
      `SELECT \`org_id\`, \`role_key\`, \`feature_key\`, \`enabled\` FROM \`org_feature_override\``,
    )) as { org_id: number; role_key: string; feature_key: string; enabled: number }[]

    const defaultRows = (await queryRunner.query(
      `SELECT \`org_type\`, \`role_key\`, \`feature_key\`, \`enabled\` FROM \`feature_default\` WHERE \`enabled\` = 1`,
    )) as { org_type: number; role_key: string; feature_key: string; enabled: number }[]

    const grantRows = buildFrozenGrantRows(orgs, overrideRows, defaultRows)
    const values: string[] = []
    const params: Array<number | string> = []
    for (const row of grantRows) {
      values.push('(?, ?, ?, ?, NOW(3), NOW(3))')
      params.push(row.orgId, row.roleKey, row.featureKey, row.enabled ? 1 : 0)
    }

    if (values.length > 0) {
      const chunk = 200
      for (let i = 0; i < values.length; i += chunk) {
        const sliceVals = values.slice(i, i + chunk)
        const sliceParams = params.slice(i * 4, (i + chunk) * 4)
        await queryRunner.query(
          `INSERT INTO \`org_feature_grant\` (\`org_id\`, \`role_key\`, \`feature_key\`, \`enabled\`, \`created_at\`, \`updated_at\`) VALUES ${sliceVals.join(',')}`,
          sliceParams,
        )
      }
    }

    await queryRunner.query(`DROP TABLE \`org_feature_override\``)
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE \`org_feature_override\` (
        \`id\` int NOT NULL AUTO_INCREMENT,
        \`org_id\` int NOT NULL,
        \`role_key\` varchar(40) NOT NULL,
        \`feature_key\` varchar(64) NOT NULL,
        \`enabled\` tinyint NOT NULL,
        \`created_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
        \`updated_at\` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
        PRIMARY KEY (\`id\`),
        UNIQUE KEY \`UQ_org_feature_override_org_role_feature\` (\`org_id\`, \`role_key\`, \`feature_key\`),
        CONSTRAINT \`FK_org_feature_override_org\` FOREIGN KEY (\`org_id\`) REFERENCES \`org\` (\`id\`) ON DELETE RESTRICT ON UPDATE RESTRICT
      ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
    `)
    await queryRunner.query(`DROP TABLE \`org_feature_grant\``)
  }
}
