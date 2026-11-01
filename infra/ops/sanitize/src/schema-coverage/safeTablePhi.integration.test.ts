import mysql from 'mysql2/promise'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { loadLiveSchema, type SqlConn } from './liveSchema.js'
import { safeTablePhiFindings } from './safeTablePhi.js'

const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

describe.skipIf(!enabled)('safe table PHI signal on a live schema', () => {
  it('reports no person-signal column left on a safe table', async () => {
    const conn = await mysql.createConnection({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: required('DB_USER'),
      password: process.env.DB_PASSWORD ?? '',
      database: required('DB_NAME'),
    })
    const coverage: SqlConn = {
      query: (sql, params) => conn.query(sql, params) as Promise<[unknown, unknown]>,
    }
    try {
      const loaded = loadMap(
        fileURLToPath(new URL('../../classification-map.yaml', import.meta.url)),
      )
      const findings = safeTablePhiFindings(
        await loadLiveSchema(coverage),
        loaded.map.entries,
        loaded.map.safe_table_waivers ?? [],
      )
      expect(findings).toEqual([])
    } finally {
      await conn.end()
    }
  })
})
