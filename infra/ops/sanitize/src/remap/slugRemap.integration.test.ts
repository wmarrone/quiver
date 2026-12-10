import { fileURLToPath } from 'node:url'
import mysql, { type Connection } from 'mysql2/promise'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { loadMap } from '../map/loadMap.js'
import { loadLiveSchema, quoteIdent, type SqlConn } from '../schema-coverage/liveSchema.js'
import { parentColumn } from '../schema-coverage/jsonPathWalk.js'
import { createWatermark } from '../sql/watermark.js'
import { slugRemap, type SlugHash } from './slugRemap.js'

const pepper = 'appendix-test-pepper'
const oldSlug = 'abcdefghijklmnopqrstuvwx'

async function open(): Promise<Connection> {
  const database = process.env.DB_NAME ?? 'quiver_sanitize'
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? '3306'),
    user: process.env.DB_USER ?? 'root',
    password: process.env.DB_PASSWORD ?? 'root',
    multipleStatements: true,
  })
  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${database}\``)
  await conn.query(`USE \`${database}\``)
  return conn
}

function asSql(conn: Connection): SqlConn {
  return {
    async query(sql: string, params?: unknown[]) {
      const [rows, fields] = await conn.query(sql, params as never[])
      return [rows, fields]
    },
  }
}

async function reset(conn: Connection): Promise<void> {
  await conn.query('SET FOREIGN_KEY_CHECKS = 0')
  const [rows] = await conn.query('SHOW TABLES')
  for (const row of rows as Array<Record<string, string>>) {
    const name = Object.values(row)[0]
    if (name !== undefined) await conn.query(`DROP TABLE IF EXISTS \`${name}\``)
  }
  await conn.query('SET FOREIGN_KEY_CHECKS = 1')
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'quiver_surrogate', identifies: 'none', notes: 'fixture', ...partial }
}

