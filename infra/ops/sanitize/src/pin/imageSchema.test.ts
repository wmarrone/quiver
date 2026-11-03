import { describe, expect, it } from 'vitest'
import type { MapEntry } from '../map/mapSchema.js'
import {
  assertCloudPaths,
  assertNoDocumentOverride,
  assertSafeColumns,
  assertSchemaMatch,
  loadCloudDocuments,
  localDocumentPaths,
} from './imageSchema.js'
import { IMAGE_COMMIT_PATH, IMAGE_MIGRATIONS_PATH, IMAGE_SAFE_COLUMNS_PATH } from './targets.js'

const ENTRY = [
  { table: 'org', class: 'safe' as const, action: 'keep' as const },
] as unknown as MapEntry[]

describe('image documents', () => {
  it('refuses an environment value that names a document path', () => {
    expect(() =>
      assertNoDocumentOverride({ SANITIZE_IMAGE_MIGRATIONS: '/tmp/other.json' }),
    ).toThrow(/pin_unresolved/)
    expect(() => assertNoDocumentOverride({})).not.toThrow()
  })

  it('reads local documents from the package root and cloud documents only from the fixed paths', () => {
    const local = localDocumentPaths('/pkg')
    expect(local.migrations).toBe('/pkg/image-migrations.json')
    expect(local.columns).toBe('/pkg/image-safe-columns.json')
    expect(local.migrations.startsWith('/opt/sanitize')).toBe(false)

    const opened: string[] = []
    loadCloudDocuments((path) => {
      opened.push(path)
      if (path.endsWith('image-commit')) return 'abc\n'
      if (path.endsWith('image-migrations.json'))
        return JSON.stringify({ head: '1700000000000', names: ['A1700000000000'] })
      return JSON.stringify({ tables: { org: ['id'] } })
    })
    expect(opened).toEqual([IMAGE_MIGRATIONS_PATH, IMAGE_SAFE_COLUMNS_PATH, IMAGE_COMMIT_PATH])
    expect(() => assertCloudPaths(['/tmp/image-migrations.json'])).toThrow(/pin_unresolved/)
  })

  it('refuses an empty migration table, a head that is not 13 digits, and an extra older name', () => {
    const baked = { head: '1700000000001', names: ['A1700000000001'] }
    expect(() => assertSchemaMatch([], baked)).toThrow(/schema_mismatch/)
    expect(() =>
      assertSchemaMatch([{ name: 'A1', timestamp: '1' }], { head: '1', names: ['A1'] }),
    ).toThrow(/schema_mismatch/)
    expect(() =>
      assertSchemaMatch(
        [
          { name: 'A1700000000001', timestamp: '1700000000001' },
          { name: 'Older1700000000000', timestamp: '1700000000000' },
        ],
        baked,
      ),
    ).toThrow(/schema_mismatch/)
    expect(() =>
      assertSchemaMatch([{ name: 'A1700000000001', timestamp: '1700000000001' }], baked),
    ).not.toThrow()
  })

  it('refuses a live safe column that is not in the baked set and passes one that is', () => {
    const baked = { tables: { org: ['id'] } }
    expect(() =>
      assertSafeColumns([{ table: 'org', column: 'added_later' }], baked, ENTRY),
    ).toThrow(/safe_column_unknown/)
    expect(() => assertSafeColumns([{ table: 'org', column: 'id' }], baked, ENTRY)).not.toThrow()
    expect(() =>
      assertSafeColumns([{ table: 'patient', column: 'note' }], baked, ENTRY),
    ).not.toThrow()
  })
})
