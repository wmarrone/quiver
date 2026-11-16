import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { connectMysql } from './connectMysql.js'

const created: unknown[] = []
let ended = 0

vi.mock('mysql2/promise', () => ({
  default: {
    createConnection: async (options: unknown) => {
      created.push(options)
      return {
        query: async () => [[{ id: 1 }], []],
        end: async () => {
          ended += 1
        },
        connection: { query: () => ({ stream: () => (async function* rows() {})() }) },
      }
    },
  },
}))

describe('connectMysql', () => {
  it('returns a tuple query and a stream', async () => {
    const conn = await connectMysql({
      host: '127.0.0.1',
      user: 'root',
      password: 'root',
      database: 'quiver_sanitize',
    })
    await expect(conn.query('SELECT 1')).resolves.toEqual([[{ id: 1 }], []])
    const rows = []
    for await (const row of conn.streamQuery('SELECT 1')) rows.push(row)
    expect(rows).toEqual([])
    expect(conn.host).toBe('127.0.0.1')
    expect((created.at(-1) as { port?: number }).port).toBeUndefined()
    await conn.close()
    expect(ended).toBe(1)
    await connectMysql({ host: '127.0.0.1', port: 3307, user: 'u', password: 'p', database: 'd' })
    expect((created.at(-1) as { port?: number }).port).toBe(3307)
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-ca-'))
    const caPath = join(dir, 'ca.pem')
    writeFileSync(caPath, '-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n')
    const previous = process.env.DB_SSL_CA_PATH
    process.env.DB_SSL_CA_PATH = caPath
    try {
      await connectMysql({
        host: 'clone.example',
        user: 'quiver_admin',
        password: 'secret',
        database: 'quiver',
      })
    } finally {
      if (previous === undefined) delete process.env.DB_SSL_CA_PATH
      else process.env.DB_SSL_CA_PATH = previous
    }
    const tls = created.at(-1) as {
      ssl?: { ca?: string; rejectUnauthorized?: boolean }
      timezone?: string
      dateStrings?: string[]
    }
    expect(tls.ssl?.rejectUnauthorized).toBe(true)
    expect(tls.ssl?.ca).toContain('BEGIN CERTIFICATE')
    expect(tls.timezone).toBe('Z')
    expect(tls.dateStrings).toEqual(['DATE'])
  })
})
