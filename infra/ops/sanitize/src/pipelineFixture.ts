import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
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
import { GetSecretValueCommand, SecretsManagerClient } from '@aws-sdk/client-secrets-manager'
import { mockClient } from 'aws-sdk-client-mock'
import type { AuditSink } from './audit/auditRecord.js'
import { fixtureAddendumPin } from './badValues/addendum.js'
import { sha256Hex } from './map/loadMap.js'
import type { DumpSpawn } from './pack/packDump.js'
import { describedSanitizeClone } from './isolate/provenanceGate.js'
import { MAP_YAML } from './pipelineFixtureMap.js'
import { loadLocalDocuments, sanitizePackageRoot, type ImageDocuments } from './pin/imageSchema.js'
import type { PinDecision } from './pin/pinCheck.js'
import { passingPinParts } from './pin/passingPin.js'
import type { RunEnv } from './runPipeline.js'
import { runPipeline } from './runPipeline.js'

function column(
  table: string,
  columnName: string,
  dataType: string,
  nullable: string,
  extra = '',
  length: number | null = 64,
) {
  return {
    table_name: table,
    column_name: columnName,
    data_type: dataType,
    column_type: dataType,
    character_maximum_length: length,
    extra,
    is_nullable: nullable,
    column_key: '',
  }
}

function columns() {
  return [
    column('session_row', 'id', 'int', 'NO', '', null),
    column('audit_log', 'details', 'json', 'NO', '', null),
    column('org_ehr_connection', 'bearer_token_preview', 'varchar', 'NO'),
    column('workflow_access_grant', 'token_hash', 'char', 'NO', '', 64),
    column('org_relationship', 'owner_active_target', 'bigint', 'YES', 'VIRTUAL GENERATED', null),
    column('org_relationship', 'mystery_gen', 'bigint', 'YES', 'STORED GENERATED', null),
    column('rpt', 'location_id', 'int', 'YES', '', null),
    column('widget', 'id', 'int', 'NO', '', null),
    column('auth_domain', 'domain', 'varchar', 'NO', '', 255),
    column('patient', 'state', 'varchar', 'YES'),
    column('patient', 'country', 'varchar', 'YES'),
    column('patient', 'date_of_birth', 'date', 'YES', '', null),
    column('patient', 'postal_code', 'varchar', 'YES'),
    column('patient', 'starts_at', 'datetime', 'YES', '', null),
    column('person', 'phone', 'varchar', 'NO', '', 32),
  ]
}

function tableNames() {
  return [
    'session_row',
    'audit_log',
    'org_ehr_connection',
    'workflow_access_grant',
    'org_relationship',
    'rpt',
    'widget',
    'auth_domain',
    'patient',
    'person',
    'express_session',
    'rate_limit_hit',
    'typeorm_migrations',
  ].map((name) => ({ name }))
}

export const FIXTURE_IMAGE_DOCUMENTS: ImageDocuments = {
  migrations: { head: '1700000000000', names: ['Fixture1700000000000'] },
  columns: { tables: {} },
  commit: null,
}

export function rowsFor(
  sql: string,
  params: readonly unknown[],
  serverId: string,
  afterGate = false,
  safeOrg = false,
  extraMigration = false,
  committedMigrations = false,
): unknown[] {
  if (
    (sql.includes('WHERE `id` >') || sql.includes('ORDER BY `id` LIMIT')) &&
    params[0] !== undefined &&
    params[0] !== ''
  ) {
    return []
  }
  if (sql.includes('require_secure_transport')) return [{ require_secure_transport: '1' }]
  if (sql.includes('aurora_server_id')) return [{ aurora_server_id: serverId }]
  if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) {
    const live = columns()
    if (safeOrg) live.push(column('org', 'note', 'varchar', 'YES'))
    if (afterGate) live.push(column('org', 'added_later', 'int', 'YES', '', null))
    return live
  }
  if (sql.includes('INFORMATION_SCHEMA.STATISTICS') || sql.includes('KEY_COLUMN_USAGE')) return []
  if (sql.includes('TRIGGER'))
    return [{ trigger_name: 'before_delete_session', table_name: 'session_row' }]
  if (sql.includes('AUTO_INCREMENT')) return [{ n: 1 }]
  if (sql.includes('SELECT `name`, `timestamp` FROM `typeorm_migrations`'))
    return migrationRows(extraMigration, committedMigrations)
  if (sql.includes('typeorm_migrations')) return [{ n: 1, ts: '1700000000000' }]
  if (sql.includes('INFORMATION_SCHEMA.TABLES')) {
    const names = tableNames()
    if (safeOrg) names.push({ name: 'org' })
    return names
  }
  return fixtureTail(sql)
}

