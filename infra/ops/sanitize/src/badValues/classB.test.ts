import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { assertClassB, CLASS_B_STOPS, requireClassB, type ClassBStop } from './classB.js'

describe('class B stops', () => {
  it('has a planted case for every stop and refuses an unknown kind', () => {
    const bad: Record<string, unknown> = {
      structure: { value: 'broken' },
      unmapped_table: { value: 'missing-table' },
      unmapped_column: { value: 'missing-column' },
      map_determination_mismatch: { value: 'mismatch' },
      watermark: { value: 'missing-watermark' },
      identity_probe: { value: 'wrong-server' },
      provenance: { value: 'wrong-clone' },
      json_id_path: { value: 'unmapped-id' },
      host_type: { value: 'other' },
      min_id: { id: 0 },
      orphan_ceiling: { id: 1001 },
    }
    for (const kind of CLASS_B_STOPS) {
      expect(() => assertClassB(kind, bad[kind])).toThrow(/fixture\.column count=1/)
      expect(() => assertClassB(kind, { value: 'clinic', id: 1 })).not.toThrow()
    }
    expect(() => assertClassB('schema_mismatch', {})).toThrow(/no planted case/)
    expect(() => requireClassB('schema_mismatch' as ClassBStop)).toThrow(/no planted case/)
  })

  it('names each stop from the check that can throw it', () => {
    const root = join(dirname(fileURLToPath(import.meta.url)), '..')
    const files: string[] = []
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name)
        if (statSync(path).isDirectory()) walk(path)
        else if (name.endsWith('.ts') && !name.endsWith('.test.ts') && !name.endsWith('classB.ts'))
          files.push(path)
      }
    }
    walk(root)
    const text = files.map((path) => readFileSync(path, 'utf8')).join('\n')
    for (const kind of CLASS_B_STOPS) expect(text, kind).toContain(`requireClassB('${kind}')`)
  })
})