describe('slug remap on MySQL', () => {
  let conn: Connection
  const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))

  beforeAll(async () => {
    conn = await open()
  })

  beforeEach(async () => {
    await reset(conn)
  })

  afterAll(async () => {
    await conn.end()
  })

  it('gives the appendix slug to the owner and every copy of that domain', async () => {
    const loaded = loadMap(mapPath)
    const slugs = loaded.map.entries.filter(
      (item) => item.remap_format === 'slug' && item.column !== undefined,
    )
    const paths = loaded.map.entries.filter(
      (item) => item.path !== undefined && item.action === 'structural_remap',
    )
    const expectedSlugColumns = [
      'auth_domain.slug',
      'care_presenter_session.slug',
      'care_visit_workspace.slug',
      'cdr_adjustment.slug',
      'cdr_adjustment_type_mapping.slug',
      'cdr_appointment_type.slug',
      'cdr_ehr_user.slug',
      'cdr_fee_mapping.slug',
      'cdr_inbound_drop.slug',
      'cdr_inbound_file.slug',
      'cdr_ingestion_run.slug',
      'cdr_intake_drift_event.slug',
      'cdr_intake_form_assignment.slug',
      'cdr_intake_mapping_version.slug',
      'cdr_intake_snapshot.slug',
      'cdr_invoice.slug',
      'cdr_line_item.slug',
      'cdr_managed_care_plan.slug',
      'cdr_patient.slug',
      'cdr_patient_device.slug',
      'cdr_patient_measure.slug',
      'cdr_patient_policy.slug',
      'cdr_payment.slug',
      'cdr_referral_source.slug',
      'cdr_source_capture.slug',
      'cdr_tag.slug',
      'cdr_visit.slug',
      'consent_document.slug',
      'contact.slug',
      'document.slug',
      'equipment.slug',
      'external_credential.slug',
      'location.slug',
      'location_ehr_link.slug',
      'location_tag.slug',
      'marketing_support_list.slug',
      'marketing_support_list_delivery.slug',
      'marketing_support_list_download_grant.slug',
      'marketing_support_list_membership.activation_destination_slug',
      'marketing_support_list_membership.slug',
      'marketing_support_list_run.slug',
      'noah_es_authorization_request.slug',
      'noah_es_connection.slug',
      'operating_unit.slug',
      'ops_license.slug',
      'org.slug',
      'org_ehr_connection.slug',
      'org_operational_profile.slug',
      'org_relationship.slug',
      'platform_job_run.slug',
      'rpt_provider_location_assignment.slug',
      'sage_export_allowlist_entry.slug',
      'sage_export_publish.slug',
      'scheduled_work_item.slug',
      'staff_license.slug',
      'user.slug',
      'user_feature_assignment.slug',
      'vcp_plan.slug',
      'vcp_plan_frozen_month.unit_slug',
      'vcp_plan_group.slug',
      'vcp_plan_unit.slug',
      'vendor.slug',
      'vendor_contract.slug',
      'vendor_contract_rent_steps.slug',
      'workflow_assignment.slug',
      'workflow_definition.slug',
    ]
    const slugNames = slugs.map((item) => `${item.table}.${item.column}`).sort()
    expect(slugNames).toEqual(expectedSlugColumns)
    expect(paths).toHaveLength(11)
    const pathNames = paths.map((item) => `${item.table}.${item.path}`)
    expect(pathNames).toContain('marketing_support_list_download_grant.member_slugs_json[]')
    expect(pathNames).toContain('vcp_plan_revision.working_snapshot.units[].targetOrgId')
    expect(pathNames).toContain('vcp_plan_revision.working_snapshot.units[].scopeKey')
    expect(pathNames).toContain('vcp_plan_frozen_month.payload.groupSlug')
    expect(pathNames).toContain('vcp_plan_frozen_month.payload.parentGroupSlug')
    const jsonColumns = new Set(
      paths.map((item) => `${item.table}.${parentColumn(item.path ?? '')}`),
    )
    const byTable = new Map<string, Map<string, 'json' | 'varchar'>>()
    for (const item of slugs) {
      const column = item.column
      if (column === undefined) continue
      const columns = byTable.get(item.table) ?? new Map()
      columns.set(column, 'varchar')
      byTable.set(item.table, columns)
    }
    for (const item of paths) {
      const column = parentColumn(item.path ?? '')
      const columns = byTable.get(item.table) ?? new Map()
      columns.set(column, 'json')
      byTable.set(item.table, columns)
    }
    for (const [table, columns] of byTable) {
      const defs = [...columns].map(
        ([name, kind]) => `${quoteIdent(name)} ${kind === 'json' ? 'JSON' : 'VARCHAR(64)'} NULL`,
      )
      await conn.query(
        `CREATE TABLE ${quoteIdent(table)} (\`id\` INT NOT NULL PRIMARY KEY, ${defs.join(', ')})`,
      )
      const varcharNames = [...columns]
        .filter(([, kind]) => kind === 'varchar')
        .map(([name]) => name)
      if (varcharNames.length === 0) {
        await conn.query(`INSERT INTO ${quoteIdent(table)} (\`id\`) VALUES (1)`)
        continue
      }
      const names = varcharNames.map((name) => quoteIdent(name)).join(', ')
      const marks = varcharNames.map(() => '?').join(', ')
      await conn.query(
        `INSERT INTO ${quoteIdent(table)} (\`id\`, ${names}) VALUES (1, ${marks})`,
        varcharNames.map(() => oldSlug),
      )
    }
    expect(jsonColumns.has('marketing_support_list_download_grant.member_slugs_json')).toBe(true)
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const schema = await loadLiveSchema(asSql(conn))
    await slugRemap(asSql(conn), schema, loaded.map.entries, pepper, 'run')
    const [owner] = await conn.query('SELECT `slug` AS slug FROM `auth_domain`')
    expect((owner as Array<{ slug: string }>)[0]?.slug).toBe('95c405b0967757595f051ee3')
    const [unit] = await conn.query('SELECT `slug` AS slug FROM `vcp_plan_unit`')
    const [copy] = await conn.query('SELECT `unit_slug` AS slug FROM `vcp_plan_frozen_month`')
    expect((copy as Array<{ slug: string }>)[0]?.slug).toBe(
      (unit as Array<{ slug: string }>)[0]?.slug,
    )
    expect((unit as Array<{ slug: string }>)[0]?.slug).not.toBe(oldSlug)
    for (const item of slugs) {
      const column = item.column
      if (column === undefined) continue
      const [rows] = await conn.query(
        `SELECT ${quoteIdent(column)} AS slug FROM ${quoteIdent(item.table)} WHERE ${quoteIdent(column)} = ?`,
        [oldSlug],
      )
      expect(rows).toEqual([])
    }
  })

  it('records a unique-index collision retry in the slug map for the copy', async () => {
    await conn.query(
      'CREATE TABLE `slug_owner` (`id` INT NOT NULL PRIMARY KEY, `slug` VARCHAR(64) NOT NULL, UNIQUE KEY `UQ` (`slug`))',
    )
    await conn.query(
      'CREATE TABLE `slug_copy` (`id` INT NOT NULL PRIMARY KEY, `unit_slug` VARCHAR(64) NOT NULL)',
    )
    await conn.query('INSERT INTO `slug_owner` (`id`, `slug`) VALUES (1, ?), (2, ?)', [
      'aaaaaaaaaaaaaaaaaaaaaaa1',
      'aaaaaaaaaaaaaaaaaaaaaaa2',
    ])
    await conn.query('INSERT INTO `slug_copy` (`id`, `unit_slug`) VALUES (1, ?)', [
      'aaaaaaaaaaaaaaaaaaaaaaa2',
    ])
    await createWatermark(asSql(conn), 'run', 'fixture', new Date('2026-03-15T00:00:00.000Z'))
    const hash: SlugHash = (_domain, _old, counter) =>
      counter === undefined ? 'a'.repeat(24) : 'b'.repeat(24)
    const entries = [
      entry({
        table: 'slug_owner',
        column: 'slug',
        action: 'structural_remap',
        remap_format: 'slug',
      }),
      entry({
        table: 'slug_copy',
        column: 'unit_slug',
        action: 'structural_remap',
        remap_format: 'slug',
        remap_domain: 'slug_owner',
      }),
    ]
    const schema = await loadLiveSchema(asSql(conn))
    await slugRemap(asSql(conn), schema, entries, pepper, 'run', hash)
    const [owners] = await conn.query(
      'SELECT `id` AS id, `slug` AS slug FROM `slug_owner` ORDER BY `id`',
    )
    const [copies] = await conn.query('SELECT `unit_slug` AS slug FROM `slug_copy`')
    const rows = owners as Array<{ id: number; slug: string }>
    expect(rows[0]?.slug).toBe('a'.repeat(24))
    expect(rows[1]?.slug).toBe('b'.repeat(24))
    expect((copies as Array<{ slug: string }>)[0]?.slug).toBe('b'.repeat(24))
    const [mapped] = await conn.query(
      'SELECT `new_slug` AS new_slug FROM `_sanitize_slugmap` WHERE `domain` = ? AND `old_slug` = ?',
      ['slug_owner', 'aaaaaaaaaaaaaaaaaaaaaaa2'],
    )
    expect((mapped as Array<{ new_slug: string }>)[0]?.new_slug.trimEnd()).toBe('b'.repeat(24))
  })
})
