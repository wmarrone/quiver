import { describe, expect, it } from 'vitest'
import {
  columnOn,
  foreignKeyFor,
  idText,
  inUniqueIndex,
  isGeneratedExtra,
  isSingleIdPrimaryKey,
  liveTables,
  loadLiveSchema,
  mapColumnRow,
  mapForeignKeyRow,
  mapIndexRow,
  mapTriggerRow,
  primaryKeyColumns,
  quoteIdent,
  textOf,
  uniqueIndexCompanions,
  type SqlConn,
} from './liveSchema.js'

function scripted(steps: unknown[][]): SqlConn {
  return {
    async query() {
      return [steps.shift() ?? [], []]
    },
  }
}

describe('live schema', () => {
  it('quotes safe identifiers and refuses others', () => {
    expect(quoteIdent('org_id')).toBe('`org_id`')
    expect(() => quoteIdent('org id')).toThrow(/refusing identifier/)
    expect(() => quoteIdent('1org')).toThrow(/refusing identifier/)
  })

  it('reads scalars and rejects objects', () => {
    expect(textOf('a')).toBe('a')
    expect(textOf(12)).toBe('12')
    expect(textOf(12n)).toBe('12')
    expect(textOf(true)).toBe('true')
    expect(textOf(Uint8Array.from([65]))).toBe('A')
    expect(() => textOf({ a: 1 })).toThrow(/scalar/)
    expect(idText(' 10 ')).toBe('10')
    expect(() => idText('10a')).toThrow(/integer/)
  })

  it('maps information_schema rows', () => {
    const column = mapColumnRow({
      table_name: 'org',
      column_name: 'name',
      data_type: 'VARCHAR',
      column_type: 'VARCHAR(32)',
      character_maximum_length: '32',
      extra: '',
      is_nullable: 'YES',
      column_key: null,
    })
    expect(column.nullable).toBe(true)
    expect(column.characterMaximumLength).toBe(32)
    expect(column.columnKey).toBe('')
    const missing = mapColumnRow({
      table_name: 'org',
      column_name: 'id',
      data_type: 'int',
      column_type: 'int',
      character_maximum_length: null,
      extra: 'auto_increment',
      is_nullable: 'NO',
      column_key: 'PRI',
    })
    expect(missing.nullable).toBe(false)
    expect(missing.characterMaximumLength).toBeNull()
    expect(
      mapIndexRow({
        table_name: 'org',
        index_name: 'PRIMARY',
        column_name: 'id',
        non_unique: 0,
        seq_in_index: 1,
      }).nonUnique,
    ).toBe(false)
    expect(
      mapIndexRow({
        table_name: 'org',
        index_name: 'IX',
        column_name: 'name',
        non_unique: 1,
        seq_in_index: null,
      }).nonUnique,
    ).toBe(true)
    expect(
      mapForeignKeyRow({
        table_name: 'child',
        column_name: 'org_id',
        referenced_table_name: 'org',
        referenced_column_name: 'id',
      }).referencedTable,
    ).toBe('org')
    expect(mapTriggerRow({ trigger_name: 'tr', table_name: 't' })).toEqual({
      name: 'tr',
      table: 't',
    })
  })

  it('loads the four information_schema queries', async () => {
    const schema = await loadLiveSchema(
      scripted([
        [
          {
            table_name: 'org',
            column_name: 'id',
            data_type: 'int',
            column_type: 'int',
            character_maximum_length: null,
            extra: '',
            is_nullable: 'NO',
            column_key: 'PRI',
          },
        ],
        [
          {
            table_name: 'org',
            index_name: 'PRIMARY',
            column_name: 'id',
            non_unique: 0,
            seq_in_index: 1,
          },
          {
            table_name: 'pair',
            index_name: 'PRIMARY',
            column_name: 'b',
            non_unique: 0,
            seq_in_index: 2,
          },
          {
            table_name: 'pair',
            index_name: 'PRIMARY',
            column_name: 'a',
            non_unique: 0,
            seq_in_index: 1,
          },
          {
            table_name: 'org',
            index_name: 'UQ_slug',
            column_name: 'slug',
            non_unique: 0,
            seq_in_index: 2,
          },
          {
            table_name: 'org',
            index_name: 'UQ_slug',
            column_name: 'org_id',
            non_unique: 0,
            seq_in_index: 1,
          },
        ],
        [
          {
            table_name: 'child',
            column_name: 'org_id',
            referenced_table_name: 'org',
            referenced_column_name: 'id',
          },
        ],
        [{ trigger_name: 'tr_del', table_name: 'express_session' }],
      ]),
    )
    expect(liveTables(schema)).toEqual(['org'])
    expect(primaryKeyColumns(schema, 'pair')).toEqual(['a', 'b'])
    expect(isSingleIdPrimaryKey(schema, 'org')).toBe(true)
    expect(isSingleIdPrimaryKey(schema, 'pair')).toBe(false)
    expect(columnOn(schema, 'org', 'missing')).toBeUndefined()
    expect(isGeneratedExtra('VIRTUAL GENERATED')).toBe(true)
    expect(isGeneratedExtra('STORED GENERATED')).toBe(true)
    expect(isGeneratedExtra('DEFAULT_GENERATED')).toBe(false)
    expect(isGeneratedExtra('DEFAULT_GENERATED on update CURRENT_TIMESTAMP(3)')).toBe(false)
    expect(isGeneratedExtra('auto_increment')).toBe(false)
    expect(inUniqueIndex(schema, 'org', 'slug')).toBe(true)
    expect(inUniqueIndex(schema, 'org', 'id')).toBe(true)
    expect(foreignKeyFor(schema, 'child', 'org_id')?.referencedTable).toBe('org')
    expect(foreignKeyFor(schema, 'org', 'id')).toBeUndefined()
    expect(uniqueIndexCompanions(schema, 'org', 'slug')).toEqual([['org_id']])
    expect(schema.triggers).toEqual([{ name: 'tr_del', table: 'express_session' }])
  })

  it('ignores a bad maximum length token', () => {
    const column = mapColumnRow({
      table_name: 't',
      column_name: 'c',
      data_type: 'text',
      column_type: 'text',
      character_maximum_length: 'nope',
      extra: '',
      is_nullable: 'YES',
      column_key: '',
    })
    expect(column.characterMaximumLength).toBeNull()
  })
})
