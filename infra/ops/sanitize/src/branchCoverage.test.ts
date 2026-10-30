import {
  DeleteDBClusterCommand,
  DeleteDBInstanceCommand,
  DescribeDBClustersCommand,
  RDSClient,
} from '@aws-sdk/client-rds'
import { mockClient } from 'aws-sdk-client-mock'
import { describe, expect, it } from 'vitest'
import { buildAuditRun } from './audit/auditRow.js'
import { delay } from './isolate/clonePassword.js'
import { checkProvenance } from './isolate/provenanceGate.js'
import { isExpiredClone } from './isolate/reaper.js'
import { teardownClone } from './isolate/teardown.js'
import { pushDefiner, createDefinerState, finishDefiner } from './pack/definerStrip.js'
import { runWritableFixture } from './pipelineFixture.js'
import { assertLocalHost } from './localHost.js'
import { applyDevOperator } from './restore/devOperator.js'
import { assertGuards } from './smoke/guardSmoke.js'
import {
  assertPracticeWalk,
  capturePracticeWalk,
  collectAudiogramNumbers,
} from './smoke/practiceWalk.js'
import { migrationHead, schemaCheck } from './smoke/schemaCheck.js'
import { assertSmokeRules, captureSmokePreimage } from './smoke/smokeRules.js'
import type { LiveSchema } from './schema-coverage/liveSchema.js'
import type { SqlConn } from './sqlConn.js'
import type { MapEntry, MapFile } from './map/mapSchema.js'
import { generateRunId } from './start.js'

const note = 'fixture note for a branch'
function idSchema(tables: readonly string[]): LiveSchema {
  return {
    columns: [],
    indexes: tables.map((table) => ({
      table,
      indexName: 'PRIMARY',
      column: 'id',
      nonUnique: false,
      seq: 1,
    })),
    foreignKeys: [],
    triggers: [],
  }
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: note, ...partial }
}

