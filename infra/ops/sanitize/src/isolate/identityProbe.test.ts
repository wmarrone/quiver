import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../schema-coverage/liveSchema.js'
import { identityProbe } from './identityProbe.js'

describe('identityProbe (QVR-19-AC36)', () => {
  it('accepts the described instance and rejects a different server id', async () => {
    const conn: SqlConn = {
      query: async () => [[{ aurora_server_id: 'quiver-sanitize-20261028-abcd1234-1' }], []],
    }
    await identityProbe(conn, 'quiver-sanitize-20261028-abcd1234-1')
    await expect(identityProbe(conn, 'someone-else')).rejects.toThrow(/aurora_server_id/)
  })
})
