import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'
import mysql, { type Connection } from 'mysql2/promise'
import { describe, expect, it } from 'vitest'
import { resetAndSeed } from '../ci/realSchemaSeed.js'
import { connectMysql } from './connectMysql.js'
import { readMysqldumpVersion } from './isolate/preflight.js'
import { loadMap } from './map/loadMap.js'
import { importMysqlCli } from './restore/restorePack.js'
import { sanitizeConnection, type SanitizeResult } from './sanitizeConnection.js'
import { signedDetermination } from './testSetup/signedDetermination.js'
import { completedYears } from './transform/generalizeDob.js'
import { FAKE_FORMAT_REGEX, type FakeFormat } from './transform/fakeFormats.js'

// QVR-121 A8. Runs the shared sanitize body, with the file pack, against a freshly migrated
// schema that this test is free to rewrite. The suite's setup file refuses DB_HOST or DB_NAME
// values that name a real database. It only runs when SANITIZE_REAL_SCHEMA=1, the same switch the
// migrated-schema gate uses, because it needs the real migrations.

const enabled = process.env.SANITIZE_REAL_SCHEMA === '1'
const mapPath = fileURLToPath(new URL('../classification-map.yaml', import.meta.url))
const signedMap = loadMap(mapPath)
const determinationPath = signedDetermination(signedMap.mapSha256, signedMap.map.map_version)
const AS_OF = new Date('2026-10-28T12:00:00Z')
const PEPPER_P = 'p'.repeat(32)
const PEPPER_Q = 'q'.repeat(32)

// Synthetic values only. Each real-looking value is one the pack must not contain afterwards.
const LEAKS = [
  'Zelda',
  'Quillfeather',
  'zelda.quillfeather',
  '3195550142',
  '41 Mockingbird Lane',
  'Hollowbrook',
  'realpractice.org',
  'oidc-client-secret-value',
  'serial-SN-998877',
  '203.0.113.10',
  'ConsentFixtureAgent/1.0',
]

const CONSENT_TRIGGERS = [
  'consent_approval_bd',
  'consent_approval_bu',
  'consent_decision_bd',
  'consent_decision_bu',
  'consent_document_version_bd',
  'consent_document_version_bu',
  'consent_served_bd',
  'consent_served_bu',
  'consent_withdrawal_bd',
  'consent_withdrawal_bu',
]

const CONSENT_SQL = `SELECT d.decision AS decision, d.ip AS ip, d.user_agent AS user_agent,
  d.question_id AS question_id, d.content_hash AS content_hash, v.title AS title,
  v.summary AS summary, v.body AS body, v.document_key AS document_key,
  v.consent_type AS consent_type, v.version_number AS version_number,
  DATE_FORMAT(s.served_at, '%Y-%m-%d %H:%i:%s') AS served_at,
  DATE_FORMAT(d.created_at, '%Y-%m-%d %H:%i:%s') AS decided_at,
  DATE_FORMAT(w.created_at, '%Y-%m-%d %H:%i:%s') AS withdrawn_at,
  DATE_FORMAT(v.published_at, '%Y-%m-%d %H:%i:%s') AS published_at,
  (SELECT COUNT(*) FROM consent_document) AS documents,
  (SELECT COUNT(*) FROM consent_approval) AS approvals,
  (SELECT COUNT(*) FROM consent_document_version) AS versions,
  (SELECT COUNT(*) FROM consent_served) AS served,
  (SELECT COUNT(*) FROM consent_decision) AS decisions,
  (SELECT COUNT(*) FROM consent_withdrawal) AS withdrawals,
  (d.consent_document_version_id = s.consent_document_version_id) AS same_version,
  (v.consent_document_id = doc.id) AS document_join,
  (v.approval_id = a.id) AS approval_join,
  (a.consent_document_id = doc.id) AS approval_document,
  (s.workflow_response_id = r.id) AS served_response,
  (d.workflow_response_id = r.id) AS decision_response,
  (w.consent_decision_id = d.id) AS withdrawal_decision
  FROM consent_decision d
  JOIN consent_document_version v ON v.id = d.consent_document_version_id
  JOIN consent_document doc ON doc.id = v.consent_document_id
  JOIN consent_approval a ON a.id = v.approval_id
  JOIN consent_served s ON s.workflow_response_id = d.workflow_response_id
    AND s.question_id = d.question_id
  JOIN consent_withdrawal w ON w.consent_decision_id = d.id
  JOIN workflow_response r ON r.id = d.workflow_response_id`

function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`missing ${name}`)
  return value
}

async function admin(): Promise<Connection> {
  return mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
    database: required('DB_NAME'),
    timezone: 'Z',
    dateStrings: ['DATE'],
  })
}

