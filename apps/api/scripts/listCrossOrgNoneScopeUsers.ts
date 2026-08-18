/**
 * Read-only: list users whose home non-clinical scope is `none` on a practice
 * (or practice-group) org. After the X-Org-Context tightening those users stay
 * `none` under a target org instead of becoming unrestricted.
 *
 *   pnpm --filter @quiver/api exec tsx scripts/listCrossOrgNoneScopeUsers.ts
 */
import 'dotenv/config'
import 'reflect-metadata'
import { AppDataSource } from '../src/db/data-source'

async function main(): Promise<void> {
  await AppDataSource.initialize()
  const rows: Array<{
    user_id: number
    email: string
    org_id: number
    org_slug: string
    org_type: number
    is_practice_group: number
  }> = await AppDataSource.query(`
    SELECT
      m.user_id,
      u.email,
      m.org_id,
      o.slug AS org_slug,
      o.type AS org_type,
      o.is_practice_group
    FROM user_org_membership m
    INNER JOIN \`user\` u ON u.id = m.user_id
    INNER JOIN org o ON o.id = m.org_id
    WHERE m.deactivated_at IS NULL
      AND u.deactivated_at IS NULL
      AND o.deactivated_at IS NULL
      AND m.nonclinical_scope = 0
      AND (o.type IN (2, 3) OR o.is_practice_group = 1)
    ORDER BY o.slug, u.email
  `)
  console.log(`affected_memberships=${rows.length}`)
  for (const row of rows) {
    console.log(
      `${row.email}\tuser=${row.user_id}\torg=${row.org_slug}\ttype=${row.org_type}\tpg=${row.is_practice_group}`,
    )
  }
  await AppDataSource.destroy()
}

void main()
