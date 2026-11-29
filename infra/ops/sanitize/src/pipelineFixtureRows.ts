import { loadLocalDocuments, sanitizePackageRoot } from './pin/imageSchema.js'

export function column(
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

export function rowsFor(
  sql: string,
  params: readonly unknown[],
  serverId: string,
  afterGate = false,
  safeOrg = false,
  extraMigration = false,
  committedMigrations = false,
  extraColumns: ReturnType<typeof column>[] = [],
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
    const live = [...columns(), ...extraColumns]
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
