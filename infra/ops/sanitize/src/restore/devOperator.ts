import { logInfo } from '../log.js'
import { asRow, type SqlConn } from '../sqlConn.js'

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])

export function assertLocalHost(host: string): void {
  if (LOCAL_HOSTS.has(host) || host.startsWith('/')) return
  throw new Error('dev-operator refuses a non-local host')
}

const ACTIVE_PLATFORM = `SELECT u.id AS id FROM user u
INNER JOIN org o ON o.id = u.org_id
WHERE o.type = 0 AND u.deactivated_at IS NULL
ORDER BY u.id
LIMIT 1`

async function platformUserId(conn: SqlConn): Promise<unknown> {
  const rows = await conn.query(ACTIVE_PLATFORM)
  const id = rows.length === 0 ? undefined : asRow(rows[0]).id
  if (id === undefined) throw new Error('no active Platform user')
  return id
}

/** Sets one active Platform user's email and clears cognito_sub. Host check is the caller's. */
export async function applyDevOperator(
  conn: SqlConn,
  email: string,
  opts?: { probeOnly?: boolean },
): Promise<void> {
  const id = await platformUserId(conn)
  if (opts?.probeOnly) return
  await conn.query('UPDATE user SET email = ?, cognito_sub = NULL WHERE id = ?', [email, id])
  logInfo('dev operator linked', { userId: id })
}