function migrationRows(extraMigration: boolean, committedMigrations: boolean): unknown[] {
  if (committedMigrations) {
    const baked = loadLocalDocuments(sanitizePackageRoot())
    return baked.migrations.names.map((name) => ({ name, timestamp: baked.migrations.head }))
  }
  const rows = [{ name: 'Fixture1700000000000', timestamp: '1700000000000' }]
  if (extraMigration) rows.push({ name: 'Extra1700000000001', timestamp: '1700000000001' })
  return rows
}

function fixtureTail(sql: string): unknown[] {
  if (sql.includes('HAVING COUNT')) return []
  if (sql.includes('_sanitize_idmap') && sql.includes('AS old_id')) return []
  if (sql.includes('_sanitize_idmap')) return [{ new_id: 9 }]
  if (sql.includes('_sanitize_clone_watermark') && sql.startsWith('SELECT'))
    return [{ run_id: '20261028-abcd1234' }]
  if (sql.includes('o.type <> 0')) {
    return [
      {
        domain: 'a32779b9e0447cc62a285fe8.example.com',
        provider_type: 'cognito_native',
        jit: 0,
        otp: 0,
      },
    ]
  }
  if (sql.includes('auth_domain')) {
    return [
      { id: '1', domain: 'platform.example', org_type: 0 },
      { id: '2', domain: 'clinic.example.org', org_type: 1 },
    ]
  }
  if (sql.includes('workflow_access_grant') && sql.includes('SELECT')) return [{ id: '4' }]
  if (
    sql.includes('`state`') ||
    sql.includes('`country`') ||
    sql.includes('`owner_active_target`') ||
    sql.includes('`mystery_gen`')
  ) {
    return [{ id: 1, value: 'OH' }]
  }
  if (sql.includes('date_of_birth')) return [{ id: '1', value: '1936-01-01' }]
  if (sql.includes('postal_code')) return [{ id: '1', value: '000' }]
  if (sql.includes('`phone`')) return [{ id: '1', value: '+15555550100' }]
  if (sql.includes('MAX(`id`)')) return [{ n: 0 }]
  if (sql.includes('COUNT(*)')) return [{ n: 0 }]
  return []
}

export function writeFixtureDir(mapSuffix = ''): { mapPath: string; determinationPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-fixture-'))
  const mapPath = join(dir, 'map.yaml')
  writeFileSync(mapPath, `${MAP_YAML}${mapSuffix}`)
  const sha = sha256Hex(readFileSync(mapPath))
  const determinationPath = join(dir, 'expert-determination.yaml')
  writeFileSync(
    determinationPath,
    [
      'determinations:',
      '  - map_version: 5',
      `    map_sha256: "${sha}"`,
      '    date: 2026-10-28',
      '    determiner: Mark',
      '    role: privacy officer',
      '    rationale: Fixture determination for the sanitize pipeline test.',
      `    bad_value_addendum_sha256: "${fixtureAddendumPin()}"`,
      '',
    ].join('\n'),
  )
  return { mapPath, determinationPath }
}

export interface FixtureRun {
  sql: string[]
  params: unknown[][]
}

export const FIXTURE_TASK_ARN = 'arn:aws:ecs:us-east-2:1:task/quiver-sanitize/self'

export interface FixtureAuditLine {
  stream: string
  line: Record<string, unknown>
}

/** Every audit line the last fixture run wrote, in order. */
export const fixtureAudit: FixtureAuditLine[] = []

function recordingSink(opts: FixtureOpts): AuditSink {
  return {
    write: async (stream, line) => {
      const failing =
        (opts.auditFail && line.event === 'run.final') ||
        (opts.auditStartFail && line.event === 'run.start')
      if (failing) {
        const failed = new Error('patient@example.com')
        failed.name = 'AccessDeniedException'
        throw failed
      }
      fixtureAudit.push({ stream, line })
    },
  }
}

export const fixtureClients: {
  rds: ReturnType<typeof mockClient> | null
  ecs: ReturnType<typeof mockClient> | null
} = { rds: null, ecs: null }

