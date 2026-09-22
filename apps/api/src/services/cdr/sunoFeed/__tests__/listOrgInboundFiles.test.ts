import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { SUNO_ORG_INBOUND_FILE_LIST_CAP } from '@quiver/types'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import {
  assembleInboundFilesResponse,
  indexLatestByNightKind,
  pipelineWaitForHistoryFile,
  type HistoryFileRow,
} from '../listOrgInboundFiles'

function hist(
  overrides: {
    id?: number
    slug: string
    kind: string
    status?: CdrInboundFile['status']
    importStatus?: string | null
    rowCount?: number
    appliedRowCount?: number | null
    deferredRowCount?: number | null
    rowErrorCount?: number | null
    importCursorRow?: number | null
    minSourceUpdatedAt?: Date | null
    maxSourceUpdatedAt?: Date | null
    importedAt?: Date | null
    createdAt?: Date
    drop?: {
      status?: string
      deliveryId?: string
      receivedAt?: Date
      failureReason?: string | null
    }
  },
): HistoryFileRow {
  const deliveryId = overrides.drop?.deliveryId ?? '2026_09_15_02_00_00'
  const file = {
    id: overrides.id ?? 1,
    slug: overrides.slug,
    kind: overrides.kind,
    status: overrides.status ?? 'ok',
    importStatus: overrides.importStatus ?? null,
    rowCount: overrides.rowCount ?? 1,
    appliedRowCount: overrides.appliedRowCount ?? null,
    deferredRowCount: overrides.deferredRowCount ?? null,
    rowErrorCount: overrides.rowErrorCount ?? null,
    importCursorRow: overrides.importCursorRow ?? null,
    minSourceUpdatedAt: overrides.minSourceUpdatedAt ?? null,
    maxSourceUpdatedAt: overrides.maxSourceUpdatedAt ?? null,
    importedAt: overrides.importedAt ?? null,
    createdAt: overrides.createdAt ?? new Date('2026-09-15T06:00:00.000Z'),
    drop: {
      status: 'ok',
      deliveryId,
      receivedAt: new Date('2026-09-15T02:00:00.000Z'),
      failureReason: null,
      ...overrides.drop,
    },
  } as CdrInboundFile
  const nightKey =
    deliveryId.startsWith('2026_09_15')
      ? '2026-09-15'
      : deliveryId.startsWith('2026_09_08')
        ? '2026-09-08'
        : '2026-09-01'
  return { file, nightKey }
}

describe('pipelineWaitForHistoryFile', () => {
  it('marks drop_not_ok when the parent drop is failed', () => {
    const row = hist({
      slug: 'fileli',
      kind: 'line_item',
      drop: { status: 'failed', failureReason: 'count_mismatch' },
    })
    expect(pipelineWaitForHistoryFile(row.file, row.nightKey, new Map(), {})).toBe('drop_not_ok')
  })

  it('marks parent_not_consumed when the same-night parent is still pending', () => {
    const patient = hist({ slug: 'filepat', kind: 'patient', importStatus: null })
    const appointment = hist({ slug: 'fileappt', kind: 'appointment', importStatus: null })
    const latest = new Map([['2026-09-15\0patient', patient]])
    expect(
      pipelineWaitForHistoryFile(appointment.file, appointment.nightKey, latest, {}),
    ).toBe('parent_not_consumed')
  })

  it('waits on the same-night parent even when that parent is not latest of its kind', () => {
    const tonightPatient = hist({
      slug: 'fileptonight',
      kind: 'patient',
      importStatus: null,
      id: 2,
    })
    const lastWeekPatient = hist({
      slug: 'fileplastweek',
      kind: 'patient',
      importStatus: 'consumed',
      drop: { deliveryId: '2026_09_08_02_00_00', receivedAt: new Date('2026-09-08T02:00:00.000Z') },
    })
    const appointment = hist({ slug: 'fileappt', kind: 'appointment' })
    const latest = new Map([
      ['2026-09-15\0patient', tonightPatient],
      ['2026-09-08\0patient', lastWeekPatient],
    ])
    expect(
      pipelineWaitForHistoryFile(appointment.file, appointment.nightKey, latest, {}),
    ).toBe('parent_not_consumed')
  })

  it('does not wait when the same-night parent is consumed', () => {
    const patient = hist({ slug: 'filepat', kind: 'patient', importStatus: 'consumed' })
    const appointment = hist({ slug: 'fileappt', kind: 'appointment' })
    const latest = new Map([['2026-09-15\0patient', patient]])
    expect(
      pipelineWaitForHistoryFile(appointment.file, appointment.nightKey, latest, {}),
    ).toBeNull()
  })

  it('marks older_window_pending when an older same-kind night is still importing', () => {
    const older = hist({
      slug: 'fileapptold',
      kind: 'appointment',
      importStatus: 'importing',
      drop: { deliveryId: '2026_09_08_02_00_00', receivedAt: new Date('2026-09-08T02:00:00.000Z') },
    })
    const newer = hist({ slug: 'fileapptnew', kind: 'appointment', importStatus: null })
    const latest = new Map([
      ['2026-09-08\0appointment', older],
      ['2026-09-15\0appointment', newer],
    ])
    expect(
      pipelineWaitForHistoryFile(newer.file, newer.nightKey, latest, {}),
    ).toBe('older_window_pending')
  })

  it('does not wait older_window when the older same-kind night is consumed', () => {
    const older = hist({
      slug: 'fileapptold',
      kind: 'appointment',
      importStatus: 'consumed',
      drop: { deliveryId: '2026_09_08_02_00_00', receivedAt: new Date('2026-09-08T02:00:00.000Z') },
    })
    const newer = hist({ slug: 'fileapptnew', kind: 'appointment' })
    const latest = new Map([
      ['2026-09-08\0appointment', older],
      ['2026-09-15\0appointment', newer],
    ])
    expect(
      pipelineWaitForHistoryFile(newer.file, newer.nightKey, latest, {}),
    ).toBeNull()
  })
})