describe('remaining branches', () => {
  it('covers isolate, audit, smoke, and restore edges', async () => {
    await delay(0)
    expect(generateRunId(new Date('2026-10-28T00:00:00Z'), Buffer.from('abcd1234', 'hex'))).toBe(
      '20261028-abcd1234',
    )
    expect(() =>
      buildAuditRun({
        runId: '20261028-abcd1234',
        operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
        cloneKind: 'clone',
        asOf: '2026-10-28T00:00:00.000Z',
        mapVersion: 5,
        mapSha256: 'ab',
        sanitizerCommit: 'b'.repeat(40),
        censusEdition: '2020 Census',
        censusSha256: 'c'.repeat(64),
        smoke: 'pass',
        jsonWalkMs: 0,
        packKey: null,
        packSha256: null,
        pepper: 'p',
      }),
    ).toThrow(/64 hex/)
    const rds = mockClient(RDSClient)
    rds.reset()
    rds.on(DescribeDBClustersCommand).resolves({ DBClusters: [{ DBClusterMembers: [{}] }] })
    rds.on(DeleteDBInstanceCommand).rejects({ name: 'DBInstanceNotFoundFault' })
    rds.on(DeleteDBClusterCommand).rejects({ name: 'DBClusterNotFoundFault' })
    await teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234')
    rds.reset()
    rds.on(DescribeDBClustersCommand).rejects(new Error('denied'))
    await expect(
      teardownClone(new RDSClient({}), 'quiver-sanitize-20261028-abcd1234'),
    ).rejects.toThrow(/denied/)
    expect(
      isExpiredClone({ DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234' }, new Date()),
    ).toBe(false)
    expect(
      isExpiredClone(
        {
          DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
          TagList: [
            { Key: 'quiver:sanitize-clone', Value: 'true' },
            { Key: 'quiver:ttl', Value: 'not-a-date' },
          ],
        },
        new Date(),
      ),
    ).toBe(false)
    const bare = {
      DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
      CloneGroupId: 'group-1',
      DeletionProtection: false,
      Endpoint: 'e',
      DBClusterMembers: [{ DBInstanceIdentifier: 'i' }],
      TagList: [
        { Key: 'quiver:sanitize-clone', Value: 'true' },
        { Key: 'quiver:run-id', Value: '20261028-abcd1234' },
      ],
    }
    expect(() =>
      checkProvenance({ cluster: { ...bare, CloneGroupId: '' }, runId: '20261028-abcd1234' }),
    ).toThrow(/CloneGroupId/)
    expect(
      checkProvenance({
        cluster: { ...bare, CloneGroupId: '' },
        runId: '20261028-abcd1234',
        snapshotClusterId: bare.DBClusterIdentifier,
      }).endpoint,
    ).toBe('e')
    expect(() =>
      checkProvenance({ cluster: { ...bare, TagList: [] }, runId: '20261028-abcd1234' }),
    ).toThrow(/sanitize-clone/)
    expect(() =>
      checkProvenance({
        cluster: { ...bare, DeletionProtection: true },
        runId: '20261028-abcd1234',
      }),
    ).toThrow(/DeletionProtection/)
    expect(() =>
      checkProvenance({ cluster: { ...bare, DBClusterMembers: [] }, runId: '20261028-abcd1234' }),
    ).toThrow(/exactly one/)
    expect(() =>
      checkProvenance({ cluster: { ...bare, Endpoint: undefined }, runId: '20261028-abcd1234' }),
    ).toThrow(/endpoint/)
    expect(() =>
      checkProvenance({
        cluster: { ...bare, DBClusterIdentifier: undefined },
        runId: '20261028-abcd1234',
      }),
    ).toThrow(/identifier/)
    expect(() =>
      checkProvenance({ cluster: { ...bare, DBClusterMembers: [{}] }, runId: '20261028-abcd1234' }),
    ).toThrow(/instance id/)
  })

  it('covers dump version, smoke mismatches, and a local restore probe', async () => {
    const state = createDefinerState()
    expect(finishDefiner(state)).toBe('')
    expect(pushDefiner(state, 'CREATE DEFINER=`a`@`%` ')).toContain('CREATE')
    const map: MapFile = {
      map_version: 5,
      entries: [
        entry({ table: 'doc', column: 'data', action: 'keep' }),
        entry({ table: 'doc', path: 'data.kept', action: 'keep' }),
        entry({ table: 'doc', path: 'data.changed', action: 'scrub_fake', fake_format: 'opaque' }),
        entry({ table: 'patient', column: 'state', action: 'keep' }),
        entry({ table: 'label', column: 'name', action: 'keep', guard: 'min_count_5_or_fake' }),
        entry({ table: 'note', column: 'body', action: 'keep', guard: 'redact_error_line_200' }),
      ],
    }
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (sql) => {
        if (sql.includes('JSON_EXTRACT') && sql.includes('WHERE')) return [{ value: '"other"' }]
        if (sql.includes('JSON_EXTRACT')) return [{ id: 1, value: '"kept"' }]
        if (sql.includes('`state`') && sql.includes('WHERE')) return [{ value: 'TX' }]
        if (sql.includes('`state`')) return [{ id: 1, value: 'OH' }]
        if (sql.includes('GROUP BY')) return [{ v: 'rare', n: 1 }]
        if (sql.includes('note')) return [{ v: 'user a@b.example' }]
        if (sql.includes('_sanitize_idmap')) return []
        if (sql.includes('COUNT(*)')) return [{ n: 1 }]
        if (sql.includes('GROUP BY p.org_id')) return [{ org_id: 1, n: 1 }]
        return [
          {
            id: 1,
            data: { ears: [{ tonePoints: [{ frequencyHz: 1, levelDb: 2 }] }] },
            given_name: 'Ada',
          },
        ]
      },
    }
    const image = await captureSmokePreimage(conn, map, idSchema(['doc', 'patient']), null)
    await expect(
      assertSmokeRules({
        conn,
        map,
        asOf: '2026-03-15',
        populations: { '100': 50000 },
        preimage: image,
        sampleLimit: -1,
      }),
    ).rejects.toThrow(/smoke fail/)
    await expect(assertGuards(conn, map.entries)).rejects.toThrow(/smoke fail/)
    expect(collectAudiogramNumbers([{ frequencyHz: 1 }])).toEqual([1])
    expect(() => assertLocalHost('db.internal.example')).toThrow(/non-local/)
    expect(() => assertLocalHost('/tmp/mysql.sock')).toThrow(/non-local/)
    await applyDevOperator(
      { host: '127.0.0.1', query: async () => [{ id: 1 }, { id: 2 }] },
      'a@b.example',
      { probeOnly: true },
    )
    await expect(
      applyDevOperator({ host: '127.0.0.1', query: async () => [] }, 'a@b.example'),
    ).rejects.toThrow(/no active/)
  })

  it('covers a changed audiogram, an empty migration head, and mysql import', async () => {
    const walked = await capturePracticeWalk({
      host: '127.0.0.1',
      query: async (sql) => {
        if (sql.includes('GROUP BY')) return [{ org_id: 3, n: 2 }]
        if (sql.includes('COUNT(*)')) return [{ n: 1 }]
        return [{ id: 8, data: { frequencyHz: 250, levelDb: 10 }, given_name: 'Ada' }]
      },
    })
    await expect(
      assertPracticeWalk(
        {
          host: '127.0.0.1',
          query: async (sql) => {
            if (sql.includes('COUNT(*)')) return [{ n: 1 }]
            if (sql.includes('_sanitize_idmap')) return [{ new_id: 8 }]
            return [{ data: { frequencyHz: 500, levelDb: 10 }, given_name: 'Nabcd1234' }]
          },
        },
        walked,
      ),
    ).rejects.toThrow(/frequencyHz/)
    const head = await migrationHead({ host: 'h', query: async () => [{ ts: null }] })
    expect(head).toBe('')
    await expect(
      schemaCheck(
        {
          host: 'h',
          query: async (sql) => {
            if (sql.includes('COUNT(*)') && sql.includes('typeorm')) return [{ n: 0, ts: '' }]
            return []
          },
        },
        { map_version: 5, entries: [] },
        '1',
      ),
    ).rejects.toThrow(/typeorm_migrations/)
  })

  it('stops after coverage and probe and rejects a mismatched server id', async () => {
    const coverage = await runWritableFixture('row', 'coverage')
    expect(coverage.sql.some((sql) => sql.includes('_sanitize_clone_watermark'))).toBe(false)
    const probe = await runWritableFixture('row', 'probe')
    expect(probe.sql.some((sql) => sql.includes('aurora_server_id'))).toBe(true)
    await expect(runWritableFixture('row', undefined, 'other-server')).rejects.toThrow(
      /aurora_server_id/,
    )
  })
})
