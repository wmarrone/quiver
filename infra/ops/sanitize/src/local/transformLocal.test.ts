import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it } from 'vitest'
import { rowsFor, writeFixtureDir } from '../pipelineFixture.js'
import type { PipelineConn } from '../sanitizeConnection.js'
import { LOCAL_WARNING, transformLocal, type LocalDeps } from './transformLocal.js'

const PEPPER = 'p'.repeat(32)

interface Recording {
  conn: PipelineConn & { close: () => Promise<void> }
  sql: string[]
  closed: () => number
}

function recordingConn(
  identity: { hostname?: string; comment?: string; version?: string; aurora?: 'ok' | 'other' } = {},
): Recording {
  const sql: string[] = []
  let closed = 0
  const conn = {
    host: '127.0.0.1',
    close: async () => {
      closed += 1
    },
    query: async (
      statement: string,
      values?: readonly unknown[],
    ): Promise<[unknown[], unknown]> => {
      sql.push(statement)
      if (statement.includes('@@aurora_server_id')) {
        if (identity.aurora === 'ok') return [[{ aurora_server_id: 'writer-1' }], []]
        throw Object.assign(new Error('Unknown system variable'), {
          errno: identity.aurora === 'other' ? 1045 : 1193,
        })
      }
      if (statement.includes('@@hostname')) {
        return [
          [
            {
              hostname: identity.hostname ?? 'laptop',
              version_comment: identity.comment ?? 'MySQL Community Server - GPL',
              version: identity.version ?? '8.0.39',
            },
          ],
          [],
        ]
      }
      return [rowsFor(statement, values ?? [], 'server-1'), []]
    },
    streamQuery: async function* streamQuery() {},
  }
  return { conn, sql, closed: () => closed }
}

function goodEnv(): Record<string, string> {
  return {
    SANITIZE_LOCAL_PEPPER: PEPPER,
    SANITIZE_DATABASE: 'scratch_local',
    SANITIZE_DB_USER: 'root',
    SANITIZE_DB_PASSWORD: 'pw',
  }
}

function deps(rec: Recording, connects: { n: number }): LocalDeps {
  const paths = writeFixtureDir()
  return {
    connect: async () => {
      connects.n += 1
      return rec.conn
    },
    mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
    mapPath: paths.mapPath,
    determinationPath: paths.determinationPath,
    sanitizerCommit: '0'.repeat(40),
    port: () => 3306,
    populations: { '000': 100 },
    spawnDump: () => Readable.from(['CREATE TABLE t (id INT);\n']),
    documents: {
      migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
      columns: { tables: {} },
      commit: null,
    },
  }
}

function writes(sql: readonly string[]): string[] {
  return sql.filter((statement) => !/^SELECT @@/.test(statement))
}

async function refuses(
  env: Record<string, string>,
  message: RegExp,
  rec = recordingConn(),
  argv: string[] = ['--local'],
): Promise<{ connects: number; sql: string[] }> {
  const connects = { n: 0 }
  await expect(transformLocal(argv, env, deps(rec, connects))).rejects.toThrow(message)
  return { connects: connects.n, sql: rec.sql }
}

