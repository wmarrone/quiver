import { ECSClient, ListTasksCommand } from '@aws-sdk/client-ecs'
import {
  CreateDBInstanceCommand,
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  DescribeDBInstancesCommand,
  ModifyDBClusterCommand,
  RDSClient,
  RestoreDBClusterToPointInTimeCommand,
} from '@aws-sdk/client-rds'
import { S3Client } from '@aws-sdk/client-s3'
import { SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { mockClient } from 'aws-sdk-client-mock'
import { Readable } from 'node:stream'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { fixtureAddendumPin } from './badValues/addendum.js'
import { loadMap } from './map/loadMap.js'
import { runPipeline } from './runPipeline.js'
import { signedDetermination } from './testSetup/signedDetermination.js'
import type { DumpStream } from './pack/packDump.js'
import { passingPinParts } from './pin/passingPin.js'
import { fixtureAudit, fixtureClients, runWritableFixture } from './pipelineFixture.js'

const mapPath = fileURLToPath(new URL('../classification-map.yaml', import.meta.url))
const loadedMap = loadMap(mapPath)
const determinationPath = signedDetermination(loadedMap.mapSha256, loadedMap.map.map_version)
const runId = '20261028-abcd1234'

function cloneBody() {
  return {
    DBClusterIdentifier: `quiver-sanitize-${runId}`,
    CloneGroupId: 'group-1',
    DeletionProtection: false,
    Status: 'available',
    Endpoint: 'clone.example.rds.amazonaws.com',
    BackupRetentionPeriod: 1,
    CopyTagsToSnapshot: false,
    VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-1' }],
    StorageEncrypted: true,
    KmsKeyId: 'arn:aws:kms:us-east-2:1:key/source',
    DBClusterParameterGroup: 'quiver-sanitize-cluster',
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:run-id', Value: runId },
      { Key: 'quiver:ttl', Value: '2026-10-28T12:30:00Z' },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: `quiver-sanitize-${runId}-1` }],
  }
}

