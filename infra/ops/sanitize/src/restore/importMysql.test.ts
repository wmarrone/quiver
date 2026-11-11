import { EventEmitter } from 'node:events'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { reportFrame } from '../pack/packArchive.js'
import { importMysqlCli, readPackReport, restorePack, restoreTlsArgs } from './restorePack.js'

let exitCode = 1

const spawned = vi.hoisted(() => [] as string[][])
const imported = vi.hoisted(() => [] as Buffer[])

vi.mock('node:child_process', async (importOriginal) => {
  const actual = (await importOriginal()) as object
  return {
    ...actual,
    spawn: (_command: string, args: readonly string[]) => {
      spawned.push([...args])
      const child = new EventEmitter() as EventEmitter & {
        stdin: PassThrough
        stderr: PassThrough
        stdout: null
      }
      child.stdin = new PassThrough()
      child.stderr = new PassThrough()
      child.stdout = null
      child.stdin.on('data', (chunk: Buffer) => imported.push(Buffer.from(chunk)))
      child.stdin.on('finish', () => {
        child.stderr.emit('data', Buffer.from('x'.repeat(500)))
        child.stderr.emit('data', Buffer.from('y'))
        child.emit('close', exitCode)
      })
      return child
    },
  }
})

describe('restore TLS (QVR-121 C1)', () => {
  const target = { user: 'root', password: 'root', database: 'quiver_sanitize' }

  it('refuses a named host without a CA bundle and spawns nothing', async () => {
    const before = spawned.length
    const previous = process.env.DB_SSL_CA_PATH
    delete process.env.DB_SSL_CA_PATH
    try {
      await expect(
        importMysqlCli('unused.sql.gz', { ...target, host: 'db.internal.example' }),
      ).rejects.toThrow(/needs DB_SSL_CA_PATH/)
    } finally {
      if (previous !== undefined) process.env.DB_SSL_CA_PATH = previous
    }
    expect(spawned.length).toBe(before)
  })

  it('verifies identity against the bundle for a named host and stays plain on loopback', async () => {
    expect(restoreTlsArgs('127.0.0.1', '/opt/ca.pem')).toEqual([])
    expect(restoreTlsArgs('db.internal.example', '/opt/ca.pem')).toEqual([
      '--ssl-mode=VERIFY_IDENTITY',
      '--ssl-ca=/opt/ca.pem',
    ])
    expect(() => restoreTlsArgs('db.internal.example', '')).toThrow(/needs DB_SSL_CA_PATH/)
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-import-tls-'))
    const pack = join(dir, 'pack.sql.gz')
    writeFileSync(pack, gzipSync('SELECT 1;\n'))
    const previous = process.env.DB_SSL_CA_PATH
    process.env.DB_SSL_CA_PATH = '/opt/ca.pem'
    exitCode = 0
    try {
      await importMysqlCli(pack, { ...target, host: 'db.internal.example' })
    } finally {
      exitCode = 1
      if (previous === undefined) delete process.env.DB_SSL_CA_PATH
      else process.env.DB_SSL_CA_PATH = previous
    }
    const args = spawned.at(-1) ?? []
    expect(args).toContain('--ssl-mode=VERIFY_IDENTITY')
    expect(args).toContain('--ssl-ca=/opt/ca.pem')
  })
})

describe('importMysqlCli', () => {
  it('refuses a nonzero mysql exit and imports when the client exits 0', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sanitize-import-'))
    const body = gzipSync('SELECT 1;\n')
    const pack = join(dir, 'pack.sql.gz')
    const manifest = join(dir, 'manifest.json')
    writeFileSync(pack, body)
    const { createHash } = await import('node:crypto')
    const sha = createHash('sha256').update(body).digest('hex')
    writeFileSync(manifest, JSON.stringify({ sha256: sha }))
    imported.length = 0
    await expect(
      importMysqlCli(pack, {
        host: '127.0.0.1',
        user: 'root',
        password: 'root',
        database: 'quiver_sanitize',
      }),
    ).rejects.toThrow(/mysql import exited 1/)
    expect(Buffer.concat(imported).toString('utf8')).toBe('SELECT 1;\n')
    expect(spawned.flat().join(' ')).not.toContain('--password=')
    expect(spawned.flat().some((arg) => arg.startsWith('--defaults-extra-file='))).toBe(true)
    exitCode = 0
    const conn = {
      host: '127.0.0.1',
      query: async (sql: string) => {
        if (sql.includes('FROM user u')) return [{ id: 9, org_id: 1 }]
        if (sql.includes('WHERE domain')) return []
        if (sql.includes('FROM auth_domain')) return [{ id: 4 }]
        if (sql.includes('user_org_membership') && sql.startsWith('SELECT')) return [{ user_id: 9 }]
        return []
      },
    }
    await restorePack({
      packPath: pack,
      manifestPath: manifest,
      host: '127.0.0.1',
      devOperatorEmail: 'operator@example.invalid',
      mysql: { host: '127.0.0.1', user: 'root', password: 'root', database: 'quiver_sanitize' },
      conn,
    })
    await expect(
      restorePack({
        packPath: pack,
        manifestPath: manifest,
        host: '127.0.0.1',
        devOperatorEmail: 'operator@example.invalid',
      }),
    ).rejects.toThrow(/needs a connection/)
    imported.length = 0
    const framed = Buffer.concat([reportFrame('{"columns":[]}'), Buffer.from('SELECT 2;\n')])
    writeFileSync(pack, gzipSync(framed))
    await importMysqlCli(pack, {
      host: '127.0.0.1',
      user: 'root',
      password: 'root',
      database: 'quiver_sanitize',
    })
    expect(Buffer.concat(imported).toString('utf8')).toBe('SELECT 2;\n')
    expect(await readPackReport(pack)).toBe('{"columns":[]}')
    const written: string[] = []
    const write = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      written.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      const framedSha = (await import('node:crypto'))
        .createHash('sha256')
        .update(gzipSync(framed))
        .digest('hex')
      writeFileSync(manifest, JSON.stringify({ sha256: framedSha, source: 'local' }))
      await restorePack({
        packPath: pack,
        manifestPath: manifest,
        host: '127.0.0.1',
        printReport: true,
      })
    } finally {
      process.stdout.write = write
    }
    expect(written.join('')).toContain('{"columns":[]}')
  })
})
