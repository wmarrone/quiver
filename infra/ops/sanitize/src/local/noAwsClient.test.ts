import { mkdtempSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'

// Every SDK client class the package uses now throws when built. Local mode must still succeed,
// which proves it constructs none of them (QVR-121 A4, F4).
vi.mock('@aws-sdk/client-ecs', async (original) => ({
  ...(await original<object>()),
  ECSClient: class {
    constructor() {
      throw new Error('AWS client constructed: ECS')
    }
  },
}))
vi.mock('@aws-sdk/client-rds', async (original) => ({
  ...(await original<object>()),
  RDSClient: class {
    constructor() {
      throw new Error('AWS client constructed: RDS')
    }
  },
}))
vi.mock('@aws-sdk/client-s3', async (original) => ({
  ...(await original<object>()),
  S3Client: class {
    constructor() {
      throw new Error('AWS client constructed: S3')
    }
  },
}))
vi.mock('@aws-sdk/client-secrets-manager', async (original) => ({
  ...(await original<object>()),
  SecretsManagerClient: class {
    constructor() {
      throw new Error('AWS client constructed: Secrets Manager')
    }
  },
}))
vi.mock('@aws-sdk/client-cloudwatch-logs', async (original) => ({
  ...(await original<object>()),
  CloudWatchLogsClient: class {
    constructor() {
      throw new Error('AWS client constructed: CloudWatch Logs')
    }
  },
}))

vi.mock('@aws-sdk/client-sts', async (original) => ({
  ...(await original<object>()),
  STSClient: class {
    constructor() {
      throw new Error('AWS client constructed: STS')
    }
  },
}))

import { S3Client } from '@aws-sdk/client-s3'
import { rowsFor, writeFixtureDir } from '../pipelineFixture.js'
import { transformLocal } from './transformLocal.js'

describe('local mode builds no AWS client (QVR-121 A4)', () => {
  it('the guard is real: constructing a client throws', () => {
    expect(() => new S3Client({})).toThrow(/AWS client constructed/)
  })

  it('runs end to end on a fake connection while every constructor throws', async () => {
    const paths = writeFixtureDir()
    const outDir = join(mkdtempSync(join(tmpdir(), 'sanitize-noaws-')), 'out')
    const result = await transformLocal(
      ['--local', '--pack-out', outDir],
      {
        SANITIZE_LOCAL_PEPPER: 'p'.repeat(32),
        SANITIZE_DATABASE: 'scratch_local',
        SANITIZE_DB_PASSWORD: 'pw',
      },
      {
        connect: async () => ({
          host: '127.0.0.1',
          query: async (sql, params): Promise<[unknown[], unknown]> => {
            if (sql.includes('@@aurora_server_id')) {
              throw Object.assign(new Error('Unknown system variable'), { errno: 1193 })
            }
            if (sql.includes('@@hostname')) {
              return [
                [{ hostname: 'laptop', version_comment: 'MySQL Community', version: '8.0.39' }],
                [],
              ]
            }
            return [rowsFor(sql, params ?? [], 'server-1'), []]
          },
          streamQuery: async function* streamQuery() {},
        }),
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
      },
    )
    expect(result.smoke).toBe('pass')
    expect(readdirSync(outDir)).toHaveLength(2)
  })
})
