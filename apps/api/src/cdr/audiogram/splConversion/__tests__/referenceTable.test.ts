import { createHash } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  audgReferenceTableSchema,
  editionForTransducer,
  getActiveAudgReferenceTable,
  loadAudgReferenceTable,
  setActiveAudgReferenceTableForTests,
  summarizeAudgReferenceTable,
  type AudgReferenceTableLoadFailure,
} from '../referenceTable'
import { STUB_AUDG_REFERENCE_TABLE } from './fixtures/stubReferenceTable'

describe('referenceTable loader and schema', () => {
  const tempDirs: string[] = []

  function makeTempFile(contents: string): string {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'qvr75-ref-'))
    tempDirs.push(dir)
    const file = path.join(dir, 'table.json')
    writeFileSync(file, contents, 'utf8')
    return file
  }

  afterEach(() => {
    setActiveAudgReferenceTableForTests(undefined)
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      rmSync(dir, { recursive: true, force: true })
    }
    vi.restoreAllMocks()
  })

  it('QVR-75-AC11: rejects unknown edition, transducer, frequency, and key', () => {
    const valid = structuredClone(STUB_AUDG_REFERENCE_TABLE)
    expect(audgReferenceTableSchema.safeParse(valid).success).toBe(true)

    // Unknown edition
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_1996',
            transducer: 'insert',
            keyedBy: 'frequency',
            rows: [{ frequencyHz: 1000, offsetDb: -33 }],
          },
        ],
      }).success,
    ).toBe(false)

    // Unknown transducer (including bone or arbitrary name)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'bone',
            keyedBy: 'frequency',
            rows: [{ frequencyHz: 1000, offsetDb: -33 }],
          },
        ],
      }).success,
    ).toBe(false)

    // Unknown frequency
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'insert',
            keyedBy: 'frequency',
            rows: [{ frequencyHz: 999, offsetDb: -33 }],
          },
        ],
      }).success,
    ).toBe(false)

    // Unknown top-level, section-level, and row-level keys
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        extraKey: true,
      }).success,
    ).toBe(false)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            ...valid.sections[1]!,
            extraSectionKey: 'nope',
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'insert',
            keyedBy: 'frequency',
            rows: [{ frequencyHz: 1000, offsetDb: -33, extraRowKey: 1 }],
          },
        ],
      }).success,
    ).toBe(false)

    // Model-keyed section missing earphoneModel on a row, and duplicate rows/sections
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'headphone',
            keyedBy: 'frequency_and_earphone_model',
            rows: [{ frequencyHz: 1000, offsetDb: -11 }],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'insert',
            keyedBy: 'frequency',
            rows: [
              { frequencyHz: 1000, offsetDb: -33 },
              { frequencyHz: 1000, offsetDb: -33 },
            ],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [
          {
            edition: 'ansi_s3_6_2025',
            transducer: 'headphone',
            keyedBy: 'frequency_and_earphone_model',
            rows: [
              { frequencyHz: 1000, earphoneModel: 'stub-earphone-a', offsetDb: -11 },
              { frequencyHz: 1000, earphoneModel: 'stub-earphone-a', offsetDb: -11 },
            ],
          },
        ],
      }).success,
    ).toBe(false)
    expect(
      audgReferenceTableSchema.safeParse({
        ...valid,
        sections: [valid.sections[1]!, valid.sections[1]!],
      }).success,
    ).toBe(false)
  })

  it('QVR-75-AC11: missing file or hash mismatch turns conversion off', () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const categories: AudgReferenceTableLoadFailure[] = []

    const json = JSON.stringify(STUB_AUDG_REFERENCE_TABLE)
    const validSha = createHash('sha256').update(Buffer.from(json, 'utf8')).digest('hex')
    const wrongSha = 'b'.repeat(64)

    // Missing file
    expect(
      loadAudgReferenceTable({
        filePath: path.join(os.tmpdir(), 'does-not-exist-qvr75.json'),
        expectedSha256: validSha,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()

    // Hash mismatch
    const validFile = makeTempFile(json)
    expect(
      loadAudgReferenceTable({
        filePath: validFile,
        expectedSha256: wrongSha,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()

    // Unpinned hash with path, invalid pin, missing path, invalid json, schema invalid
    expect(
      loadAudgReferenceTable({
        filePath: validFile,
        expectedSha256: null,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()
    expect(
      loadAudgReferenceTable({
        filePath: validFile,
        expectedSha256: 'not-a-sha',
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()
    expect(
      loadAudgReferenceTable({
        filePath: '',
        expectedSha256: validSha,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()

    const badJsonFile = makeTempFile('{not-json')
    const badJsonSha = createHash('sha256').update(Buffer.from('{not-json', 'utf8')).digest('hex')
    expect(
      loadAudgReferenceTable({
        filePath: badJsonFile,
        expectedSha256: badJsonSha,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()

    const badSchemaBody = JSON.stringify({ tableId: 'bad', tableVersion: '1', sections: [] })
    const badSchemaFile = makeTempFile(badSchemaBody)
    const badSchemaSha = createHash('sha256')
      .update(Buffer.from(badSchemaBody, 'utf8'))
      .digest('hex')
    expect(
      loadAudgReferenceTable({
        filePath: badSchemaFile,
        expectedSha256: badSchemaSha,
        onFailure: (cat) => categories.push(cat),
      }),
    ).toBeNull()

    expect(categories).toEqual([
      'missing_file',
      'hash_mismatch',
      'hash_unpinned',
      'invalid_hash_pin',
      'missing_path',
      'invalid_json',
      'schema_invalid',
    ])

    // Logs failure category only — never any stub offset or file path
    const logged = warnSpy.mock.calls.map((c) => String(c[0])).join('\n')
    expect(logged).not.toContain('-11')
    expect(logged).not.toContain('stub_not_a_standard')
    expect(logged).not.toContain(validFile)

    // Matching file + hash loads cleanly
    const loaded = loadAudgReferenceTable({
      filePath: validFile,
      expectedSha256: validSha,
    })
    expect(loaded).toEqual(STUB_AUDG_REFERENCE_TABLE)
  })

  it('summarizes reference metadata with no numeric values and manages active singleton', () => {
    expect(summarizeAudgReferenceTable(null)).toBeNull()
    expect(summarizeAudgReferenceTable(STUB_AUDG_REFERENCE_TABLE)).toEqual({
      edition: 'ansi_s3_6_2025+iso_389_7_2019',
      tableId: 'stub_not_a_standard',
      tableVersion: '0.0.0-stub',
    })
    expect(editionForTransducer('headphone')).toBe('ansi_s3_6_2025')
    expect(editionForTransducer('insert')).toBe('ansi_s3_6_2025')
    expect(editionForTransducer('sound_field')).toBe('iso_389_7_2019')
    expect(editionForTransducer('bone')).toBeNull()
    expect(editionForTransducer('unknown' as never)).toBeNull()

    expect(getActiveAudgReferenceTable()).toBeNull()
    setActiveAudgReferenceTableForTests(STUB_AUDG_REFERENCE_TABLE)
    expect(getActiveAudgReferenceTable()).toEqual(STUB_AUDG_REFERENCE_TABLE)
    setActiveAudgReferenceTableForTests(undefined)
    expect(getActiveAudgReferenceTable()).toBeNull()
  })
})
