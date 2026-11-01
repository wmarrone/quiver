import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap, loadMapBytes } from './loadMap.js'

function fixture(generalizeLine: string): string {
  const extra = generalizeLine === '' ? '' : `\n    ${generalizeLine}`
  return `
map_version: 1
entries:
  - table: cdr_patient
    class: phi
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: table class
  - table: cdr_patient
    column: date_of_birth
    action: keep
    semantic_role: quasi_identifier
    identifies: patient
    notes: date of birth${extra}
`
}

function nameFixture(action: string, extra: string): string {
  const line = extra === '' ? '' : `\n    ${extra}`
  return `
map_version: 1
entries:
  - table: cdr_patient
    class: phi
    action: keep
    semantic_role: direct_identifier
    identifies: patient
    notes: table class
  - table: cdr_patient
    column: given_name
    action: ${action}
    semantic_role: direct_identifier
    identifies: patient
    notes: person name${line}
`
}

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))

describe('loadMap', () => {
  it('loads map v6 with a format on every scrub_fake entry (QVR-19-AC28)', () => {
    const loaded = loadMap(mapPath)
    expect(loaded.map.map_version).toBe(6)
    const fakes = loaded.map.entries.filter((entry) => entry.action === 'scrub_fake')
    expect(fakes).toHaveLength(121)
    for (const entry of fakes) expect(entry.fake_format).toBeTruthy()
  })

  it('exposes generalize on date of birth and drops it when the field is removed (QVR-19-AC11)', () => {
    const loaded = loadMap(mapPath)
    const dob = loaded.map.entries.find(
      (entry) => entry.table === 'cdr_patient' && entry.column === 'date_of_birth',
    )
    expect(dob?.generalize).toBe('dob_month_cap90')
    expect(dob?.action).toBe('keep')
    const withField = loadMapBytes(Buffer.from(fixture('generalize: dob_month_cap90')))
    const without = loadMapBytes(Buffer.from(fixture('')))
    const withDob = withField.map.entries.find((entry) => entry.column === 'date_of_birth')
    const withoutDob = without.map.entries.find((entry) => entry.column === 'date_of_birth')
    expect(withDob?.generalize).toBe('dob_month_cap90')
    expect(withoutDob?.generalize).toBeUndefined()
  })

  it('changes the loaded action for given_name only after the YAML flip (QVR-19-AC4)', () => {
    const before = loadMap(mapPath).map.entries.find(
      (entry) => entry.table === 'cdr_patient' && entry.column === 'given_name',
    )
    expect(before?.action).toBe('scrub_fake')
    const scrubbed = loadMapBytes(Buffer.from(nameFixture('scrub_fake', 'fake_format: name_part')))
    const kept = loadMapBytes(Buffer.from(nameFixture('keep', '')))
    const scrubbedName = scrubbed.map.entries.find((entry) => entry.column === 'given_name')
    const keptName = kept.map.entries.find((entry) => entry.column === 'given_name')
    expect(scrubbedName?.action).toBe('scrub_fake')
    expect(keptName?.action).toBe('keep')
  })

  it('requires a reason for an orphan limit and has no root orphan list', () => {
    const limited = `
map_version: 1
entries:
  - table: audit_log
    class: phi
    action: keep
    semantic_role: operational_metadata
    identifies: none
    notes: table class
  - table: audit_log
    column: resource_id
    action: structural_remap
    semantic_role: operational_metadata
    identifies: none
    notes: orphan limit
    remap_format: resource_id
    orphan_policy: clear
    orphan_limit: 2
`
    expect(() => loadMapBytes(Buffer.from(limited))).toThrow(/orphan_limit needs a reason/)
    const reasoned = limited.replace(
      'orphan_limit: 2',
      'orphan_limit: 2\n    reason: counted on the restored copy',
    )
    expect(loadMapBytes(Buffer.from(reasoned)).map.entries[1]?.reason).toBe(
      'counted on the restored copy',
    )
    expect(() =>
      loadMapBytes(Buffer.from(`orphan_policy:\n  - table: audit_log\n${limited}`)),
    ).toThrow(/orphan_policy/)
  })

  it('rejects an unknown fake_format before any AWS call', () => {
    const yaml = `
map_version: 1
entries:
  - table: cdr_patient
    column: email
    action: scrub_fake
    semantic_role: direct_identifier
    identifies: patient
    notes: bad format
    fake_format: email2
`
    expect(() => loadMapBytes(Buffer.from(yaml))).toThrow()
  })
})
