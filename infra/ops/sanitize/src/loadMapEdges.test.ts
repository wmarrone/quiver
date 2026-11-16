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
    expect(() => refineEntry(row({}))).toThrow(/t: a table entry needs class/)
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
    const shared =
      'semantic_role: operational_metadata\n    identifies: none\n    notes: A fixture note long enough for the map schema.'
    const remappedShape = `map_version: 7\nkey_path_remap:\n  - table: snap\n    path: primitives\n    action: structural_remap\n    remap_format: slug\n    remap_domain: snap\n    shape: numeric_object\n    ${shared}\nentries:\n  - table: snap\n    class: safe\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(remappedShape))).toThrow(
      /shape is only allowed on a keep path/,
    )
  })

  it('rejects a repeated column and a repeated path', () => {
    const shared =
      'semantic_role: operational_metadata\n    identifies: none\n    notes: A fixture note long enough for the map schema.'
    const table = `  - table: t\n    class: phi\n    action: keep\n    ${shared}\n`
    const duplicateColumn = `map_version: 5\nentries:\n${table}  - table: t\n    column: a\n    action: keep\n    ${shared}\n  - table: t\n    column: a\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(duplicateColumn))).toThrow(/duplicate table and column/)
    const duplicatePath = `map_version: 5\nentries:\n${table}  - table: t\n    path: a.b\n    action: keep\n    ${shared}\n  - table: t\n    path: a.b\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(duplicatePath))).toThrow(/duplicate table and path/)
  })

  it('rejects a safe column, an unmapped column without paths, and a root list on a phi table', () => {
    const shared =
      'semantic_role: operational_metadata\n    identifies: none\n    notes: A fixture note long enough for the map schema.'
    const safeColumn = `map_version: 5\nentries:\n  - table: org\n    class: safe\n    action: keep\n    ${shared}\n  - table: org\n    column: name\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(safeColumn))).toThrow(/safe table cannot list a column/)
    const unmapped = `map_version: 5\nentries:\n  - table: t\n    class: phi\n    action: keep\n    ${shared}\n  - table: t\n    column: data\n    action: keep\n    unmapped: drop\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(unmapped))).toThrow(/unmapped needs path children/)
    const listed = `map_version: 5\nkey_remap:\n  - table: t\n    column: id\n    remap_format: surrogate_int\n    semantic_role: quiver_surrogate\n    identifies: none\n    notes: not safe\nentries:\n  - table: t\n    class: phi\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(listed))).toThrow(/not class safe/)
    const notPhi = `map_version: 5\nentries:\n  - table: t\n    class: delete_rows\n    action: delete_rows\n    ${shared}\n  - table: t\n    column: data\n    action: keep\n    unmapped: drop\n    ${shared}\n  - table: t\n    path: data.field\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(notPhi))).toThrow(
      /unmapped is only allowed on a phi column/,
    )
    const twice = `map_version: 5\nentries:\n  - table: t\n    class: phi\n    action: keep\n    ${shared}\n  - table: t\n    class: phi\n    action: keep\n    ${shared}\n`
    expect(() => loadMapBytes(Buffer.from(twice))).toThrow(/duplicate class t/)
  })

  it('refuses an audit resource rule that does not match its writer shape', () => {
    const shared =
      'semantic_role: operational_metadata\n    identifies: none\n    notes: A fixture note long enough for the map schema.'
    const tables = `  - table: user\n    class: safe\n    action: keep\n    ${shared}\n  - table: org\n    class: delete_rows\n    action: delete_rows\n    ${shared}\n`
    const map = (rules: string) => `map_version: 6\naudit_resource_id:\n${rules}entries:\n${tables}`
    const keep = '    action: keep\n    notes: fixture\n'
    const lookup = '    action: lookup\n    notes: fixture\n'
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - resource_type: user\n${keep}    lookup: user\n`))),
    ).toThrow(/cannot set lookup/)
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - resource_type: user\n${keep}    else_lookup: user\n`))),
    ).toThrow(/cannot set lookup/)
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - when_value: zero\n${keep}    resource_type: user\n`))),
    ).toThrow(/cannot set a type or an action/)
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - when_value: zero\n${keep}    when_action: list\n`))),
    ).toThrow(/cannot set a type or an action/)
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - when_value: zero\n${keep}    lookup: user\n`))),
    ).toThrow(/cannot set lookup/)
    expect(() => loadMapBytes(Buffer.from(map('  - action: keep\n    notes: fixture\n')))).toThrow(
      /needs a resource_type/,
    )
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - resource_type: user\n${keep}    when_action: list\n`))),
    ).toThrow(/cannot set an action/)
    expect(() => loadMapBytes(Buffer.from(map(`  - resource_type: missing\n${keep}`)))).toThrow(
      /audit resource rule missing names an unknown table/,
    )
    expect(() => loadMapBytes(Buffer.from(map(`  - resource_type: org\n${keep}`)))).toThrow(
      /audit resource rule org is delete_rows/,
    )
    expect(() =>
      loadMapBytes(Buffer.from(map(`  - resource_type: authorization\n${lookup}`))),
    ).toThrow(/needs a resource_type and a lookup/)
    expect(() =>
      loadMapBytes(Buffer.from(map('  - action: lookup\n    notes: fixture\n    lookup: user\n'))),
    ).toThrow(/needs a resource_type and a lookup/)
    expect(() =>
      loadMapBytes(
        Buffer.from(
          map(
            `  - resource_type: authorization\n${lookup}    lookup: user\n    when_value: zero\n`,
          ),
        ),
      ),
    ).toThrow(/cannot set when_value/)
    expect(() =>
      loadMapBytes(
        Buffer.from(map(`  - resource_type: authorization\n${lookup}    lookup: missing\n`)),
      ),
    ).toThrow(/audit resource lookup missing names an unknown table/)
    expect(() =>
      loadMapBytes(
        Buffer.from(map(`  - resource_type: authorization\n${lookup}    lookup: org\n`)),
      ),
    ).toThrow(/audit resource lookup org is delete_rows/)
    expect(() =>
      loadMapBytes(
        Buffer.from(
          map(
            `  - resource_type: authorization\n${lookup}    lookup: user\n    else_lookup: missing\n`,
          ),
        ),
      ),
    ).toThrow(/audit resource else_lookup missing names an unknown table/)
    expect(() =>
      loadMapBytes(
        Buffer.from(
          map(
            `  - resource_type: authorization\n${lookup}    lookup: user\n    else_lookup: org\n`,
          ),
        ),
      ),
    ).toThrow(/audit resource else_lookup org is delete_rows/)
    const duplicate = `  - resource_type: authorization\n${lookup}    lookup: user\n  - resource_type: authorization\n${lookup}    lookup: user\n`
    expect(() => loadMapBytes(Buffer.from(map(duplicate)))).toThrow(/duplicate audit resource rule/)
    const duplicateZero = `  - when_value: zero\n${keep}  - when_value: zero\n${keep}`
    expect(() => loadMapBytes(Buffer.from(map(duplicateZero)))).toThrow(
      /duplicate audit resource rule/,
    )
    const both = `  - resource_type: authorization\n${lookup}    lookup: user\n  - resource_type: authorization\n    when_action: read\n${lookup}    lookup: user\n`
    expect(() => loadMapBytes(Buffer.from(map(both)))).not.toThrow()
  })
})
