import { gzipSync } from 'node:zlib'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { restorePack } from './restorePack.js'

function files(body: string, sha?: string): { packPath: string; manifestPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-restore-unit-'))
  const packPath = join(dir, 'pack.sql.gz')
  const gzip = gzipSync(body)
  writeFileSync(packPath, gzip)
  const manifestPath = join(dir, 'manifest.json')
  writeFileSync(
    manifestPath,
    JSON.stringify({ sha256: sha ?? createHash('sha256').update(gzip).digest('hex') }),
  )
  return { packPath, manifestPath }
}

describe('restorePack', () => {
  it('verifies, imports, and refuses a missing importer', async () => {
    const good = files('SELECT 1;')
    await restorePack({ ...good, host: '127.0.0.1', verifyOnly: true })
    let imported = 0
    await restorePack({
      ...good,
      host: '127.0.0.1',
      importPack: async () => {
        imported += 1
      },
    })
    expect(imported).toBe(1)
    await expect(restorePack({ ...good, host: '127.0.0.1' })).rejects.toThrow(/needs an importer/)
    await expect(
      restorePack({ ...files('SELECT 1;', 'aa'.repeat(32)), host: '127.0.0.1', verifyOnly: true }),
    ).rejects.toThrow(/mismatch/)
  })

  it('prints the pack source prominently, and unlabelled for an older pack (QVR-121 BH121P-3)', async () => {
    const lines: string[] = []
    const out = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      for (const source of ['prod-clone', 'local', undefined, 'bogus']) {
        const good = files('SELECT 1;')
        const manifest = JSON.parse(readFileSync(good.manifestPath, 'utf8')) as object
        writeFileSync(good.manifestPath, JSON.stringify({ ...manifest, source }))
        await restorePack({ ...good, host: '127.0.0.1', verifyOnly: true })
      }
    } finally {
      process.stdout.write = out
    }
    const banners = lines.filter((line) => line.startsWith('PACK SOURCE:'))
    expect(banners.map((line) => line.split(' ')[2])).toEqual([
      'PROD-CLONE',
      'LOCAL',
      'UNLABELLED',
      'UNLABELLED',
    ])
  })

  it('links one platform user on localhost', async () => {
    const good = files('SELECT 1;')
    const steps: string[] = []
    await restorePack({
      ...good,
      host: '::1',
      conn: {
        host: '::1',
        query: async (sql) => {
          steps.push(sql)
          if (sql.includes('FROM user u')) return [{ id: 1, org_id: 1 }]
          if (sql.includes('WHERE domain')) return []
          if (sql.includes('FROM auth_domain')) return [{ id: 3 }]
          if (sql.includes('user_org_membership') && sql.startsWith('SELECT'))
            return [{ user_id: 1 }]
          return []
        },
      },
      devOperatorEmail: 'operator@example.invalid',
      importPack: async () => {
        steps.push('import')
      },
    })
    expect(steps[0]).toBe('import')
    expect(steps[1]).toContain('ORDER BY u.id')
    expect(steps.some((sql) => sql.includes('cognito_sub = NULL'))).toBe(true)
    expect(steps.some((sql) => sql.includes('cognito_native'))).toBe(true)
    const refused: string[] = []
    await expect(
      restorePack({
        ...good,
        host: 'db.example',
        conn: {
          host: 'db.example',
          query: async (sql) => {
            refused.push(sql)
            return []
          },
        },
        devOperatorEmail: 'operator@example.invalid',
        importPack: async () => {
          refused.push('import')
        },
      }),
    ).rejects.toThrow(/non-local/)
    expect(refused).toEqual([])
  })
})