function wireMocks(
  runId: string,
  mode: 'clone' | 'unavailable' | 'missing' = 'clone',
  opts: FixtureOpts = {},
): void {
  const rds = mockClient(RDSClient)
  const ecs = mockClient(ECSClient)
  const secrets = mockClient(SecretsManagerClient)
  fixtureClients.rds = rds
  fixtureClients.ecs = ecs
  rds.reset()
  ecs.reset()
  secrets.reset()
  let identified = 0
  rds.on(DescribeDBClustersCommand).callsFake((input) => {
    if (input.DBClusterIdentifier === 'quiver-prod-aurora') {
      return {
        DBClusters: [
          {
            KmsKeyId: 'source-key',
            DBClusterMembers: [
              { DBInstanceIdentifier: 'quiver-prod-aurora-1', IsClusterWriter: true },
            ],
          },
        ],
      }
    }
    if (!input.DBClusterIdentifier) return { DBClusters: [] }
    identified += 1
    if (mode === 'missing' && identified > 1) return { DBClusters: [] }
    return { DBClusters: [describedSanitizeClone(runId)] }
  })
  rds.on(DescribeDBInstancesCommand).resolves({
    DBInstances: [
      {
        DBInstanceStatus: 'available',
        DBInstanceClass: 'db.r6g.large',
        PubliclyAccessible: false,
        PerformanceInsightsEnabled: false,
        MonitoringInterval: 0,
        DBParameterGroups: [{ DBParameterGroupName: 'quiver-sanitize-instance' }],
      },
    ],
  })
  if (mode === 'unavailable') {
    const unavailable = new Error('point in time unavailable')
    unavailable.name = 'InvalidDBClusterStateFault'
    rds.on(RestoreDBClusterToPointInTimeCommand).rejects(unavailable)
  } else
    rds.on(RestoreDBClusterToPointInTimeCommand).resolves({
      DBCluster: {
        DBClusterArn: 'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-fixture',
      },
    })
  rds.on(CreateDBInstanceCommand).resolves({
    DBInstance: {
      DBInstanceArn: 'arn:aws:rds:us-east-2:000000000000:db:quiver-sanitize-fixture-1',
    },
  })
  rds.on(DeleteDBInstanceCommand).resolves({})
  rds.on(DeleteDBClusterCommand).resolves({})
  if (opts.teardownFail) {
    const denied = new Error('patient@example.com')
    denied.name = 'AccessDeniedException'
    rds.on(DeleteDBClusterCommand).rejects(denied)
  }
  rds.on(ModifyDBClusterCommand).resolves({})
  ecs.on(ListTasksCommand).resolves({ taskArns: [FIXTURE_TASK_ARN, ...(opts.otherTasks ?? [])] })
  secrets.on(GetSecretValueCommand).resolves({ SecretString: 'pepper-fixture-value' })
}

export interface FixtureOpts {
  omitAsOf?: boolean
  omitPopulations?: boolean
  mode?: 'clone' | 'unavailable' | 'missing'
  connectThrow?: unknown
  spawnDump?: DumpSpawn
  onPackKey?: (key: string) => void
  teardownFail?: boolean
  /** The final audit line cannot be written. */
  auditFail?: boolean
  /** The start audit line cannot be written. */
  auditStartFail?: boolean
  /** Other run tasks the cluster reports as live. */
  otherTasks?: string[]
  /** The task metadata cannot be read. */
  metadataFail?: boolean
  /** Overrides the addendum pin. A wrong pin refuses before the clone. */
  addendumPin?: string | null
  /** The pin check refuses pin_missing. */
  refusePin?: boolean
  resolvePinThrow?: boolean
  /** Replaces the pin decision. Used for image_not_pinned and api_deploying. */
  pinDecision?: PinDecision
  /** An applied migration the baked document does not list. */
  extraMigration?: boolean
  /** Replaces the run-id tag. A value that fails the pattern must be stored as malformed. */
  runIdTag?: string
  /** Appended to the fixture map. Used when a test needs a safe table. */
  mapSuffix?: string
  /** Columns added to the live schema only after onSchemaChecked. */
  columnAfterGate?: boolean
  onTerminate?: RunEnv['onTerminate']
  exit?: RunEnv['exit']
  omitDocuments?: boolean
  /** Called when the run opens its connection to the clone. */
  onConnect?: () => void
  /** Throw after this many UPDATE statements. */
  failAfterUpdates?: number
  /**
   * The bad-value scan sees a readable time. The write phase sees one it can blank.
   * Proves the pack and run.final are built after the write, not from the scan snapshot.
   */
  writeOnlyDatetime?: boolean
}

