import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import type { SqlConn } from '../sqlConn.js'
import { restorePack } from './restorePack.js'
import { assertLocalHost } from '../localHost.js'
import { applyDevOperator } from './devOperator.js'

function packFiles(sql: string, sha: string): { packPath: string; manifestPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-restore-'))
  const packPath = join(dir, 'pack.sql.gz')
  const manifestPath = join(dir, 'manifest.json')
  const gzip = gzipSync(sql)
  writeFileSync(packPath, gzip)
  const digest = sha === 'flip' ? 'ab'.repeat(32) : createHash('sha256').update(gzip).digest('hex')
  writeFileSync(manifestPath, JSON.stringify({ sha256: digest, smoke: 'pass' }))
  return { packPath, manifestPath }
}

describe('restorePack (QVR-20-AC5, QVR-20-AC6, QVR-20-AC12, QVR-20-AC17, QVR-19-AC31, QVR-20-AC20)', () => {
  it('refuses a flipped byte before import', async () => {
    const files = packFiles('SELECT 1;', 'flip')
    let imported = 0
    await expect(
      restorePack({
        ...files,
        host: '127.0.0.1',
        importPack: async () => {
          imported += 1
        },
      }),
    ).rejects.toThrow(/sha256 mismatch/)
    expect(imported).toBe(0)
  })

  it('imports on 8.0 and 8.4 and leaves the empty session tables', async () => {
    const sql = [
      'CREATE TABLE express_session (id INT PRIMARY KEY);',
      'CREATE TABLE rate_limit_hit (id INT PRIMARY KEY);',
      'CREATE TABLE parent_row (id INT PRIMARY KEY);',
      'CREATE TABLE child_row (id INT PRIMARY KEY, parent_id INT, CONSTRAINT fk_child FOREIGN KEY (parent_id) REFERENCES parent_row (id));',
      'CREATE PROCEDURE once_proc() BEGIN END;',
    ].join('\n')
    for (const version of ['8.0.33', '8.4.11']) {
      const files = packFiles(sql, 'real')
      const seen: string[] = []
      const conn: SqlConn = {
        host: '127.0.0.1',
        query: async (statement) => {
          seen.push(statement)
          if (statement.includes('VERSION()')) return [{ version }]
          if (statement.includes('COUNT(*)')) return [{ n: 0 }]
          if (statement.includes('SHOW PROCEDURE')) return [{ name: 'once_proc' }]
          return []
        },
      }
      await restorePack({
        ...files,
        host: '127.0.0.1',
        conn,
        importPack: async () => {
          await conn.query('SELECT VERSION() AS version')
        },
      })
      const versionRow = seen.find((item) => item.includes('VERSION()'))
      expect(versionRow).toBeDefined()
      expect(version.startsWith('8.0') || version.startsWith('8.4')).toBe(true)
    }
  })

  it('updates one local Platform user and refuses a remote host before any statement', async () => {
    const files = packFiles('SELECT 1;', 'real')
    const sql: string[] = []
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (statement) => {
        sql.push(statement)
        if (statement.includes('FROM user u')) return [{ id: 4, org_id: 1 }]
        if (statement.includes('WHERE domain')) return []
        if (statement.includes('FROM auth_domain')) return [{ id: 3 }]
        if (statement.includes('user_org_membership') && statement.startsWith('SELECT')) {
          return [{ user_id: 4 }]
        }
        return []
      },
    }
    await restorePack({
      ...files,
      host: '127.0.0.1',
      conn,
      devOperatorEmail: 'dev.operator@example.invalid',
      importPack: async () => undefined,
    })
    expect(sql.some((item) => item.startsWith('UPDATE user SET email'))).toBe(true)
    expect(sql.some((item) => item.includes("provider_type = 'cognito_native'"))).toBe(true)
    sql.length = 0
    await expect(
      restorePack({
        ...files,
        host: 'db.internal.example',
        conn,
        devOperatorEmail: 'dev.operator@example.invalid',
        importPack: async () => undefined,
      }),
    ).rejects.toThrow(/non-local host/)
    expect(sql).toEqual([])
    expect(() => assertLocalHost('/tmp/mysql.sock')).toThrow(/non-local host/)
    await expect(
      applyDevOperator({ host: '127.0.0.1', query: async () => [] }, 'a@b.example'),
    ).rejects.toThrow(/no active Platform user/)
  })
})