interface Snapshot {
  patients: Record<string, unknown>[]
  orgs: Record<string, unknown>[]
  users: Record<string, unknown>[]
  domains: Record<string, unknown>[]
  measures: Record<string, unknown>[]
  joins: Record<string, unknown>[]
  counts: Record<string, number>
  idmap: Record<string, unknown>[]
  grantPin: Record<string, unknown>[]
  consent: Record<string, unknown>[]
}

async function rows(conn: Connection, sql: string): Promise<Record<string, unknown>[]> {
  const [result] = await conn.query(sql)
  return result as Record<string, unknown>[]
}

async function snapshot(conn: Connection): Promise<Snapshot> {
  const counts: Record<string, number> = {}
  for (const table of ['rate_limit_hit', 'express_session']) {
    counts[table] = Number((await rows(conn, `SELECT COUNT(*) AS n FROM \`${table}\``))[0]?.n)
  }
  return {
    patients: await rows(
      conn,
      'SELECT id, org_id, slug, ehr_id, noah_patient_guid, given_name, family_name, display_full_name, date_of_birth, email, phone, address_line1, city, postal_code FROM cdr_patient ORDER BY id',
    ),
    orgs: await rows(conn, 'SELECT id, slug, name, type FROM org ORDER BY id'),
    users: await rows(
      conn,
      'SELECT id, org_id, slug, email, first_name, last_name, cognito_sub FROM user ORDER BY id',
    ),
    domains: await rows(
      conn,
      'SELECT id, org_id, slug, domain, provider_type, provider_config, oidc_client_secret_ciphertext FROM auth_domain ORDER BY id',
    ),
    measures: await rows(
      conn,
      'SELECT id, org_id, patient_id, slug, data FROM cdr_patient_measure ORDER BY id',
    ),
    joins: await rows(
      conn,
      `SELECT (SELECT COUNT(*) FROM cdr_patient p JOIN org o ON o.id = p.org_id) AS patient_org,
              (SELECT COUNT(*) FROM cdr_patient_measure m JOIN cdr_patient p ON p.id = m.patient_id) AS measure_patient,
              (SELECT COUNT(*) FROM user u JOIN org o ON o.id = u.org_id) AS user_org,
              (SELECT COUNT(*) FROM auth_domain d JOIN org o ON o.id = d.org_id) AS domain_org,
              (SELECT COUNT(*) FROM audit_log a JOIN cdr_patient p ON p.id = a.resource_id) AS audit_patient`,
    ),
    counts,
    idmap: await rows(
      conn,
      "SELECT table_name, old_id, new_id FROM _sanitize_idmap WHERE table_name IN ('org', 'cdr_patient', 'user')",
    ),
    grantPin: await rows(
      conn,
      `SELECT d.uploaded_via_grant_id AS uploaded_via_grant_id,
              (SELECT COUNT(*) FROM assistant_oauth_grant) AS grant_rows
       FROM document d WHERE d.storage_key = 'org/1/grant-pin/lease.pdf'`,
    ),
    consent: await rows(conn, CONSENT_SQL),
  }
}

interface Outcome {
  state: Snapshot
  packText: string
  tables: string[]
  result: SanitizeResult
  files: string[]
  packPath: string
}

async function runOnce(pepper: string, runId: string): Promise<Outcome> {
  const conn = await admin()
  try {
    await resetAndSeed(conn)
    await seedGrantPinnedDocument(conn)
  } finally {
    await conn.end()
  }
  const outDir = join(mkdtempSync(join(tmpdir(), 'sanitize-e2e-')), 'out')
  const result: SanitizeResult = {
    jsonWalkMs: 0,
    smoke: 'not_run',
    packKey: null,
    packSha256: null,
  }
  const user = required('DB_USER')
  const password = process.env.DB_PASSWORD ?? ''
  const database = required('DB_NAME')
  const host = process.env.DB_HOST ?? '127.0.0.1'
  const port = Number(process.env.DB_PORT ?? '3306')
  const open = await connectMysql({ host, port, user, password, database })
  try {
    await sanitizeConnection(
      open,
      {
        runId,
        asOf: AS_OF,
        source: 'local',
        mapPath,
        determinationPath,
        mysqldumpVersion: readMysqldumpVersion,
        getPepper: async () => pepper,
        sanitizerCommit: '0'.repeat(40),
        clone: { id: 'local', kind: 'none' },
        mysql: { host, port, user, password, database },
        pack: { kind: 'file', outDir },
      },
      result,
    )
  } finally {
    await open.close()
  }
  const after = await admin()
  try {
    const state = await snapshot(after)
    const files = readdirSync(outDir).sort()
    const packName = files.find((name) => name.endsWith('.sql.gz')) ?? ''
    const packPath = join(outDir, packName)
    const packText = gunzipSync(readFileSync(packPath)).toString('utf8')
    const tables = (
      await rows(
        after,
        'SELECT TABLE_NAME AS name FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE()',
      )
    ).map((row) => String(row.name ?? row.TABLE_NAME))
    return { state, packText, tables, result, files, packPath }
  } finally {
    await after.end()
  }
}

