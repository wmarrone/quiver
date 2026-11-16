import { requireClassB } from '../badValues/classB.js'
import { queryRows, type SqlConn } from '../schema-coverage/liveSchema.js'

/** Read-only. The clone must require TLS, and @@aurora_server_id must equal the gate's instance id. */
export async function identityProbe(conn: SqlConn, instanceId: string): Promise<void> {
  const tls = await queryRows(conn, 'SELECT @@require_secure_transport AS require_secure_transport')
  const transport = String(tls[0]?.require_secure_transport ?? '')
  if (transport !== '1' && transport !== 'ON') {
    requireClassB('identity_probe')
    throw new Error('identity probe requires secure transport')
  }
  const rows = await queryRows(conn, 'SELECT @@aurora_server_id AS aurora_server_id')
  if (rows[0]?.aurora_server_id !== instanceId)
    throw new Error('identity probe mismatch for @@aurora_server_id')
}
