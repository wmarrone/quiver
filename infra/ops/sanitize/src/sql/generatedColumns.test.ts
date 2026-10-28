import { describe, expect, it } from 'vitest'
import { generatedNames, omitGenerated } from './generatedColumns.js'
import type { LiveColumn } from '../schema-coverage/liveSchema.js'

function column(name: string, extra: string): LiveColumn {
  return {
    table: 't',
    column: name,
    dataType: 'int',
    columnType: 'int',
    characterMaximumLength: null,
    extra,
    nullable: true,
    columnKey: '',
  }
}

describe('generated columns', () => {
  const columns = [
    column('id', ''),
    column('owner_active_target', 'VIRTUAL GENERATED'),
    column('event_at', 'STORED GENERATED'),
    column('other', 'auto_increment'),
  ]

  it('omits every EXTRA that contains GENERATED, including an unknown name', () => {
    expect(generatedNames(columns, 't')).toEqual(new Set(['owner_active_target', 'event_at']))
    expect(generatedNames(columns, 'other')).toEqual(new Set())
    expect(
      omitGenerated('t', ['id', 'owner_active_target', 'event_at', 'other', 'brand_new'], columns),
    ).toEqual(['id', 'other', 'brand_new'])
  })
})
