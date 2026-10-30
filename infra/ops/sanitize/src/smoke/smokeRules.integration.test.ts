import type { MapEntry, MapFile } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import type { SqlConn } from '../sqlConn.js'
import { describe, expect, it } from 'vitest'
import { assertSmokeRules, captureSmokePreimage } from './smokeRules.js'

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
  return {
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes: 'fixture note for the smoke rule',
    ...partial,
  }
}

function mapOf(entries: MapEntry[]): MapFile {
  return { map_version: 5, entries }
}

describe('smokeRules (QVR-19-AC6, QVR-19-AC7, QVR-19-AC27)', () => {
  it('compares keep bytes and an unchanged JSON path, and checks DOB, ZIP, and fakes', async () => {
    const map = mapOf([
      entry({
        table: 'patient',
        column: 'state',
        action: 'keep',
        semantic_role: 'quasi_identifier',
        identifies: 'patient',
      }),
      entry({
        table: 'patient',
        column: 'country',
        action: 'keep',
        semantic_role: 'quasi_identifier',
        identifies: 'patient',
      }),
      entry({
        table: 'patient',
        column: 'date_of_birth',
        action: 'keep',
        generalize: 'dob_month_cap90',
        semantic_role: 'quasi_identifier',
        identifies: 'patient',
      }),
      entry({
        table: 'patient',
        column: 'postal_code',
        action: 'keep',
        generalize: 'zip3_min_pop',
        semantic_role: 'quasi_identifier',
        identifies: 'patient',
      }),
      entry({
        table: 'doc',
        path: 'data.kept',
        action: 'keep',
        semantic_role: 'clinical_measurement',
        identifies: 'patient',
      }),
      entry({
        table: 'doc',
        path: 'data.changed',
        action: 'scrub_fake',
        fake_format: 'opaque',
        semantic_role: 'free_text',
        identifies: 'patient',
      }),
      entry({
        table: 'person',
        column: 'phone',
        action: 'scrub_fake',
        fake_format: 'phone',
        semantic_role: 'direct_identifier',
        identifies: 'patient',
      }),
      entry({
        table: 'widget',
        column: 'id',
        action: 'structural_remap',
        semantic_role: 'quiver_surrogate',
        identifies: 'none',
      }),
    ])
    const sql: string[] = []
    const conn: SqlConn = {
      host: '127.0.0.1',
      query: async (statement, params) => {
        sql.push(statement)
        if (statement.includes('`state`')) return [{ id: 1, value: 'OH' }]
        if (statement.includes('`country`')) return [{ id: 1, value: 'US' }]
        if (statement.includes('JSON_EXTRACT')) return [{ id: 1, value: '"kept"' }]
        if (statement.includes('date_of_birth')) return [{ value: '1936-01-01' }]
        if (statement.includes('postal_code')) return [{ value: '000' }]
        if (statement.includes('`phone`')) return [{ value: '+15555550199' }]
        if (statement.includes('AUTO_INCREMENT')) return [{ n: 4 }]
        if (statement.includes('MAX(`id`)')) return [{ n: 3 }]
        if (statement.startsWith('SET SESSION')) return []
        void params
        return []
      },
    }
    const preimage = await captureSmokePreimage(conn, map, idSchema(['patient', 'doc']), 50)
    await assertSmokeRules({
      conn,
      map,
      asOf: '2026-03-15',
      populations: { '000': 10 },
      preimage,
      sampleLimit: 50,
    })
    // Whole-column byte sampling is gone (QVR-121 B7); only JSON inner paths are compared.
    expect(sql.some((item) => item.includes('`state` AS value'))).toBe(false)
    expect(sql.some((item) => item.includes('`country` AS value'))).toBe(false)
    expect(sql.some((item) => item.includes('JSON_EXTRACT') && item.includes('`data`'))).toBe(true)
    expect(sql.some((item) => item.includes('`data` AS value'))).toBe(false)
    expect(sql.some((item) => item.includes('information_schema_stats_expiry'))).toBe(true)
    const bad: SqlConn = {
      host: '127.0.0.1',
      query: async (statement) => {
        if (statement.includes('date_of_birth')) return [{ value: '1936-03-20' }]
        if (statement.includes('postal_code')) return [{ value: '10001' }]
        if (statement.includes('`phone`')) return [{ value: '555-0100' }]
        return []
      },
    }
    const empty = await captureSmokePreimage(
      bad,
      mapOf([entry({ table: 'session_row', action: 'delete_rows' })]),
      idSchema([]),
      null,
    )
    await expect(
      assertSmokeRules({
        conn: bad,
        map: mapOf([
          entry({
            table: 'patient',
            column: 'date_of_birth',
            action: 'keep',
            generalize: 'dob_month_cap90',
            semantic_role: 'quasi_identifier',
            identifies: 'patient',
          }),
        ]),
        asOf: '2026-03-15',
        populations: {},
        preimage: empty,
        sampleLimit: 1,
      }),
    ).rejects.toThrow(/date_of_birth/)
  })
})
