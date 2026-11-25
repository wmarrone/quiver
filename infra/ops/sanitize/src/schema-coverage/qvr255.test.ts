import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadMap } from '../map/loadMap.js'
import { parentColumn } from '../map/parentColumn.js'
import { applyColumnWrites } from '../transform/applyColumnWrites.js'
import { assertLiveColumnsMapped, assertLiveTablesMapped } from './coverageGate.js'
import { stripUnmapped } from './dropUnmapped.js'
import { identifierKey } from './identifierKey.js'
import { jsonPathWalk, type StreamConn } from './jsonPathWalk.js'
import { assertArtifactKeysMapped, jsonKeyArtifacts } from './jsonKeyArtifacts.js'
import { isCount, isTransactionStatement } from '../testSetup/pagedSql.js'
import type { LiveSchema, SqlConn } from './liveSchema.js'
import { PATH_MAPPED_COLUMNS, VENDOR_SHAPED_JSON_COLUMNS } from './pathMappedColumns.js'
import { MEASURE_DATA_PIN, PATIENT_ACTIONS, REFERENCE_IDS_PIN } from './qvr255.pins.js'

const mapPath = fileURLToPath(new URL('../../classification-map.yaml', import.meta.url))

function loaded() {
  return loadMap(mapPath)
}

function streamOf(match: (sql: string) => boolean, doc: unknown): StreamConn {
  return {
    streamQuery(sql: string) {
      const rows = match(sql) ? [{ doc }] : []
      return (async function* () {
        for (const row of rows) yield row
      })()
    },
  }
}

function emptySchema(columns: LiveSchema['columns'] = []): LiveSchema {
  return { columns, indexes: [], foreignKeys: [], triggers: [] }
}

