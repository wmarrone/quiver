import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { assertScrubLengths, coverageGate } from './coverageGate.js'
import type { LiveColumn, LiveForeignKey, LiveIndex, LiveSchema } from './liveSchema.js'

const noSafeColumns = { tables: {} }

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return {
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes: 'fixture',
    ...partial,
  }
}

function col(partial: Partial<LiveColumn> & Pick<LiveColumn, 'table' | 'column'>): LiveColumn {
  return {
    dataType: 'int',
    columnType: 'int',
    characterMaximumLength: null,
    extra: '',
    nullable: false,
    columnKey: '',
    ...partial,
  }
}

function schema(parts: Partial<LiveSchema>): LiveSchema {
  return { columns: [], indexes: [], foreignKeys: [], triggers: [], ...parts }
}

function pk(table: string): LiveIndex {
  return { table, indexName: 'PRIMARY', column: 'id', nonUnique: false, seq: 1 }
}

describe('coverage gate', () => {
  const base = schema({
    columns: [
      col({ table: 'org', column: 'id', columnKey: 'PRI' }),
      col({
        table: 'org',
        column: 'name',
        dataType: 'varchar',
        columnType: 'varchar(32)',
        characterMaximumLength: 32,
      }),
    ],
    indexes: [pk('org')],
  })
  const mapped = [
    entry({ table: 'org', class: 'phi', action: 'keep' }),
    entry({
      table: 'org',
      column: 'id',
      action: 'structural_remap',
      remap_format: 'surrogate_int',
    }),
    entry({ table: 'org', column: 'name', action: 'keep' }),
    entry({ table: 'org', path: 'name.extra', action: 'keep' }),
  ]

  it('passes a mapped table and ignores helper tables', () => {
    const live = schema({
      columns: [...base.columns, col({ table: '_sanitize_idmap', column: 'old_id' })],
      indexes: base.indexes,
    })
    expect(() => coverageGate(live, mapped, [], noSafeColumns)).not.toThrow()
  })

  it('fails both directions', () => {
    expect(() =>
      coverageGate(
        schema({
          columns: [...base.columns, col({ table: 'sanitize_x', column: 'evil_col' })],
          indexes: base.indexes,
        }),
        mapped,
        [],
        noSafeColumns,
      ),
    ).toThrow(/unclassified table sanitize_x/)
    expect(() =>
      coverageGate(
        base,
        [...mapped, entry({ table: 'missing', action: 'delete_rows' })],
        [],
        noSafeColumns,
      ),
    ).toThrow(/map table absent missing/)
    expect(() =>
      coverageGate(
        base,
        [...mapped, entry({ table: 'org', column: 'gone', action: 'keep' })],
        [],
        noSafeColumns,
      ),
    ).toThrow(/map column absent org.gone/)
  })

  it('checks scrub lengths, surrogate domains, and generated actions', () => {
    const columns = [
      col({ table: 't', column: 'id', columnKey: 'PRI' }),
      col({
        table: 't',
        column: 'short_unique',
        dataType: 'varchar',
        columnType: 'varchar(12)',
        characterMaximumLength: 12,
      }),
      col({
        table: 't',
        column: 'short_email',
        dataType: 'varchar',
        columnType: 'varchar(20)',
        characterMaximumLength: 20,
      }),
      col({
        table: 't',
        column: 'email',
        dataType: 'varchar',
        columnType: 'varchar(64)',
        characterMaximumLength: 64,
      }),
      col({ table: 't', column: 'org_id' }),
      col({ table: 't', column: 'user_id' }),
      col({ table: 't', column: 'ref_id' }),
      col({ table: 't', column: 'made', extra: 'STORED GENERATED' }),
      col({ table: 't', column: 'kept', extra: 'VIRTUAL GENERATED' }),
      col({ table: 't', column: 'owned', extra: 'VIRTUAL GENERATED' }),
      col({ table: '_sanitize_x', column: 'ghost', extra: 'VIRTUAL GENERATED' }),
    ]
    const indexes: LiveIndex[] = [
      pk('t'),
      { table: 't', indexName: 'UQ', column: 'short_unique', nonUnique: false, seq: 1 },
    ]
    const foreignKeys: LiveForeignKey[] = [
      { table: 't', column: 'user_id', referencedTable: 'user', referencedColumn: 'id' },
    ]
    const live = schema({ columns, indexes, foreignKeys })
    const entries = [
      entry({ table: 't', class: 'phi', action: 'keep' }),
      entry({
        table: 't',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({ table: 't', column: 'short_unique', action: 'scrub_fake', fake_format: 'opaque' }),
      entry({ table: 't', column: 'short_email', action: 'scrub_fake', fake_format: 'email' }),
      entry({ table: 't', column: 'email', action: 'scrub_fake', fake_format: 'email' }),
      entry({
        table: 't',
        column: 'org_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 't',
        column: 'user_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({
        table: 't',
        column: 'ref_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
      entry({ table: 't', column: 'made', action: 'secrets_null' }),
      entry({ table: 't', column: 'kept', action: 'keep' }),
      entry({
        table: 't',
        column: 'owned',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
        remap_domain: 'org',
      }),
    ]
    expect(() => coverageGate(live, entries, [], noSafeColumns)).toThrow(
      /scrub_fake unique index shorter than 16 t.short_unique/,
    )
    const withoutUnique = entries.filter((item) => item.column !== 'short_unique')
    const columnsNoShort = columns.filter((item) => item.column !== 'short_unique')
    const noUniqueIndex = schema({
      columns: columnsNoShort,
      indexes: [pk('t')],
      foreignKeys,
    })
    expect(() => coverageGate(noUniqueIndex, withoutUnique, [], noSafeColumns)).toThrow(
      /scrub_fake shorter than format t.short_email/,
    )
    const longEnough = withoutUnique.filter((item) => item.column !== 'short_email')
    const columnsLong = columnsNoShort.filter((item) => item.column !== 'short_email')
    const longSchema = schema({ columns: columnsLong, indexes: [pk('t')], foreignKeys })
    expect(() => coverageGate(longSchema, longEnough, [], noSafeColumns)).toThrow(
      /surrogate_int missing remap_domain t.org_id/,
    )
    const withDomain = longEnough.map((item) =>
      item.column === 'org_id' ? { ...item, remap_domain: 'org' } : item,
    )
    expect(() => coverageGate(longSchema, withDomain, [], noSafeColumns)).toThrow(
      /generated column action t.made/,
    )
    const kept = withDomain.map((item) =>
      item.column === 'made' ? { ...item, action: 'keep' as const } : item,
    )
    expect(() => coverageGate(longSchema, kept, [], noSafeColumns)).not.toThrow()
  })

  it('passes an unknown column on a safe table and fails a table with no class', () => {
    const live = schema({
      columns: [
        col({ table: 'org', column: 'id', columnKey: 'PRI' }),
        col({ table: 'org', column: 'added_later' }),
      ],
      indexes: [pk('org')],
    })
    const safe = [
      entry({ table: 'org', class: 'safe', action: 'keep' }),
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    expect(() => coverageGate(live, safe, [], { tables: { org: ['id'] } })).toThrow(
      /safe_column_unknown/,
    )
    const named = schema({
      columns: [
        col({ table: 'org', column: 'id', columnKey: 'PRI' }),
        col({ table: 'org', column: 'note', dataType: 'text', columnType: 'text' }),
      ],
      indexes: [pk('org')],
    })
    const lines: string[] = []
    const write = process.stdout.write.bind(process.stdout)
    process.stdout.write = ((chunk: string | Uint8Array) => {
      lines.push(String(chunk))
      return true
    }) as typeof process.stdout.write
    try {
      expect(coverageGate(named, safe, [], { tables: { org: ['id', 'note'] } })).toEqual([
        'possible PHI column org.note in safe table; fix the design or reclassify',
      ])
    } finally {
      process.stdout.write = write
    }
    expect(lines.join('')).toContain('possible PHI column org.note')
    expect(() =>
      coverageGate(
        schema({
          columns: [
            col({ table: 'org', column: 'id', columnKey: 'PRI' }),
            col({ table: 'org', column: 'slug', dataType: 'varchar', columnType: 'varchar(64)' }),
          ],
          indexes: [pk('org')],
        }),
        safe,
        [],
        noSafeColumns,
      ),
    ).toThrow(/safe key column org.slug/)
    expect(() =>
      coverageGate(
        live,
        safe.filter((item) => item.class === undefined),
        [],
        noSafeColumns,
      ),
    ).toThrow(/unclassified table org/)
  })

  it('skips a scrub entry whose live column is already gone', () => {
    expect(() =>
      assertScrubLengths(schema({ columns: [] }), [
        entry({ table: 't', column: 'email', action: 'scrub_fake', fake_format: 'email' }),
        entry({ table: 't', column: 'name', action: 'keep' }),
      ]),
    ).not.toThrow()
  })
})
