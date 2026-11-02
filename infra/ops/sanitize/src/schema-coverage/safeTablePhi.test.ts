import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import { columnHitsPhiSignal, safeTablePhiFindings } from './safeTablePhi.js'
import type { LiveColumn, LiveSchema } from './liveSchema.js'

function col(table: string, column: string): LiveColumn {
  return {
    table,
    column,
    dataType: 'varchar',
    columnType: 'varchar(32)',
    characterMaximumLength: 32,
    extra: '',
    nullable: true,
    columnKey: '',
  }
}

function schema(columns: LiveColumn[]): LiveSchema {
  return { columns, indexes: [], foreignKeys: [], triggers: [] }
}

function entry(partial: Partial<MapEntry> & Pick<MapEntry, 'table' | 'action'>): MapEntry {
  return { semantic_role: 'operational_metadata', identifies: 'none', notes: 'fixture', ...partial }
}

describe('safe table PHI signal', () => {
  it('flags patient_id, ignores clinic address and phone_type and a remapped user id, and a waiver silences email', () => {
    const entries = [
      entry({ table: 'clinic', class: 'safe', action: 'keep' }),
      entry({ table: 'location', class: 'safe', action: 'keep' }),
      entry({ table: 'vendor', class: 'safe', action: 'keep' }),
      entry({ table: 'equipment', class: 'safe', action: 'keep' }),
      entry({ table: 'grant', class: 'safe', action: 'keep' }),
      entry({
        table: 'equipment',
        column: 'assigned_to_user_id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
    ]
    const live = schema([
      col('clinic', 'patient_id'),
      col('clinic', 'note'),
      col('location', 'city'),
      col('vendor', 'city'),
      col('location', 'phone_type'),
      col('equipment', 'assigned_to_user_id'),
      col('grant', 'recipient_email'),
    ])
    const open = safeTablePhiFindings(live, entries)
    expect(open).toEqual([
      'safe key column clinic.patient_id is not in key_remap',
      'possible PHI column clinic.note in safe table; fix the design or reclassify',
      'possible PHI column grant.recipient_email in safe table; fix the design or reclassify',
    ])
    expect(open.join('\n')).not.toContain('location.city')
    expect(open.join('\n')).not.toContain('vendor.city')
    expect(open.join('\n')).not.toContain('phone_type')
    expect(open.join('\n')).not.toContain('assigned_to_user_id')
    const waived = safeTablePhiFindings(live, entries, [
      { table: 'grant', column: 'recipient_email', reason: 'Mark ruled this column safe' },
    ])
    expect(waived).toEqual([
      'safe key column clinic.patient_id is not in key_remap',
      'possible PHI column clinic.note in safe table; fix the design or reclassify',
    ])
    expect(columnHitsPhiSignal('location', 'city')).toBe(false)
    expect(columnHitsPhiSignal('clinic', 'patient_id')).toBe(true)
  })

  it('requires key_remap for an id, a slug, or a foreign key, and a waiver cannot cover a remapped parent', () => {
    const entries = [
      entry({ table: 'clinic', class: 'safe', action: 'keep' }),
      entry({ table: 'org', class: 'safe', action: 'keep' }),
      entry({
        table: 'org',
        column: 'id',
        action: 'structural_remap',
        remap_format: 'surrogate_int',
      }),
      entry({ table: 'person', class: 'phi', action: 'keep' }),
    ]
    const live = schema([
      col('clinic', 'slug'),
      col('clinic', 'sort_order'),
      col('clinic', 'org_id'),
      col('clinic', 'person_id'),
    ])
    live.foreignKeys = [
      { table: 'clinic', column: 'org_id', referencedTable: 'org', referencedColumn: 'id' },
      { table: 'clinic', column: 'person_id', referencedTable: 'person', referencedColumn: 'id' },
    ]
    const findings = safeTablePhiFindings(live, entries, [
      { table: 'clinic', column: 'org_id', reason: 'not enough' },
      { table: 'clinic', column: 'person_id', reason: 'not enough' },
    ])
    expect(findings).toEqual([
      'safe key column clinic.slug is not in key_remap',
      'safe foreign key clinic.org_id must be in key_remap',
      'safe foreign key clinic.person_id must be in key_remap',
    ])
    expect(findings.join('\n')).not.toContain('sort_order')
  })
})
