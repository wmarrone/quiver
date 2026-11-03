import '../testSetup/localOnly.js'
import { describe, expect, it } from 'vitest'
import { assertClassB, CLASS_B_STOPS } from './classB.js'

const PLANTED: Record<(typeof CLASS_B_STOPS)[number], unknown> = {
  structure: { value: 'broken' },
  unmapped_table: { value: 'missing-table' },
  unmapped_column: { value: 'missing-column' },
  map_determination_mismatch: { value: 'mismatch' },
  watermark: { value: 'missing-watermark' },
  identity_probe: { value: 'wrong-server' },
  provenance: { value: 'wrong-clone' },
  json_id_path: { value: 'unmapped-id' },
  host_type: { value: 'not-a-host' },
  min_id: { id: 0 },
  orphan_ceiling: { id: 1001 },
}

describe('class B planted cases (AC 5)', () => {
  it.each(CLASS_B_STOPS)('stops on planted %s', (kind) => {
    expect(() => assertClassB(kind, PLANTED[kind])).toThrow(/count=1/)
  })

  it('fails when a kind has no planted case', () => {
    expect(() => assertClassB('schema_mismatch', { value: 'x' })).toThrow(/no planted case/)
  })
})