function matches(format: FakeFormat, value: unknown): void {
  expect(String(value), format).toMatch(FAKE_FORMAT_REGEX[format])
}

function assertTransforms(run: Outcome): void {
  // Ids are surrogates now, so rows are matched by value, not by position.
  const dobs = run.state.patients.map((patient) => String(patient.date_of_birth)).sort()
  expect(dobs).toEqual(['1936-01-01', '1985-11-01', '1990-06-01'])
  expect(completedYears('1936-01-01', '2026-10-28')).toBeLessThanOrEqual(90)
  const zips = run.state.patients.map((patient) => String(patient.postal_code)).sort()
  expect(zips).toEqual(['000', '000', '100'])
  for (const patient of run.state.patients) {
    matches('name_part', patient.given_name)
    matches('name_part', patient.family_name)
    matches('name_full', patient.display_full_name)
    matches('email', patient.email)
    matches('phone', patient.phone)
    matches('address', patient.address_line1)
    matches('city', patient.city)
    matches('opaque', patient.ehr_id)
    matches('guid', patient.noah_patient_guid)
  }
  for (const user of run.state.users) {
    matches('name_part', user.first_name)
    matches('guid', user.cognito_sub)
  }
}

function assertSecretsAndDomains(run: Outcome): void {
  expect(run.state.counts).toEqual({ rate_limit_hit: 0, express_session: 0 })
  const platform = run.state.domains.find((domain) => domain.domain === 'platform.example')
  const clinic = run.state.domains.find((domain) => domain.domain !== 'platform.example')
  expect(platform).toBeDefined()
  expect(clinic).toBeDefined()
  expect(String(clinic?.domain)).toMatch(/\.example\.com$/)
  expect(clinic?.provider_type).toBe('cognito_native')
  expect(String(clinic?.domain)).not.toContain('realpractice')
  for (const domain of run.state.domains) {
    expect(JSON.stringify(domain.provider_config)).not.toContain('oidc-client-secret-value')
  }
  expect(clinic?.oidc_client_secret_ciphertext ?? null).toBeNull()
}

function assertIdentifiers(run: Outcome): void {
  const moved = run.state.idmap.filter((row) => String(row.old_id) !== String(row.new_id))
  expect(moved.length).toBeGreaterThan(0)
  expect(run.state.orgs.map((org) => org.slug)).not.toContain('real-clinic-0002')
  expect(run.state.patients.map((patient) => patient.slug)).not.toContain('patient-0001')
  const joins = run.state.joins[0] ?? {}
  expect(Number(joins.patient_org)).toBe(3)
  expect(Number(joins.measure_patient)).toBe(1)
  expect(Number(joins.user_org)).toBe(2)
  expect(Number(joins.domain_org)).toBe(2)
  expect(Number(joins.audit_patient)).toBe(1)
}

async function seedGrantPinnedDocument(conn: Connection): Promise<void> {
  await conn.query(
    `INSERT INTO assistant_oauth_grant
       (slug, user_id, oauth_client_id, cognito_username, status, connected_at)
     VALUES ('grantslug00000000000001', 1, 'client-pin', 'user-one', 'active', ?)`,
    [AS_OF],
  )
  await conn.query(
    `INSERT INTO document
       (slug, org_id, host_type, host_id, document_type, title, file_name, content_type,
        storage_key, status, uploaded_via_grant_id)
     VALUES ('docgrantpin000000000001', 1, 1, 1, 1, 'Lease', 'lease.pdf', 'application/pdf',
             'org/1/grant-pin/lease.pdf', 2,
             (SELECT id FROM (SELECT id FROM assistant_oauth_grant WHERE slug = 'grantslug00000000000001') g))`,
  )
}

function assertGrantPinNulled(run: Outcome): void {
  const row = run.state.grantPin[0]
  expect(row).toBeDefined()
  expect(row?.uploaded_via_grant_id ?? null).toBeNull()
  expect(Number(row?.grant_rows)).toBe(0)
}