describe('transformLocal refusals (QVR-121 A3-A6)', () => {
  it('refuses a non-local host before reading anything else, and never connects', async () => {
    for (const host of ['db.internal.example', '/tmp/mysql.sock', '10.0.0.5']) {
      const seen = await refuses(
        { ...goodEnv(), SANITIZE_DB_HOST: host, SANITIZE_LOCAL_PEPPER: 'short' },
        /non-local host/,
      )
      expect(seen.connects).toBe(0)
      expect(seen.sql).toEqual([])
    }
  })

  it('refuses a missing or short pepper, counting bytes, before the database check', async () => {
    for (const pepper of [undefined, '', 'p'.repeat(31), 'é'.repeat(15)]) {
      const env: Record<string, string> = { ...goodEnv(), SANITIZE_DATABASE: 'quiver_dev' }
      if (pepper === undefined) delete env.SANITIZE_LOCAL_PEPPER
      else env.SANITIZE_LOCAL_PEPPER = pepper
      const seen = await refuses(env, /SANITIZE_LOCAL_PEPPER/)
      expect(seen.connects).toBe(0)
    }
  })

  it('refuses an unset database, quiver and quiver_dev, and an unsafe name', async () => {
    const unset = { ...goodEnv() } as Record<string, string>
    delete unset.SANITIZE_DATABASE
    expect((await refuses(unset, /requires SANITIZE_DATABASE/)).connects).toBe(0)
    for (const name of ['quiver', 'quiver_dev']) {
      const seen = await refuses({ ...goodEnv(), SANITIZE_DATABASE: name }, /application database/)
      expect(seen.connects).toBe(0)
    }
    await refuses({ ...goodEnv(), SANITIZE_DATABASE: 'x; DROP DATABASE y' }, /unsafe identifier/)
  })

  it('refuses a missing database password and a bad pack-out before connecting', async () => {
    const env = { ...goodEnv() } as Record<string, string>
    delete env.SANITIZE_DB_PASSWORD
    expect((await refuses(env, /SANITIZE_DB_PASSWORD/)).connects).toBe(0)
    const seen = await refuses(goodEnv(), /--pack-out requires a directory/, recordingConn(), [
      '--local',
      '--pack-out',
    ])
    expect(seen.connects).toBe(0)
  })

  it('runs only probes, then refuses, for an Aurora or cloud-looking server', async () => {
    const cases: Array<[Parameters<typeof recordingConn>[0], RegExp]> = [
      [{ aurora: 'ok' }, /Aurora server/],
      [{ aurora: 'other' }, /aurora probe/],
      [{ hostname: 'prod.cluster-x.rds.amazonaws.com' }, /looks like RDS/],
      [{ comment: 'Source distribution (Aurora)' }, /looks like RDS/],
      [{ version: '8.0.mysql_aurora.3.05.2' }, /looks like RDS/],
    ]
    for (const [identity, message] of cases) {
      const rec = recordingConn(identity)
      const seen = await refuses(goodEnv(), message, rec)
      expect(seen.connects).toBe(1)
      expect(writes(rec.sql)).toEqual([])
      expect(rec.closed()).toBe(1)
    }
  })
})

describe('transformLocal documents', () => {
  it('refuses an extra applied migration when documents are the committed files', async () => {
    const connects = { n: 0 }
    const rec = recordingConn()
    const local = deps(rec, connects)
    delete local.documents
    const outDir = join(mkdtempSync(join(tmpdir(), 'sanitize-local-')), 'out')
    await expect(
      transformLocal(['--local', '--pack-out', outDir], goodEnv(), local),
    ).rejects.toThrow(/schema_mismatch/)
  })
})

describe('transformLocal success (QVR-121 A2)', () => {
  it('warns first, then writes a local-labelled pack and closes the connection', async () => {
    const outDir = join(mkdtempSync(join(tmpdir(), 'sanitize-local-')), 'out')
    const lines: string[] = []
    const out = process.stdout.write
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    const rec = recordingConn()
    try {
      const result = await transformLocal(
        ['--local', '--pack-out', outDir],
        goodEnv(),
        deps(rec, { n: 0 }),
      )
      expect(result.smoke).toBe('pass')
    } finally {
      process.stdout.write = out
    }
    expect(lines[0]).toContain(LOCAL_WARNING)
    const names = readdirSync(outDir).sort()
    expect(names).toHaveLength(2)
    expect(names.every((name) => name.startsWith('local-'))).toBe(true)
    const manifestName = names.find((name) => name.endsWith('.manifest.json')) ?? ''
    const manifest = JSON.parse(readFileSync(join(outDir, manifestName), 'utf8')) as {
      source: string
    }
    expect(manifest.source).toBe('local')
    expect(rec.closed()).toBe(1)
    expect(rec.sql.slice(0, 2).every((sql) => sql.startsWith('SELECT @@'))).toBe(true)
    const stopped = recordingConn()
    const stoppedResult = await transformLocal(
      ['--local', '--stop-after', 'preflight'],
      goodEnv(),
      deps(stopped, { n: 0 }),
    )
    expect(stoppedResult.smoke).toBe('not_run')
    expect(stoppedResult.packKey).toBeNull()
    await expect(
      transformLocal(
        ['--local', '--stop-after', 'later'],
        goodEnv(),
        deps(recordingConn(), { n: 0 }),
      ),
    ).rejects.toThrow(/stop-after/)
  })
})