describe('runPipeline stop-after gate (QVR-19-AC46)', () => {
  it('does not change the master password when the run stops at the gate', async () => {
    const rds = mockClient(RDSClient)
    const ecs = mockClient(ECSClient)
    let described = 0
    rds.on(DescribeDBClustersCommand).callsFake((request) => {
      if (request.DBClusterIdentifier === 'quiver-prod-aurora') {
        return {
          DBClusters: [
            {
              KmsKeyId: 'arn:aws:kms:us-east-2:1:key/source',
              DBClusterMembers: [
                { DBInstanceIdentifier: 'quiver-prod-aurora-1', IsClusterWriter: true },
              ],
            },
          ],
        }
      }
      described += 1
      return described === 1 ? { DBClusters: [] } : { DBClusters: [cloneBody()] }
    })
    rds.on(DescribeDBInstancesCommand).resolves({
      DBInstances: [
        {
          DBInstanceStatus: 'available',
          DBInstanceClass: 'db.r6g.large',
          PerformanceInsightsEnabled: false,
          MonitoringInterval: 0,
          PubliclyAccessible: false,
          DBParameterGroups: [{ DBParameterGroupName: 'quiver-sanitize-instance' }],
        },
      ],
    })
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({})
    rds.on(CreateDBInstanceCommand).resolves({})
    rds.on(DeleteDBInstanceCommand).resolves({})
    rds.on(DeleteDBClusterCommand).resolves({})
    ecs.on(ListTasksCommand).resolves({ taskArns: ['arn:aws:ecs:us-east-2:1:task/c/self'] })
    const hex64 = 'a'.repeat(64)
    await runPipeline(
      {
        rds: new RDSClient({}),
        ecs: new ECSClient({}),
        taskIdentity: async () => ({
          cluster: 'quiver-sanitize',
          taskArn: 'arn:aws:ecs:us-east-2:1:task/c/self',
        }),
        ...passingPinParts(runId, 'arn:aws:ecs:us-east-2:1:task/c/self'),
        secrets: new SecretsManagerClient({}),
        s3: new S3Client({}),
        connect: () => Promise.reject(new Error('connect must not run')),
        audit: { write: async (stream, line) => void fixtureAudit.push({ stream, line }) },
        pepperSecretId: 'sanitize-pepper',
        mapPath,
        determinationPath,
        addendumPin: fixtureAddendumPin(),
        securityGroupId: 'sg-1',
        subnetGroupName: 'quiver-prod-aurora',
        bucket: 'packs',
        kmsKeyId: 'alias/central',
        sanitizerCommit: 'b'.repeat(40),
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        censusEdition: '2020 Census DHC Table P1',
        censusSha256: hex64,
        mysqldumpVersion: async () => 'mysqldump  Ver 8.0.40',
        database: 'quiver_sanitize',
        dbUser: 'sanitize',
        sleep: async () => undefined,
      },
      { runId, stopAfter: 'gate', asOf: new Date('2026-10-28T12:00:00Z') },
    )
    expect(rds.commandCalls(ModifyDBClusterCommand)).toHaveLength(0)
    expect(rds.commandCalls(RestoreDBClusterToPointInTimeCommand)).toHaveLength(1)
    expect(fixtureAudit.map((entry) => entry.line.event)).toEqual([
      'run.check',
      'run.start',
      'run.final',
    ])
    expect(fixtureAudit.map((entry) => entry.line.task_id)).toEqual(['self', 'self', 'self'])
    expect(fixtureAudit[2]?.line).toMatchObject({
      outcome: 'success',
      stop_after: 'gate',
      teardown: 'ok',
    })
  })

  it('writes secrets, drops the trigger, and keeps generated columns out of SET', async () => {
    const run = await runWritableFixture()
    const updates = run.sql.filter((sql) => sql.includes('SET'))
    expect(updates.join('\n')).not.toContain('owner_active_target')
    expect(updates.join('\n')).not.toContain('mystery_gen')
    expect(run.sql.some((sql) => sql.includes('NOT IN (-1, 0)'))).toBe(true)
    expect(run.sql.some((sql) => sql.includes('DROP TRIGGER IF EXISTS'))).toBe(true)
    expect(run.sql.some((sql) => sql.includes('DELETE FROM `session_row`'))).toBe(true)
    const flat = run.params.flat()
    expect(flat).toContain('{}')
    expect(flat).toContain('')
    expect(flat.some((value) => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value))).toBe(
      true,
    )
    expect(run.sql.some((sql) => sql.includes('revoked_at'))).toBe(true)
    expect(run.params.some((row) => row.includes('cognito_native'))).toBe(true)
    const authUpdates = run.sql
      .map((sql, index) => ({ sql, params: run.params[index] ?? [] }))
      .filter((item) => item.sql.includes('UPDATE auth_domain'))
    expect(authUpdates.some((item) => item.params.at(-1) === '2')).toBe(true)
    expect(authUpdates.every((item) => item.params.at(-1) !== '1')).toBe(true)
    expect(run.sql.some((sql) => sql.includes('information_schema_stats_expiry'))).toBe(true)
    expect(
      run.sql.some(
        (sql) =>
          (sql.includes('`state`') && sql.includes('`country`') === false) ||
          sql.includes('`country`'),
      ),
    ).toBe(true)
  })

  it('covers an unavailable copy-on-write, a missing describe, and a non-error failure', async () => {
    await expect(
      runWritableFixture(undefined, undefined, { mode: 'unavailable' }),
    ).rejects.toMatchObject({ name: 'CopyOnWriteUnavailableError' })
    await runWritableFixture(undefined, undefined, {
      omitAsOf: true,
      omitPopulations: true,
    })
    await expect(runWritableFixture(undefined, undefined, { mode: 'missing' })).rejects.toThrow(
      /described clone is missing/,
    )
    await expect(runWritableFixture(undefined, undefined, { connectThrow: 'boom' })).rejects.toBe(
      'boom',
    )
  })

  it('rejects a truncated dump and still tears down and audits (QVR-20-AC9)', async () => {
    const keys: string[] = []
    const failed = runWritableFixture(undefined, undefined, {
      onPackKey: (key) => keys.push(key),
      spawnDump: () => {
        const stdout = Readable.from(['INSERT INTO t VALUES (1);\n']) as DumpStream
        stdout.exitCode = Promise.resolve(1)
        return stdout
      },
    })
    await expect(failed).rejects.toThrow(/mysqldump exited 1/)
    expect(keys.some((key) => key.endsWith('.manifest.json'))).toBe(false)
    expect(fixtureClients.rds?.commandCalls(DeleteDBClusterCommand).length ?? 0).toBeGreaterThan(0)
    expect(fixtureAudit.map((entry) => entry.line.event)).toEqual([
      'run.check',
      'run.start',
      'run.check',
      'run.final',
    ])
    expect(fixtureAudit.at(-1)?.line).toMatchObject({ outcome: 'failed', pack_sha256: null })
  })

  it('puts a value only the write phase can see into run.final', async () => {
    await runWritableFixture(undefined, undefined, { writeOnlyDatetime: true })
    const final = fixtureAudit.find((entry) => entry.line.event === 'run.final')
    const counts = final?.line.quarantine_counts as {
      column: string
      reason: string
      rows: number
    }[]
    expect(counts).toContainEqual({
      column: 'patient.starts_at',
      reason: 'datetime_unreadable',
      rows: 1,
    })
    expect(JSON.stringify(final?.line)).not.toContain('not-a-time')
    expect(fixtureAudit.map((entry) => entry.line.event)).toContain('run.final')
  })

  it('writes no pack when killed between two table writes', async () => {
    const keys: string[] = []
    await expect(
      runWritableFixture(undefined, undefined, {
        onPackKey: (key) => keys.push(key),
        failAfterUpdates: 1,
      }),
    ).rejects.toThrow(/killed/)
    expect(keys).toEqual([])
  })

  it('preserves the original error when teardown and the audit write fail', async () => {
    const lines: string[] = []
    const write = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      await expect(
        runWritableFixture(undefined, undefined, {
          connectThrow: 'boom',
          teardownFail: true,
          auditFail: true,
        }),
      ).rejects.toBe('boom')
    } finally {
      process.stdout.write = write
    }
    expect(fixtureClients.rds?.commandCalls(DeleteDBClusterCommand).length ?? 0).toBeGreaterThan(0)
    expect(lines.join('')).not.toContain('patient@example.com')
    await expect(runWritableFixture('gate', undefined, { teardownFail: true })).rejects.toThrow(
      /clone teardown failed/,
    )
  })
})
