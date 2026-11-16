import { isImpersonationOnlyAuthDomain } from '@quiver/types'
import { logInfo } from '../log.js'
import { asRow, type SqlConn } from '../sqlConn.js'

const ACTIVE_PLATFORM = `SELECT u.id AS id, u.org_id AS org_id FROM user u
INNER JOIN org o ON o.id = u.org_id
WHERE o.type = 0 AND u.deactivated_at IS NULL
ORDER BY u.id
LIMIT 1`

async function platformUser(conn: SqlConn): Promise<{ id: unknown; orgId: unknown }> {
  const rows = await conn.query(ACTIVE_PLATFORM)
  const row = rows.length === 0 ? undefined : asRow(rows[0])
  if (row?.id === undefined || row.org_id === undefined) throw new Error('no active Platform user')
  return { id: row.id, orgId: row.org_id }
}

function emailDomain(email: string): string {
  const at = email.lastIndexOf('@')
  const domain =
    at === -1
      ? ''
      : email
          .slice(at + 1)
          .trim()
          .toLowerCase()
  if (domain.length === 0 || domain === 'example.com' || isImpersonationOnlyAuthDomain(domain)) {
    throw new Error('dev operator refuses example.com')
  }
  return domain
}

async function pointAuthDomain(conn: SqlConn, orgId: unknown, domain: string): Promise<void> {
  const owned = await conn.query(
    'SELECT id AS id, org_id AS org_id FROM auth_domain WHERE domain = ? LIMIT 1',
    [domain],
  )
  const owner = owned.length === 0 ? undefined : asRow(owned[0])
  if (owner !== undefined && String(owner.org_id) !== String(orgId)) {
    throw new Error('auth domain belongs to another org')
  }
  const target =
    owner ??
    asRow(
      (
        await conn.query(
          `SELECT id AS id FROM auth_domain
            WHERE org_id = ? AND deactivated_at IS NULL AND sync_status = 'active'
            ORDER BY id LIMIT 1`,
          [orgId],
        )
      )[0],
    )
  if (target?.id === undefined) throw new Error('no active auth domain')
  await conn.query(
    `UPDATE auth_domain
        SET domain = ?, provider_type = 'cognito_native', cognito_idp_name = NULL,
            email_otp_login_enabled = 0, sync_status = 'active', deactivated_at = NULL
      WHERE id = ?`,
    [domain, target.id],
  )
}

async function ensureAdmin(conn: SqlConn, userId: unknown, orgId: unknown): Promise<void> {
  const rows = await conn.query(
    'SELECT user_id AS user_id FROM user_org_membership WHERE user_id = ? AND org_id = ?',
    [userId, orgId],
  )
  if (rows.length === 0) {
    await conn.query(
      `INSERT INTO user_org_membership (user_id, org_id, is_admin, is_provider, deactivated_at)
       VALUES (?, ?, 1, 0, NULL)`,
      [userId, orgId],
    )
    return
  }
  await conn.query(
    `UPDATE user_org_membership SET is_admin = 1, deactivated_at = NULL
      WHERE user_id = ? AND org_id = ?`,
    [userId, orgId],
  )
}

/** Points one Platform user at a local Cognito pool. Host check is the caller's. */
export async function applyDevOperator(
  conn: SqlConn,
  email: string,
  opts?: { probeOnly?: boolean },
): Promise<void> {
  const domain = emailDomain(email)
  const user = await platformUser(conn)
  if (opts?.probeOnly) return
  await pointAuthDomain(conn, user.orgId, domain)
  await conn.query('UPDATE user SET email = ?, cognito_sub = NULL, is_admin = 1 WHERE id = ?', [
    email,
    user.id,
  ])
  await ensureAdmin(conn, user.id, user.orgId)
  logInfo('dev operator linked', { userId: user.id })
}