describe('assembleInboundFilesResponse', () => {
  it('keeps an older importing file when consumed history exceeds the cap', () => {
    const importing = hist({
      slug: 'fileoldimporting',
      kind: 'patient',
      importStatus: 'importing',
      drop: { deliveryId: '2026_09_01_02_00_00', receivedAt: new Date('2026-09-01T02:00:00.000Z') },
    })
    const consumed = hist({
      slug: 'filenewconsumed',
      kind: 'patient',
      importStatus: 'consumed',
      importedAt: new Date('2026-09-15T08:00:00.000Z'),
    })
    const res = assembleInboundFilesResponse({
      openRows: [importing],
      consumedRows: [consumed],
      consumedListedCount: SUNO_ORG_INBOUND_FILE_LIST_CAP + 12,
      ctx: {},
      cap: SUNO_ORG_INBOUND_FILE_LIST_CAP,
    })
    expect(res.truncated).toBe(true)
    expect(res.listedCount).toBe(SUNO_ORG_INBOUND_FILE_LIST_CAP + 12)
    expect(res.files.map((f) => f.slug)).toEqual(
      expect.arrayContaining(['fileoldimporting', 'filenewconsumed']),
    )
    expect(res.files.find((f) => f.slug === 'fileoldimporting')?.importStatus).toBe('importing')
  })

  it('puts ok children of a failed drop in the payload with drop_not_ok', () => {
    const blocked = hist({
      slug: 'fileblocked',
      kind: 'sale',
      drop: { status: 'failed', failureReason: 'put_failed' },
    })
    const res = assembleInboundFilesResponse({
      openRows: [blocked],
      consumedRows: [],
      consumedListedCount: 0,
      ctx: {},
    })
    expect(res.files).toHaveLength(1)
    expect(res.files[0]?.wait).toBe('drop_not_ok')
    expect(res.files[0]?.dropFailureReason).toBe('put_failed')
    expect(res.truncated).toBe(false)
  })

  it('classifies gap separately from consumed and does not wait', () => {
    const gapped = hist({ slug: 'filegap', kind: 'appointment', importStatus: 'gap' })
    const res = assembleInboundFilesResponse({
      openRows: [gapped],
      consumedRows: [],
      consumedListedCount: 0,
      ctx: {},
    })
    expect(res.files[0]?.importStatus).toBe('gap')
    expect(res.files[0]?.wait).toBeNull()
  })
})

describe('indexLatestByNightKind', () => {
  it('does not treat a failed-drop parent as the same-night wait parent', () => {
    const failedPatient = hist({
      slug: 'filepatfail',
      kind: 'patient',
      drop: { status: 'failed' },
    })
    const appointment = hist({ slug: 'fileappt', kind: 'appointment' })
    const latest = indexLatestByNightKind([failedPatient, appointment])
    expect(latest.has('2026-09-15\0patient')).toBe(false)
    expect(
      pipelineWaitForHistoryFile(appointment.file, appointment.nightKey, latest, {}),
    ).toBeNull()
  })

  it('uses the ok drop parent when a failed-drop sibling exists the same night', () => {
    const failed = hist({
      id: 2,
      slug: 'filepatfail',
      kind: 'patient',
      drop: { status: 'failed' },
    })
    const ok = hist({ id: 1, slug: 'filepatok', kind: 'patient', importStatus: 'consumed' })
    const appointment = hist({ slug: 'fileappt', kind: 'appointment' })
    const latest = indexLatestByNightKind([failed, ok, appointment])
    expect(latest.get('2026-09-15\0patient')?.file.slug).toBe('filepatok')
    expect(
      pipelineWaitForHistoryFile(appointment.file, appointment.nightKey, latest, {}),
    ).toBeNull()
  })

  it('does not show drop_not_ok on a consumed file from a failed drop', () => {
    const row = hist({
      slug: 'fileconsumed',
      kind: 'sale',
      importStatus: 'consumed',
      drop: { status: 'failed' },
    })
    expect(pipelineWaitForHistoryFile(row.file, row.nightKey, new Map(), {})).toBeNull()
  })
})

describe('loadOrgInboundFiles query shape', () => {
  it('scopes by suno_practice_id and leaves the open query uncapped', () => {
    const src = readFileSync(
      join(process.cwd(), 'src/services/cdr/sunoFeed/listOrgInboundFiles.ts'),
      'utf8',
    )
    expect(src).toContain("f.suno_practice_id = :practiceId")
    const openBlock = src.slice(src.indexOf('const openFiles'), src.indexOf('const consumedListedCount'))
    expect(openBlock).not.toContain('.take(')
    expect(openBlock).toContain('.getMany()')
    const consumedBlock = src.slice(
      src.indexOf('const consumedFiles'),
      src.indexOf('return assembleInboundFilesResponse'),
    )
    expect(consumedBlock).toContain(".orderBy('d.receivedAt'")
    expect(consumedBlock).not.toContain('d.received_at')
    expect(consumedBlock).toContain('.take(cap)')
  })
})
