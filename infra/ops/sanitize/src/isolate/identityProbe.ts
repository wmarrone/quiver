import { queryRows, type SqlConn } from '../schema-coverage/liveSchema.js'

/** Read-only. SELECT @@aurora_server_id must equal the gate's instance id. Runs before any write. */
export async function identityProbe(conn: SqlConn, instanceId: string): Promise<void> {
  const rows = await queryRows(conn, 'SELECT @@aurora_server_id AS aurora_server_id')
  if (rows[0]?.aurora_server_id !== instanceId)
    throw new Error('identity probe mismatch for @@aurora_server_id')
}
