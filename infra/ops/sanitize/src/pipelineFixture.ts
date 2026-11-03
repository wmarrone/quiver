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
import type { RunEnv } from './runPipeline.js'
import { runPipeline } from './runPipeline.js'

const MAP_YAML = `map_version: 5
entries:
  - table: session_row
    class: delete_rows
    action: delete_rows
    semantic_role: session_or_token
    identifies: none
    notes: Session rows are deleted and the empty table remains.
  - table: session_row
    column: id
    action: delete_rows
    semantic_role: operational_metadata
    identifies: none
    notes: Covered by the table-level delete.
  - table: audit_log
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: audit_log
    column: details
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: JSON secret becomes an empty object.
  - table: org_ehr_connection
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: org_ehr_connection
    column: bearer_token_preview
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: Text secret becomes an empty string.
  - table: workflow_access_grant
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: workflow_access_grant
    column: token_hash
    action: secrets_null
    semantic_role: secret
    identifies: none
    notes: Token hash becomes a 64 hex digest.
  - table: org_relationship
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: org_relationship
    column: owner_active_target
    action: keep
    semantic_role: quiver_surrogate
    identifies: organization
    notes: Generated owner column is not assigned.
  - table: org_relationship
    column: mystery_gen
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: A generated column the sanitizer does not name.
  - table: rpt
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: rpt
    column: location_id
    action: structural_remap
    remap_format: sentinel_location
    semantic_role: quiver_surrogate
    identifies: location
    notes: Sentinels at negative one and zero stay.
  - table: widget
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: widget
    column: id
    action: structural_remap
    remap_format: sentinel_location
    semantic_role: quiver_surrogate
    identifies: none
    notes: Auto increment is checked after the stats expiry reset.
  - table: auth_domain
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: auth_domain
    column: domain
    action: keep
    rewrite: auth_domain_impersonation
    semantic_role: env_bound_config
    identifies: organization
    notes: Customer auth domains are rewritten.
  - table: patient
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: patient
    column: state
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: State bytes are compared.
  - table: patient
    column: country
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: Country bytes are compared.
  - table: patient
    column: date_of_birth
    action: keep
    generalize: dob_month_cap90
    semantic_role: quasi_identifier
    identifies: patient
    notes: Day of birth is the first of the month.
  - table: patient
    column: postal_code
    action: keep
    generalize: zip3_min_pop
    semantic_role: quasi_identifier
    identifies: patient
    notes: Postal codes are reduced to ZIP3.
  - table: person
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: Table class phi.
  - table: person
    column: phone
    action: scrub_fake
    fake_format: phone
    semantic_role: direct_identifier
    identifies: patient
    notes: Phone numbers are replaced with fakes.
`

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

export function rowsFor(sql: string, params: readonly unknown[], serverId: string): unknown[] {
  if (
    (sql.includes('WHERE `id` >') || sql.includes('ORDER BY `id` LIMIT')) &&
    params[0] !== undefined &&
    params[0] !== ''
  ) {
    return []
  }
  if (sql.includes('require_secure_transport')) return [{ require_secure_transport: '1' }]
  if (sql.includes('aurora_server_id')) return [{ aurora_server_id: serverId }]
  if (sql.includes('INFORMATION_SCHEMA.COLUMNS')) return columns()
  if (sql.includes('INFORMATION_SCHEMA.STATISTICS') || sql.includes('KEY_COLUMN_USAGE')) return []
  if (sql.includes('TRIGGER'))
    return [{ trigger_name: 'before_delete_session', table_name: 'session_row' }]
  if (sql.includes('AUTO_INCREMENT')) return [{ n: 1 }]
  if (sql.includes('typeorm_migrations')) return [{ n: 1, ts: '1700000000000' }]
  if (sql.includes('INFORMATION_SCHEMA.TABLES')) return tableNames()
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

export function writeFixtureDir(): { mapPath: string; determinationPath: string } {
  const dir = mkdtempSync(join(tmpdir(), 'sanitize-fixture-'))
  const mapPath = join(dir, 'map.yaml')
  writeFileSync(mapPath, MAP_YAML)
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
    rds
      .on(RestoreDBClusterToPointInTimeCommand)
      .resolves({
        DBCluster: {
          DBClusterArn: 'arn:aws:rds:us-east-2:000000000000:cluster:quiver-sanitize-fixture',
        },
      })
  rds
    .on(CreateDBInstanceCommand)
    .resolves({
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
  onTerminate?: RunEnv['onTerminate']
  exit?: RunEnv['exit']
  /** Called when the run opens its connection to the clone. */
  onConnect?: () => void
}

export async function runWritableFixture(
  stopAfter?: 'gate' | 'probe' | 'coverage',
  serverId = 'quiver-sanitize-20261028-abcd1234-1',
  opts: FixtureOpts = {},
): Promise<FixtureRun> {
  const runId = '20261028-abcd1234'
  fixtureAudit.length = 0
  wireMocks(runId, opts.mode ?? 'clone', opts)
  const paths = writeFixtureDir()
  const sql: string[] = []
  const params: unknown[][] = []
  const env: RunEnv = {
    rds: new RDSClient({}),
    ecs: new ECSClient({}),
    taskIdentity: async () => {
      if (opts.metadataFail) throw new Error('cannot read the ECS task metadata; refusing to run')
      return { cluster: 'quiver-sanitize', taskArn: FIXTURE_TASK_ARN }
    },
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
          return [rowsFor(statement, values ?? [], serverId), []]
        },
        streamQuery: async function* streamQuery() {},
      }
    },
    audit: recordingSink(opts),
    pepperSecretId: 'sanitize-pepper',
    mapPath: paths.mapPath,
    determinationPath: paths.determinationPath,
    addendumPin: fixtureAddendumPin(),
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
