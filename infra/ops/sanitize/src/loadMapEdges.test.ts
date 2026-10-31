import { describe, expect, it } from 'vitest'
import { loadMapBytes, refineEntry } from './map/loadMap.js'
import type { MapEntry } from './map/mapSchema.js'

const notes = 'A fixture note long enough for the map schema.'
function row(partial: Partial<MapEntry>): MapEntry {
  return {
    table: 't',
    action: 'keep',
    semantic_role: 'operational_metadata',
    identifies: 'none',
    notes,
    ...partial,
  }
}

describe('loadMap refine', () => {
  it('names the entry that breaks a map rule', () => {
    expect(() => refineEntry(row({}))).toThrow(/t: exactly one/)
    expect(() => refineEntry(row({ column: 'a', path: 'a.b' }))).toThrow(/t.a: exactly one/)
    expect(() =>
      refineEntry(
        row({ path: 'a.b', generalize: 'dob_month_cap90', guard: 'redact_error_line_200' }),
      ),
    ).toThrow(/at most one/)
    expect(() =>
      refineEntry(row({ column: 'a', action: 'non_phi', generalize: 'dob_month_cap90' })),
    ).toThrow(/action is keep/)
    expect(() => refineEntry(row({ column: 'a', action: 'scrub_fake' }))).toThrow(/fake_format/)
    expect(() => refineEntry(row({ column: 'a', fake_format: 'phone' }))).toThrow(/fake_format/)
    expect(() => refineEntry(row({ column: 'a', remap_format: 'slug' }))).toThrow(
      /structural_remap/,
    )
    expect(() => refineEntry(row({ path: 'a.b', action: 'structural_remap' }))).toThrow(
      /remap_domain/,
    )
    expect(() =>
      refineEntry(row({ path: 'a.b', action: 'structural_remap', remap_format: 'scope_key' })),
    ).not.toThrow()
    expect(() => refineEntry(row({ column: 'a', shape: 'numeric_object' }))).toThrow(
      /shape is only allowed on a keep path/,
    )
    expect(() =>
      refineEntry(row({ path: 'a.b', shape: 'numeric_object', guard: 'redact_error_line_200' })),
    ).toThrow(/shape cannot combine/)
    expect(() => refineEntry(row({ path: 'a.b', shape: 'numeric_object' }))).not.toThrow()
  })

  it('rejects a repeated column and a repeated path', () => {
    const shared =
      'semantic_role: operational_metadata\n    identifies: none\n    notes: A fixture note long enough for the map schema.'
    const duplicateColumn = `map_version: 5\nentries:\n  - table: t\n    column: a\n    action: keep\n    ${shared}\n  - table: t\n    column: a\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(duplicateColumn))).toThrow(/duplicate table and column/)
    const duplicatePath = `map_version: 5\nentries:\n  - table: t\n    path: a.b\n    action: keep\n    ${shared}\n  - table: t\n    path: a.b\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(duplicatePath))).toThrow(/duplicate table and path/)
  })
})
