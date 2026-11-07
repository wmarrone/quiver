import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { identityProbe } from './identityProbe.js'

describe('identityProbe (QVR-19-AC36)', () => {
  it('accepts the described instance and rejects a different server id', async () => {
    const conn: SqlConn = {
      query: async (sql) => {
        if (sql.includes('require_secure_transport'))
          return [[{ require_secure_transport: '1' }], []]
        return [[{ aurora_server_id: 'quiver-sanitize-20261028-abcd1234-1' }], []]
      },
    }
    await identityProbe(conn, 'quiver-sanitize-20261028-abcd1234-1')
    await expect(identityProbe(conn, 'someone-else')).rejects.toThrow(/aurora_server_id/)
    const open: SqlConn = {
      query: async () => [[{ require_secure_transport: '0' }], []],
    }
    await expect(identityProbe(open, 'quiver-sanitize-20261028-abcd1234-1')).rejects.toThrow(
      /secure transport/,
    )
    const on: SqlConn = {
      query: async (sql) => {
        if (sql.includes('require_secure_transport'))
          return [[{ require_secure_transport: 'ON' }], []]
        return [[{ aurora_server_id: 'quiver-sanitize-20261028-abcd1234-1' }], []]
      },
    }
    await identityProbe(on, 'quiver-sanitize-20261028-abcd1234-1')
    const missing: SqlConn = { query: async () => [[], []] }
    await expect(identityProbe(missing, 'quiver-sanitize-20261028-abcd1234-1')).rejects.toThrow(
      /secure transport/,
    )
  })
})