function assertPack(run: Outcome): void {
  expect(run.files).toEqual([
    'local-20261028-a1b2c3d4.manifest.json',
    'local-20261028-a1b2c3d4.sql.gz',
  ])
  expect(run.tables.some((name) => name.startsWith('_sanitize_'))).toBe(true)
  expect(run.packText).not.toMatch(/_sanitize_/)
  for (const leak of LEAKS) expect(run.packText, leak).not.toContain(leak)
  expect(run.result.smoke).toBe('pass')
}

function assertConsent(run: Outcome): void {
  const row = run.state.consent[0]
  expect(run.state.consent).toHaveLength(1)
  for (const count of [
    'documents',
    'approvals',
    'versions',
    'served',
    'decisions',
    'withdrawals',
  ]) {
    expect(Number(row?.[count]), count).toBe(1)
  }
  for (const join of [
    'same_version',
    'document_join',
    'approval_join',
    'approval_document',
    'served_response',
    'decision_response',
    'withdrawal_decision',
  ]) {
    expect(Number(row?.[join]), join).toBe(1)
  }
  matches('ip', row?.ip)
  expect(String(row?.ip)).not.toBe('203.0.113.10')
  expect(row?.user_agent ?? null).toBeNull()
  expect(row?.title).toBe('Notice of privacy practices')
  expect(row?.summary).toBe('A short published summary.')
  expect(row?.body).toBe('The published consent body stays in the pack.')
  expect(row?.document_key).toBe('notice')
  expect(row?.consent_type).toBe('informational')
  expect(Number(row?.version_number)).toBe(1)
  expect(row?.question_id).toBe('q-notice')
  expect(row?.decision).toBe('agree')
  expect(row?.content_hash).toBe('c'.repeat(64))
  expect(row?.served_at).toBe('2024-06-15 08:30:00')
  expect(row?.decided_at).toBe('2024-06-15 08:31:00')
  expect(row?.withdrawn_at).toBe('2024-06-16 09:00:00')
  expect(row?.published_at).toBe('2024-06-02 11:00:00')
  for (const name of CONSENT_TRIGGERS) expect(run.packText).toContain(name)
}

async function mysqlServer(): Promise<Connection> {
  return mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD ?? '',
  })
}

async function assertRestoredUpdate(packPath: string): Promise<void> {
  const database = 'quiver_sanitize_consent_restore'
  const host = process.env.DB_HOST ?? '127.0.0.1'
  const port = Number(process.env.DB_PORT ?? '3306')
  const user = required('DB_USER')
  const password = process.env.DB_PASSWORD ?? ''
  const server = await mysqlServer()
  try {
    await server.query(`DROP DATABASE IF EXISTS \`${database}\``)
    await server.query(
      `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`,
    )
  } finally {
    await server.end()
  }
  try {
    await importMysqlCli(packPath, { host, port, user, password, database })
    const restored = await mysql.createConnection({ host, port, user, password, database })
    try {
      const [triggers] = await restored.query(
        'SELECT TRIGGER_NAME AS name FROM information_schema.TRIGGERS WHERE TRIGGER_SCHEMA = ?',
        [database],
      )
      const names = (triggers as { name: string }[])
        .map((row) => String(row.name))
        .filter((name) => name.startsWith('consent_'))
        .sort()
      expect(names).toEqual([...CONSENT_TRIGGERS].sort())
      await expect(
        restored.query("UPDATE `consent_decision` SET `decision` = 'decline'"),
      ).rejects.toThrow(/append-only/)
    } finally {
      await restored.end()
    }
  } finally {
    const drop = await mysqlServer()
    try {
      await drop.query(`DROP DATABASE IF EXISTS \`${database}\``)
    } finally {
      await drop.end()
    }
  }
}

function fingerprint(run: Outcome): string {
  return JSON.stringify([
    run.state.patients,
    run.state.users,
    run.state.domains,
    run.state.orgs,
    run.state.measures,
    run.state.consent,
  ])
}

describe.skipIf(!enabled)('sanitizeConnection on the migrated schema (QVR-121 A8)', () => {
  it('transforms every kind of column, packs it, and is deterministic for one pepper', async () => {
    const first = await runOnce(PEPPER_P, '20261028-a1b2c3d4')
    assertTransforms(first)
    assertSecretsAndDomains(first)
    assertIdentifiers(first)
    assertGrantPinNulled(first)
    assertPack(first)
    assertConsent(first)
    await assertRestoredUpdate(first.packPath)
    const same = await runOnce(PEPPER_P, '20261028-b2c3d4e5')
    const other = await runOnce(PEPPER_Q, '20261028-c3d4e5f6')
    expect(fingerprint(same)).toBe(fingerprint(first))
    expect(fingerprint(other)).not.toBe(fingerprint(first))
  })
})