describe('QVR-255 sanitize map', () => {
  it('QVR-255-AC1-walk: a new result_counts key does not throw', async () => {
    const map = loaded()
    await expect(
      jsonPathWalk(
        streamOf((sql) => sql.includes('scheduled_work_item') && sql.includes('result_counts'), {
          rowsDeleted: 4,
        }),
        map.map.entries,
      ),
    ).resolves.toBeDefined()
  })

  it('QVR-255-AC1-guard: keeps a finite number and removes a string', async () => {
    const map = loaded()
    const updates: unknown[] = []
    const conn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: sql.includes('result_counts') ? 1 : 0 }], []]
        if (sql.includes('result_counts') && sql.startsWith('SELECT')) {
          return [[{ id: '1', value: { rowsDeleted: 4, note: 'QV255SENTINEL' } }], []]
        }
        if (sql.startsWith('SELECT')) return [[], []]
        if (sql.startsWith('UPDATE') && sql.includes('result_counts')) updates.push(params?.[1])
        return [[], []]
      },
    }
    const schema = emptySchema([
      {
        table: 'scheduled_work_item',
        column: 'result_counts',
        dataType: 'json',
        columnType: 'json',
        characterMaximumLength: null,
        extra: '',
        nullable: true,
        columnKey: '',
      },
    ])
    await applyColumnWrites(
      conn,
      schema,
      map.map.entries.filter(
        (entry) => entry.table === 'scheduled_work_item' && entry.column === 'result_counts',
      ),
      'pepper',
      new Date('2026-11-24T00:00:00Z'),
      'run',
    )
    const written = JSON.parse(String(updates[0])) as { rowsDeleted?: number; note?: string }
    expect(written.rowsDeleted).toBe(4)
    expect(JSON.stringify(written)).not.toContain('QV255SENTINEL')
  })

  it('QVR-255-AC2-gate: an unmapped column and a new table still fail', () => {
    const entries = loaded().map.entries
    const schema = emptySchema([
      {
        table: 'cdr_patient',
        column: 'given_name',
        dataType: 'varchar',
        columnType: 'varchar',
        characterMaximumLength: 64,
        extra: '',
        nullable: true,
        columnKey: '',
      },
    ])
    expect(() =>
      assertLiveColumnsMapped(
        schema,
        entries.filter((entry) => entry.column !== 'given_name'),
      ),
    ).toThrow(/unmapped column cdr_patient\.given_name/)
    expect(() =>
      assertLiveTablesMapped(
        emptySchema([
          {
            table: 'brand_new_table',
            column: 'id',
            dataType: 'int',
            columnType: 'int',
            characterMaximumLength: null,
            extra: '',
            nullable: false,
            columnKey: 'PRI',
          },
        ]),
        entries,
      ),
    ).toThrow(/unclassified table brand_new_table/)
  })

  it('QVR-255-AC3c-unclassified: a JSON column with no map entry fails the gate', () => {
    const entries = loaded().map.entries.filter(
      (entry) => !(entry.table === 'cdr_patient_measure' && entry.column === 'data'),
    )
    const schema = emptySchema([
      {
        table: 'cdr_patient_measure',
        column: 'data',
        dataType: 'json',
        columnType: 'json',
        characterMaximumLength: null,
        extra: '',
        nullable: true,
        columnKey: '',
      },
    ])
    expect(() => assertLiveColumnsMapped(schema, entries)).toThrow(
      /unmapped column cdr_patient_measure\.data/,
    )
  })

  it('QVR-255-AC2-key: every artifact key has a map path, and a missing one names the path', () => {
    const entries = loaded().map.entries
    expect(() => assertArtifactKeysMapped(entries)).not.toThrow()
    const dropped = entries.filter((entry) => entry.path !== 'scores[].band')
    expect(() => assertArtifactKeysMapped(dropped)).toThrow(
      'workflow_response.scores: key "band" has no map entry. Add a path entry for scores[].band.',
    )
    const paths = new Set(jsonKeyArtifacts().flatMap((artifact) => artifact.paths))
    for (const path of [
      'schema.scaleDefinitions[].id',
      'schema.questions[].rows[].id',
      'schema.questions[].rows[].scaleDefinitionId',
      'schema.questions[].subFields[].id',
      'schema.questions[].columns[].id',
      'scores[].band',
      'reference_ids_json[].resourceId',
    ]) {
      expect(paths.has(path), path).toBe(true)
    }
  })

  it('QVR-255-AC2-vendor: the vendor list is one named column with unmapped drop', () => {
    const source = readFileSync(
      fileURLToPath(new URL('./pathMappedColumns.ts', import.meta.url)),
      'utf8',
    )
    expect(source).toContain(
      "export const VENDOR_SHAPED_JSON_COLUMNS = ['cdr_patient_measure.data']",
    )
    expect(source).not.toMatch(/VENDOR_SHAPED_JSON_COLUMNS = [^[]*\//)
    expect([...VENDOR_SHAPED_JSON_COLUMNS]).toEqual(['cdr_patient_measure.data'])
    const column = loaded().map.entries.find(
      (entry) => entry.table === 'cdr_patient_measure' && entry.column === 'data',
    )
    expect(column?.unmapped).toBe('drop')
  })

  it('QVR-255-AC2-partition and AC3-list: path parents match the closed list', () => {
    const entries = loaded().map.entries
    const parents = new Set(
      entries
        .filter((entry) => entry.path !== undefined)
        .map((entry) => `${entry.table}.${parentColumn(entry.path ?? '')}`),
    )
    expect([...parents].sort()).toEqual([...PATH_MAPPED_COLUMNS].sort())
    const artifacts = new Set(jsonKeyArtifacts().map((artifact) => artifact.column))
    for (const parent of parents) {
      const vendor = (VENDOR_SHAPED_JSON_COLUMNS as readonly string[]).includes(parent)
      const artifact = artifacts.has(parent)
      expect(vendor || artifact).toBe(true)
    }
    const primitives = jsonKeyArtifacts().find(
      (artifact) => artifact.column === 'rpt_org_location_monthly_kpi_snapshot.primitives',
    )
    expect(primitives?.kind).toBe('numeric_object')
    expect(
      entries.some(
        (entry) =>
          entry.table === 'rpt_org_location_monthly_kpi_snapshot' &&
          entry.path === 'primitives' &&
          entry.shape === 'numeric_object',
      ),
    ).toBe(true)
  })

  it('QVR-255-AC3c-safe and AC3c-ignore: result_counts stays phi and is not an ignore column', () => {
    const entries = loaded().map.entries
    const table = entries.find(
      (entry) => entry.table === 'scheduled_work_item' && entry.class === 'phi',
    )
    expect(table?.class).toBe('phi')
    const column = entries.find(
      (entry) => entry.table === 'scheduled_work_item' && entry.column === 'result_counts',
    )
    expect(column?.class).toBeUndefined()
    expect(column?.json_walk).toBeUndefined()
    expect(column?.guard).toBe('errors_summary_counts')
    const ignored = entries.filter((entry) => entry.json_walk === 'ignore')
    expect(ignored.map((entry) => `${entry.table}.${entry.column}`)).toEqual([
      'scheduled_work_item.payload_json',
    ])
    const provenance = entries.filter((entry) => entry.path?.startsWith('scoring_provenance'))
    expect(provenance).toEqual([])
    const provenanceColumn = entries.find(
      (entry) => entry.table === 'workflow_response' && entry.column === 'scoring_provenance',
    )
    expect(provenanceColumn?.action).toBe('keep')
    expect(provenanceColumn?.guard).toBeUndefined()
    expect(provenanceColumn?.json_walk).toBeUndefined()
    const omittedPaths = entries.filter((entry) => entry.path?.startsWith('omitted_paths_json'))
    expect(omittedPaths).toEqual([])
    const omitted = entries.find(
      (entry) => entry.table === 'cdr_source_capture' && entry.column === 'omitted_paths_json',
    )
    expect(omitted?.guard).toBe('plain_path_segments')
  })

  it('QVR-255-AC3c-omit: a missing unmapped still throws the key', async () => {
    const entries = [
      {
        table: 'workflow_response',
        class: 'phi' as const,
        action: 'keep' as const,
        semantic_role: 'operational_metadata' as const,
        identifies: 'none' as const,
        notes: 'fixture',
      },
      {
        table: 'workflow_response',
        column: 'scores',
        action: 'keep' as const,
        semantic_role: 'operational_metadata' as const,
        identifies: 'none' as const,
        notes: 'fixture',
      },
      {
        table: 'workflow_response',
        path: 'scores[].name',
        action: 'keep' as const,
        semantic_role: 'operational_metadata' as const,
        identifies: 'none' as const,
        notes: 'fixture',
      },
    ]
    await expect(
      jsonPathWalk(
        streamOf((sql) => sql.includes('scores'), [{ name: 'total', extra: 1 }]),
        entries,
      ),
    ).rejects.toThrow(/unmapped json path workflow_response\.scores\[\]\.extra/)
  })

  it('QVR-255-AC3d and AC3d-patient: the pinned columns and patient actions are unchanged', async () => {
    const entries = loaded().map.entries
    const pinOf = (table: string, column: string) =>
      entries
        .filter(
          (entry) =>
            entry.table === table &&
            (entry.column === column ||
              entry.path === column ||
              entry.path?.startsWith(`${column}.`) === true ||
              entry.path?.startsWith(`${column}[`) === true),
        )
        .map((entry) =>
          [
            entry.column ?? entry.path,
            entry.action,
            entry.guard ?? '',
            entry.fake_format ?? '',
            entry.unmapped ?? '',
            entry.identifies,
          ].join('|'),
        )
        .sort()
    expect(pinOf('cdr_patient_measure', 'data')).toEqual([...MEASURE_DATA_PIN])
    expect(pinOf('noah_es_event', 'reference_ids_json')).toEqual([...REFERENCE_IDS_PIN])
    const resource = entries.find(
      (entry) =>
        entry.table === 'noah_es_event' && entry.path === 'reference_ids_json[].resourceId',
    )
    expect(resource?.action).toBe('scrub_fake')
    expect(resource?.fake_format).toBe('opaque')
    expect(resource?.identifies).toBe('patient')
    const counts = new Map<string, number>()
    const next = stripUnmapped(
      [{ rel: 'self', resourceId: 'keep-me', smith: 'QV255SENTINEL' }],
      'reference_ids_json',
      new Set(['reference_ids_json[].rel', 'reference_ids_json[].resourceId']),
      new Set(),
      counts,
    )
    expect(next).toEqual([{ rel: 'self', resourceId: 'keep-me' }])
    expect(counts.get('reference_ids_json[].<other>')).toBe(1)
    let stored: unknown = [{ rel: 'self', resourceId: 'keep-me' }]
    const scrubConn: SqlConn = {
      async query(sql: string, params?: unknown[]) {
        if (sql.includes('_sanitize_clone_watermark')) return [[{ run_id: 'run' }], []]
        if (isTransactionStatement(sql)) return [[], []]
        if (isCount(sql)) return [[{ n: 1 }], []]
        if (sql.startsWith('SELECT')) return [[{ id: '4', doc: stored }], []]
        if (sql.startsWith('UPDATE') && typeof params?.[1] === 'string')
          stored = JSON.parse(params[1])
        return [[], []]
      },
    }
    const { applyJsonWrites } = await import('../transform/applyJsonWrites.js')
    await applyJsonWrites(
      scrubConn,
      entries.filter(
        (entry) =>
          entry.table === 'noah_es_event' &&
          (entry.class !== undefined ||
            entry.column === 'reference_ids_json' ||
            entry.path?.startsWith('reference_ids_json') === true),
      ),
      'pepper',
      new Date('2026-11-24T00:00:00Z'),
      'run',
    )
    const scrubbed = stored as { rel: string; resourceId: string }[]
    expect(scrubbed[0]?.rel).toBe('self')
    expect(scrubbed[0]?.resourceId).toMatch(/^[0-9a-f]{8,32}$/)
    expect(scrubbed[0]?.resourceId).not.toBe('keep-me')
    const patient = entries
      .filter((entry) => entry.identifies === 'patient')
      .map((entry) => `${entry.table}.${entry.column ?? entry.path ?? '(table)'} ${entry.action}`)
      .sort()
    expect(patient).toEqual([...PATIENT_ACTIONS])
  })
  it('identifier keys match the safe-id predicate', () => {
    expect(identifierKey('id')).toBe(true)
    expect(identifierKey('scaleDefinitionId')).toBe(true)
    expect(identifierKey('documentKey')).toBe(false)
    expect(identifierKey('name')).toBe(false)
  })
})