export async function runWritableFixture(
  stopAfter?: 'gate' | 'probe' | 'coverage',
  serverId = 'quiver-sanitize-20261028-abcd1234-1',
  opts: FixtureOpts = {},
): Promise<FixtureRun> {
  const runId = '20261028-abcd1234'
  fixtureAudit.length = 0
  wireMocks(runId, opts.mode ?? 'clone', opts)
  const paths = writeFixtureDir(opts.mapSuffix)
  const sql: string[] = []
  const params: unknown[][] = []
  let updates = 0
  let gateOpen = false
  const env: RunEnv = {
    rds: new RDSClient({}),
    ecs: new ECSClient({}),
    taskIdentity: async () => {
      if (opts.metadataFail) throw new Error('cannot read the ECS task metadata; refusing to run')
      return { cluster: 'quiver-sanitize', taskArn: FIXTURE_TASK_ARN }
    },
    ...passingPinParts(runId, FIXTURE_TASK_ARN),
    ...(opts.omitDocuments
      ? {}
      : {
          imageDocuments: {
            ...FIXTURE_IMAGE_DOCUMENTS,
            columns: { tables: opts.columnAfterGate ? { org: ['note'] } : {} },
          },
        }),
    afterSchemaCheck: () => {
      gateOpen = true
    },
    ...(opts.runIdTag
      ? {
          listTaskTags: async () => [
            { key: 'quiver:sanitize-run', value: 'true' },
            { key: 'quiver:run-id', value: opts.runIdTag! },
          ],
        }
      : {}),
    ...(opts.resolvePinThrow
      ? {
          resolvePin: async () => {
            throw new Error('pin read failed')
          },
        }
      : {}),
    ...(opts.pinDecision ? { resolvePin: async () => ({ decision: opts.pinDecision! }) } : {}),
    ...(opts.refusePin
      ? {
          resolvePin: async () => ({
            decision: {
              outcome: 'refused' as const,
              reason: 'pin_missing' as const,
              compared: {
                reason: 'pin_missing',
                pinned_commit: 'unreadable',
                release_tag: 'unreadable',
                digest: 'unreadable',
                deployed_commit: 'unreadable',
                deployed_tag: 'unreadable',
                family: 'unreadable',
                revision: 'unreadable',
                wait_ms: '0',
              },
              familyRevision: null,
              digest: null,
            },
          }),
        }
      : {}),
    secrets: new SecretsManagerClient({}),
    s3: new S3Client({}),
    connect: async () => {
      opts.onConnect?.()
      if (opts.connectThrow !== undefined) throw opts.connectThrow
      return {
        host: 'clone.example.rds.amazonaws.com',
        query: async (statement, values) => {
          sql.push(statement)
          params.push([...(values ?? [])])
          if (opts.failAfterUpdates !== undefined && /^\s*UPDATE\b/i.test(statement)) {
            updates += 1
            if (updates > opts.failAfterUpdates) throw new Error('killed')
          }
          if (opts.writeOnlyDatetime && statement.includes('`starts_at`')) {
            if (statement.includes('COUNT')) return [[{ n: 1 }], []]
            const after = values?.[0]
            if (after !== '0' && after !== 0) return [[], []]
            if (statement.includes('bad-value-scan')) {
              return [[{ id: '9', value: '2020-01-01 00:00:00' }], []]
            }
            return [[{ id: '9', value: 'not-a-time' }], []]
          }
          return [
            rowsFor(
              statement,
              values ?? [],
              serverId,
              gateOpen,
              opts.columnAfterGate === true,
              opts.extraMigration === true,
              opts.omitDocuments === true,
            ),
            [],
          ]
        },
        streamQuery: async function* streamQuery() {},
      }
    },
    audit: recordingSink(opts),
    pepperSecretId: 'sanitize-pepper',
    mapPath: paths.mapPath,
    determinationPath: paths.determinationPath,
    addendumPin: opts.addendumPin === undefined ? fixtureAddendumPin() : opts.addendumPin,
    securityGroupId: 'sg-1',
    subnetGroupName: 'quiver-prod-aurora',
    bucket: 'packs',
    kmsKeyId: 'alias/central',
    sanitizerCommit: 'b'.repeat(40),
    operatorArn: 'arn:aws:iam::1:role/sanitize-operator',
    censusEdition: '2020 Census DHC Table P1',
    censusSha256: 'c'.repeat(64),
    ...(opts.omitPopulations ? {} : { populations: { '000': 100 } }),
    mysqldumpVersion: async () => 'mysqldump  Ver 8.0.39',
    database: 'quiver_sanitize',
    dbUser: 'sanitize',
    sleep: async () => undefined,
    onTerminate: opts.onTerminate,
    exit: opts.exit,
    spawnDump: opts.spawnDump ?? (() => Readable.from(['CREATE TABLE t (id INT);\n'])),
    putBody: async (key, body) => {
      opts.onPackKey?.(key)
      for await (const _chunk of body) {
        /* drain */
      }
    },
  }
  const asOf = opts.omitAsOf ? {} : { asOf: new Date('2026-10-28T12:00:00Z') }
  await runPipeline(env, { runId, ...asOf, stopAfter })
  return { sql, params }
}
