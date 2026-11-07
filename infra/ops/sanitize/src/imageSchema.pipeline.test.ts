import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fixtureAudit, rowsFor, runWritableFixture, writeFixtureDir } from './pipelineFixture.js'
import { loadLocalDocuments, sanitizePackageRoot } from './pin/imageSchema.js'
import { sanitizeConnection } from './sanitizeConnection.js'

vi.mock('./pin/imageSchema.js', async (importOriginal) => {
  const actual = (await importOriginal()) as Record<string, unknown> & {
    loadLocalDocuments: (root: string) => unknown
    sanitizePackageRoot: () => string
  }
  return {
    ...actual,
    loadCloudDocuments: () => actual.loadLocalDocuments(actual.sanitizePackageRoot()),
  }
})

const ORG = `
  - table: org
    class: safe
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Safe table for the column added after the gate.
`

describe('schema documents (QVR-151 R11)', () => {
  it('refuses a safe column added after the gate and does not pack', async () => {
    let dumped = false
    await expect(
      runWritableFixture(undefined, undefined, {
        columnAfterGate: true,
        mapSuffix: ORG,
        spawnDump: () => {
          dumped = true
          return Readable.from(['CREATE TABLE t (id INT);\n'])
        },
      }),
    ).rejects.toThrow(/safe_column_unknown/)
    expect(dumped).toBe(false)
    expect(fixtureAudit.some((entry) => entry.line.event === 'run.final')).toBe(true)
    const checks = fixtureAudit.filter((entry) => entry.line.event === 'run.check')
    const refused = checks[checks.length - 1]
    expect(refused?.line).toMatchObject({
      migration_head: '1700000000000',
      migration_names: 'match',
      safe_columns: 'mismatch',
      reason: 'safe_column_unknown',
    })
    const final = fixtureAudit.find((entry) => entry.line.event === 'run.final')
    expect(final?.line.task_id).toBe(checks[0]?.line.task_id)
    expect(final?.line.digest).toBe(checks[0]?.line.digest)
    expect(checks[1]?.line.task_id).toBe(checks[0]?.line.task_id)
    expect(checks[1]?.line.digest).toBe(checks[0]?.line.digest)
  })

  it('reports schema_mismatch when typeorm_migrations is missing', async () => {
    const paths = writeFixtureDir()
    await expect(
      sanitizeConnection(
        {
          host: '127.0.0.1',
          query: async (sql, params) => {
            if (sql.includes('typeorm_migrations')) {
              throw Object.assign(new Error('missing table'), {
                code: 'ER_NO_SUCH_TABLE',
                errno: 1146,
              })
            }
            return [rowsFor(sql, params ?? [], 'server-1'), []]
          },
          streamQuery: async function* streamQuery() {},
        },
        {
          runId: '20261028-abcd1234',
          asOf: new Date('2026-10-28T12:00:00Z'),
          source: 'local',
          mapPath: paths.mapPath,
          determinationPath: paths.determinationPath,
          mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
          getPepper: async () => 'p'.repeat(32),
          sanitizerCommit: 'b'.repeat(40),
          clone: { id: 'local', kind: 'none' },
          mysql: { host: '127.0.0.1', user: 'root', password: 'pw', database: 'scratch' },
          pack: { kind: 'file', outDir: '/tmp/unused' },
          documents: {
            migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
            columns: { tables: {} },
            commit: null,
          },
        },
        { jsonWalkMs: 0, smoke: 'not_run', packKey: null, packSha256: null },
      ),
    ).rejects.toThrow(
      expect.objectContaining({ message: 'schema_mismatch', migrationHead: 'unreadable' }),
    )
  })

  it('records the live head when the applied set does not match', async () => {
    await expect(
      runWritableFixture(undefined, undefined, { extraMigration: true }),
    ).rejects.toThrow(/schema_mismatch/)
    const checks = fixtureAudit.filter((entry) => entry.line.event === 'run.check')
    expect(checks[1]?.line).toMatchObject({
      migration_head: '1700000000001',
      migration_names: 'mismatch',
      safe_columns: 'unread',
      reason: 'schema_mismatch',
    })
  })

  it('records the head the connection loaded when the caller passes no documents', async () => {
    const loaded = loadLocalDocuments(sanitizePackageRoot())
    await runWritableFixture('coverage', undefined, { omitDocuments: true })
    const checks = fixtureAudit.filter((entry) => entry.line.event === 'run.check')
    expect(checks[1]?.line.migration_head).toBe(loaded.migrations.head)
    expect(checks[1]?.line.migration_names).toBe('match')
  })

  it('the generator reads typeorm_migrations and the committed set omits the unregistered migration', () => {
    const source = readFileSync(new URL('./pin/generateImageSchema.ts', import.meta.url), 'utf8')
    expect(source).toContain('typeorm_migrations')
    expect(source.includes('src/migrations')).toBe(false)
    expect(source.includes('readdir')).toBe(false)
    const baked = JSON.parse(
      readFileSync(new URL('../image-migrations.json', import.meta.url), 'utf8'),
    ) as { names: string[] }
    expect(baked.names).not.toContain('ArrowSpeechIndexViewerFeature1745645100036')
  })
})
