import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { connectMysql, type ClosableConn } from '../connectMysql.js'
import { QuarantineLedger } from '../badValues/ledger.js'
import { runWithLedger } from '../badValues/currentLedger.js'
import type { MapEntry } from '../map/mapSchema.js'
import type { LiveSchema } from '../schema-coverage/liveSchema.js'
import { generalizeDob } from './generalizeDob.js'
import { generalizeColumn, dobUnreadableSql } from './generalizeSql.js'
import { generalizeZip } from './generalizeZip.js'
import { loadZip3Population } from './zip3Table.js'

const AS_OF = '2026-10-28'

const DOBS: (string | null)[] = [
  '0000-00-00',
  '2020-00-10',
  '2020-10-00',
  '2020-02-31',
  '0050-06-15',
  '0100-01-15',
  '0999-12-31',
  '1000-01-01',
  '1936-10-05',
  '1936-10-28',
  '1936-10-29',
  '1936-11-15',
  '1935-12-31',
  '2000-02-29',
  '2026-10-28',
  '2030-01-31',
  '9999-12-31',
  null,
]

const ZIPS: [string | null, string | null][] = [
  ['10001', 'US'],
  ['10001-0001', 'usa'],
  ['100010001', ' USA '],
  ['  10001  ', 'United States'],
  ['10001\u00a0', 'united states'],
  ['\u300010001', 'US'],
  ['10001', 'Canada'],
  ['10001', ''],
  ['10001', null],
  ['1000', 'US'],
  ['', 'US'],
  [' ', 'US'],
  ['٣٤٥٦٧', 'US'],
  ['1000a', 'US'],
  ['60601\n', 'US'],
  ['60601', 'US\n'],
  ['00000', 'US'],
  ['99999', 'US'],
  ['12345-678', 'US'],
  ['-12345', 'US'],
  ['10001', 'unİted states'],
  ['10001', 'us\u00a0'],
  ['10001', 'U.S.'],
  ['10001', 'ſ'],
  ['10001', '\u212a'],
  [null, 'US'],
  [null, null],
]

function schemaOf(dobType: string): LiveSchema {
  const column = (name: string, dataType: string): LiveSchema['columns'][number] => ({
    table: 'gen_probe',
    column: name,
    dataType,
    columnType: dataType,
    characterMaximumLength: null,
    extra: '',
    nullable: true,
    columnKey: '',
  })
  return {
    columns: [
      column('dob', dobType),
      column('country', 'varchar'),
      column('postal_code', 'varchar'),
    ],
    indexes: [],
    foreignKeys: [],
    triggers: [],
  }
}

function entry(column: string, generalize: MapEntry['generalize']): MapEntry & { column: string } {
  return {
    table: 'gen_probe',
    column,
    action: 'keep',
    semantic_role: 'quasi_identifier',
    identifies: 'patient',
    notes: 'fixture',
    generalize,
  }
}

describe('DOB and ZIP3 generalization in SQL', () => {
  let conn: ClosableConn
  const ctx = { pageSize: 4 }
  const populations = loadZip3Population().table

  beforeAll(async () => {
    conn = await connectMysql({
      host: process.env.DB_HOST ?? '127.0.0.1',
      port: Number(process.env.DB_PORT ?? '3306'),
      user: process.env.DB_USER ?? 'root',
      password: process.env.DB_PASSWORD ?? 'root',
      database: process.env.DB_NAME ?? 'quiver_sanitize',
    })
    await conn.query('DROP TABLE IF EXISTS `gen_probe`')
    await conn.query(
      'CREATE TABLE `gen_probe` (id INT PRIMARY KEY, dob DATE NULL, country VARCHAR(128) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL, postal_code VARCHAR(32) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci NULL)',
    )
    await conn.query("SET SESSION sql_mode = 'ALLOW_INVALID_DATES,NO_ENGINE_SUBSTITUTION'")
    const count = Math.max(DOBS.length, ZIPS.length)
    for (let index = 0; index < count; index += 1) {
      const [postal, country] = ZIPS[index % ZIPS.length] ?? [null, null]
      await conn.query(
        'INSERT INTO `gen_probe` (id, dob, country, postal_code) VALUES (?, ?, ?, ?)',
        [index + 1, DOBS[index % DOBS.length] ?? null, country, postal],
      )
    }
  })

  afterAll(async () => {
    await conn.query('DROP TABLE IF EXISTS `gen_probe`')
    await conn.close()
  })

  async function read(): Promise<
    { id: number; dob: string | null; country: string | null; postal_code: string | null }[]
  > {
    const [rows] = await conn.query(
      'SELECT id, dob, country, postal_code FROM `gen_probe` ORDER BY id',
    )
    return rows as {
      id: number
      dob: string | null
      country: string | null
      postal_code: string | null
    }[]
  }

  it('selects every date of birth the classifier calls unreadable', async () => {
    const before = await read()
    const [picked] = await conn.query(
      `SELECT id FROM gen_probe WHERE ${dobUnreadableSql('`dob`')} ORDER BY id`,
    )
    const selected = (picked as { id: number }[]).map((row) => row.id)
    const bad = before.filter((row) => row.dob !== null && generalizeDob(row.dob, AS_OF) === null)
    expect(bad.length).toBeGreaterThan(3)
    for (const row of bad) expect(selected).toContain(row.id)
  })

  it('writes the dates and ZIP3 values the TypeScript functions produce, row for row', async () => {
    const before = await read()
    const expectedDob = before.map((row) => generalizeDob(row.dob, AS_OF))
    const expectedZip = before.map((row) =>
      generalizeZip(row.postal_code, row.country, populations),
    )
    const ledger = new QuarantineLedger()
    await runWithLedger(ledger, 'pepper-fixture-value', async () => {
      await generalizeColumn(
        conn,
        schemaOf('date'),
        entry('dob', 'dob_month_cap90'),
        AS_OF,
        populations,
        ctx,
      )
      await generalizeColumn(
        conn,
        schemaOf('date'),
        entry('postal_code', 'zip3_min_pop'),
        AS_OF,
        populations,
        ctx,
      )
    })
    const after = await read()
    expect(after.map((row) => row.dob)).toEqual(expectedDob)
    expect(after.map((row) => row.postal_code)).toEqual(expectedZip)
    // Each unreadable date is counted once, by code.
    const counted = ledger.columns().reduce((sum, item) => sum + item.rows_affected, 0)
    expect(counted).toBe(
      before.filter((row) => row.dob !== null && expectedDob[before.indexOf(row)] === null).length,
    )
  })

  it('refuses a column of the wrong type instead of guessing', async () => {
    await expect(
      generalizeColumn(
        conn,
        schemaOf('datetime'),
        entry('dob', 'dob_month_cap90'),
        AS_OF,
        populations,
        ctx,
      ),
    ).rejects.toThrow('dob_month_cap90 needs a date column')
  })
})
