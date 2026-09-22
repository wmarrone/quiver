import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import { EHR_SYSTEM_BY_KEY, SUNO_ARCHIVE_PREFIX, SUNO_SPLIT_PREFIX } from '@quiver/types'
import { shouldRunFeedImport } from '../../CdrHarvestService'
import {
  canConsumeWindow,
  fileApplyOutcome,
  parentFileWait,
  patientCsvGateShouldOpen,
} from '../../ingestGraph'
import type { SunoSplitGetStore } from '../../sunoSplit/sunoSplitPorts'
import { feedRowPracticeIdEquals, headerIndex } from '../csvRow'
import { hashSunoPatientFeedRow, hashSunoVisitFeedRow } from '../feedHash'
import { isFeedProjectError } from '../discardedAtCell'
import { eofImportPersist, feedThreeCountOk, seedFeedPassCounters } from '../feedImportResult'
import { projectCdrPatientFromSunoFeedRow } from '../projectPatientFeed'
import { projectCdrVisitFromSunoFeedRow } from '../projectVisitFeed'
import { visitStatusFromFeedLabel } from '../visitStatusLabel'
import { streamFeedDataRows } from '../streamFeedFile'
import {
  countsTowardInProgressFeedLease,
  drainFeedImportCandidates,
  IN_PROGRESS_FEED_NOT_HELD_SQL,
  isDispatchKind,
  isFeedImportCandidateRow,
  listFeedImportCandidates,
  orgClaimsSunoPractice,
  type FeedCandidate,
} from '../feedCandidates'
import type * as FeedCandidatesModule from '../feedCandidates'
import { importStatusToSynthetic } from '../importStatusMap'
import { shouldClearSunoApiDeactivatedAt, SUNO_EHR_SYSTEM_CODE } from '../sunoDeactivatedAtClear'
import { importPendingFeedFiles } from '../importPendingFeedFiles'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import type { Org } from '../../../../entities/Org'
import type { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import type { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'

vi.mock('../feedCandidates', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedCandidatesModule>()
  return {
    ...actual,
    listFeedImportCandidates: vi.fn(),
  }
})

const listCandidates = vi.mocked(listFeedImportCandidates)

function csv(lines: string[]): Readable {
  return Readable.from([lines.join('\n') + '\n'])
}

const PATIENT_HEADERS = [
  'practice_id',
  'patient_id',
  'patient_first_name',
  'patient_last_name',
  'patient_full_name',
  'patient_primary_phone',
  'patient_dob',
  'patient_discarded_at',
  'patient_updated_at',
  'patient_created_at',
  'clinic_id',
]

function patientFields(overrides: Record<string, string> = {}): string[] {
  const row: Record<string, string> = {
    practice_id: '1663',
    patient_id: '522376',
    patient_first_name: 'Ada',
    patient_last_name: 'Lovelace',
    patient_full_name: 'Ada Lovelace',
    patient_primary_phone: '4175550100',
    patient_dob: '12/10/1970',
    patient_discarded_at: '',
    patient_updated_at: '2025-02-03 16:47:36.070419+00:00',
    patient_created_at: '10/02/2024',
    clinic_id: '2358',
    ...overrides,
  }
  return PATIENT_HEADERS.map((h) => row[h] ?? '')
}

describe('shouldRunFeedImport', () => {
  it('is off unless the scheduled-job opt-in and a split Get store are both set', () => {
    const splitGet: SunoSplitGetStore = { getObjectStreamByKey: async () => ({ body: csv([]), contentLength: 0 }) }
    expect(shouldRunFeedImport({})).toBe(false)
    expect(shouldRunFeedImport({ importPendingFeedFiles: true })).toBe(false)
    expect(shouldRunFeedImport({ splitGet })).toBe(false)
    expect(shouldRunFeedImport({ importPendingFeedFiles: true, splitGet })).toBe(true)
  })
})

describe('patient feed projection', () => {
  it('projects nonempty shared demographics and omits phoneType', () => {
    const p = projectCdrPatientFromSunoFeedRow(PATIENT_HEADERS, patientFields())
    expect(isFeedProjectError(p)).toBe(false)
    if (isFeedProjectError(p)) return
    expect(p.ehrId).toBe('522376')
    expect(p.givenName).toBe('Ada')
    expect(p.dateOfBirth).toBe('1970-12-10')
    expect(p.phone).toBe('4175550100')
    expect('phoneType' in p).toBe(false)
    expect(p.deactivatedAt).toBeNull()
    expect(p.ehrUpdatedAt?.toISOString()).toBe('2025-02-03T16:47:36.070Z')
  })

  it('API is_active is not this channel — empty discarded_at is present null', () => {
    const p = projectCdrPatientFromSunoFeedRow(PATIENT_HEADERS, patientFields({ patient_discarded_at: '' }))
    expect(isFeedProjectError(p)).toBe(false)
    if (isFeedProjectError(p)) return
    expect(Object.prototype.hasOwnProperty.call(p, 'deactivatedAt')).toBe(true)
    expect(p.deactivatedAt).toBeNull()
  })

  it('unparseable discarded_at omits deactivatedAt and is a project error', () => {
    const p = projectCdrPatientFromSunoFeedRow(
      PATIENT_HEADERS,
      patientFields({ patient_discarded_at: 'not-a-timestamp' }),
    )
    expect(isFeedProjectError(p)).toBe(true)
  })

  it('includes discarded_at in the hash so a later tombstone applies', () => {
    const a = hashSunoPatientFeedRow(PATIENT_HEADERS, patientFields())
    const b = hashSunoPatientFeedRow(
      PATIENT_HEADERS,
      patientFields({ patient_discarded_at: '2026-09-07 04:01:55.000000+00:00' }),
    )
    expect(a.hex).not.toBe(b.hex)
  })

  it('excludes created/updated stamps from the hash', () => {
    const a = hashSunoPatientFeedRow(PATIENT_HEADERS, patientFields())
    const b = hashSunoPatientFeedRow(
      PATIENT_HEADERS,
      patientFields({ patient_updated_at: '2026-09-08 00:00:00.000000+00:00' }),
    )
    expect(a.hex).toBe(b.hex)
  })
})

describe('visit feed projection', () => {
  const headers = [
    'practice_id',
    'appointment_id',
    'patient_id',
    'clinic_id',
    'appointment_date',
    'appointment_start_time',
    'appointment_end_time',
    'appointment_status',
    'outcome',
    'appointment_discarded_at',
    'appointment_updated_at',
  ]

  it('composes UTC and maps Noshow; omits empty status and time', () => {
    const row = projectCdrVisitFromSunoFeedRow(headers, [
      '1663',
      '9001',
      '522376',
      '2358',
      '10/03/2024',
      '02:30 PM',
      '',
      'Noshow',
      'Excluded',
      '',
      '2025-02-03 16:47:36.070419+00:00',
    ])
    expect(isFeedProjectError(row)).toBe(false)
    if (isFeedProjectError(row)) return
    expect(row.scheduledAt?.toISOString()).toBe('2024-10-03T14:30:00.000Z')
    expect('scheduledEndAt' in row).toBe(false)
    expect(row.status).toBe('no_show')
    expect(row.outcome).toBe('Excluded')
    expect(row.deactivatedAt).toBeNull()
    expect(visitStatusFromFeedLabel('Noshow')).toBe('no_show')
    expect(visitStatusFromFeedLabel('')).toBeUndefined()
    expect('status' in projectCdrVisitFromSunoFeedRow(headers, [
      '1663',
      '9001',
      '522376',
      '2358',
      '10/03/2024',
      '',
      '03:00 PM',
      '',
      'Excluded',
      '',
      '2025-02-03 16:47:36.070419+00:00',
    ])).toBe(false)
    expect(
      'scheduledAt' in
        projectCdrVisitFromSunoFeedRow(headers, [
          '1663',
          '9001',
          '522376',
          '2358',
          '10/03/2024',
          '',
          '03:00 PM',
          'Confirmed',
          'Excluded',
          '',
          '2025-02-03 16:47:36.070419+00:00',
        ]),
    ).toBe(false)
  })

  it('unparseable appointment_discarded_at is a project error and omits deactivatedAt', () => {
    const row = projectCdrVisitFromSunoFeedRow(headers, [
      '1663',
      '9001',
      '522376',
      '2358',
      '10/03/2024',
      '02:30 PM',
      '03:00 PM',
      'Confirmed',
      'Excluded',
      'not-a-timestamp',
      '2025-02-03 16:47:36.070419+00:00',
    ])
    expect(isFeedProjectError(row)).toBe(true)
    expect('deactivatedAt' in row).toBe(false)
  })

  it('includes discarded_at in the visit hash', () => {
    const fields = ['1663', '9001', '522376', '2358', '10/03/2024', '02:30 PM', '03:00 PM', '', '', '', '']
    const later = [...fields]
    later[10] = '2026-09-07 04:01:55.000000+00:00'
    later[9] = '2026-09-07 04:01:55.000000+00:00'
    expect(hashSunoVisitFeedRow(headers, fields).hex).not.toBe(hashSunoVisitFeedRow(headers, later).hex)
  })
})

describe('feed file stream resume and headers', () => {
  it('skips already-processed data rows and does not treat the header as a data row', async () => {
    const seen: number[] = []
    const streamed = await streamFeedDataRows({
      body: csv(['practice_id,patient_id', '1663,1', '1663,2', '1663,3']),
      kind: 'patient',
      resumeAfterRow: 0,
      shouldStop: () => false,
      onRow: async ({ dataRowIndex }) => {
        seen.push(dataRowIndex)
        return 'applied'
      },
    })
    expect(seen).toEqual([1, 2])
    expect(streamed.reachedEof).toBe(true)
    expect(streamed.lastProcessedRow).toBe(2)
    expect(streamed.skipped).toBe(0)
  })

  it('tallies skipped so three-count can include hash replay', async () => {
    const streamed = await streamFeedDataRows({
      body: csv(['practice_id,patient_id', '1663,1', '1663,2']),
      kind: 'patient',
      resumeAfterRow: null,
      shouldStop: () => false,
      onRow: async ({ dataRowIndex }) => (dataRowIndex === 0 ? 'applied' : 'skipped'),
    })
    expect(streamed.applied).toBe(1)
    expect(streamed.skipped).toBe(1)
    expect(
      feedThreeCountOk({
        rowCount: 2,
        applied: streamed.applied,
        deferred: streamed.deferred,
        rowErrors: streamed.rowErrors,
        unattached: streamed.unattached,
        skipped: streamed.skipped,
      }),
    ).toBe(true)
  })

  it('fails the file header when required columns are missing', async () => {
    const streamed = await streamFeedDataRows({
      body: csv(['foo,bar', '1,2']),
      kind: 'patient',
      resumeAfterRow: null,
      shouldStop: () => false,
      onRow: async () => 'applied',
    })
    expect(streamed.headerError).toContain('patient_id')
    expect(streamed.reachedEof).toBe(false)
  })
})

describe('gate, parent wait, three-count, dispatch', () => {
  it('header-only / 0 applied does not open the gate', () => {
    expect(patientCsvGateShouldOpen(0)).toBe(false)
    expect(patientCsvGateShouldOpen(1)).toBe(true)
  })

  it('feedRowPracticeIdEquals is fail-closed on empty or foreign cells', () => {
    const index = headerIndex(['practice_id', 'patient_id'])
    expect(feedRowPracticeIdEquals(['1663', '1'], index, '1663')).toBe(true)
    expect(feedRowPracticeIdEquals(['4204', '1'], index, '1663')).toBe(false)
    expect(feedRowPracticeIdEquals(['', '1'], index, '1663')).toBe(false)
    expect(feedRowPracticeIdEquals(['1663', '1'], index, '')).toBe(false)
  })

  it('same-night parent wait; missing patient slice proceeds', () => {
    expect(parentFileWait('pending')).toBe('wait')
    expect(parentFileWait('consumed')).toBe('proceed')
    expect(parentFileWait(null)).toBe('proceed')
  })

  it('three-count is rowCount === applied + deferred + row_error + unattached + skipped', () => {
    const o = fileApplyOutcome({ rowCount: 10, hardEdgeMisses: 2, rowErrors: 1 })
    expect(o.applied + 2 + 1).toBe(10)
    expect(o.windowConsumed).toBe(false)
    expect(
      feedThreeCountOk({
        rowCount: 10,
        applied: 5,
        deferred: 2,
        rowErrors: 1,
        unattached: 1,
        skipped: 1,
      }),
    ).toBe(true)
  })

  it('resume seeds cumulative counters including prefix skipped', () => {
    const seeded = seedFeedPassCounters({
      importCursorRow: 499,
      appliedRowCount: 400,
      deferredRowCount: 3,
      rowErrorCount: 0,
    })
    expect(seeded.deferred).toBe(3)
    expect(seeded.applied).toBe(400)
    expect(seeded.skipped).toBe(97)
    expect(
      feedThreeCountOk({
        rowCount: 600,
        applied: seeded.applied + 100,
        deferred: seeded.deferred,
        rowErrors: seeded.rowErrors,
        unattached: seeded.unattached,
        skipped: seeded.skipped,
      }),
    ).toBe(true)
  })

  it('EOF with deferred rows nulls the cursor so the next tick re-walks', () => {
    expect(
      eofImportPersist({
        headerError: false,
        agedGap: false,
        deferred: 1,
        windowConsumed: false,
        canConsume: true,
      }),
    ).toEqual({ importStatus: 'importing', resetCursor: true })
    expect(
      eofImportPersist({
        headerError: false,
        agedGap: false,
        deferred: 0,
        windowConsumed: true,
        canConsume: true,
      }),
    ).toEqual({ importStatus: 'consumed', resetCursor: false })
    expect(fileApplyOutcome({ rowCount: 17, hardEdgeMisses: 0, rowErrors: 0 }).windowConsumed).toBe(
      true,
    )
    expect(
      eofImportPersist({
        headerError: true,
        agedGap: false,
        deferred: 0,
        windowConsumed: false,
        canConsume: true,
      }),
    ).toEqual({ importStatus: 'gap', resetCursor: true })
  })

  it('hearing_aid and the seven bulk kinds are dispatch kinds', () => {
    expect(isDispatchKind('hearing_aid')).toBe(true)
    expect(isDispatchKind('patient')).toBe(true)
    expect(isDispatchKind('appointment')).toBe(true)
    expect(isDispatchKind('sale')).toBe(true)
    expect(isDispatchKind('line_item')).toBe(true)
    expect(isDispatchKind('payment')).toBe(true)
    expect(isDispatchKind('refund')).toBe(true)
    expect(isDispatchKind('adjustment')).toBe(true)
  })

  it('failed drop ok children are not candidates; hearing_aid ok+ok is', () => {
    expect(
      isFeedImportCandidateRow({
        kind: 'patient',
        fileStatus: 'ok',
        dropStatus: 'failed',
        importStatus: null,
      }),
    ).toBe(false)
    expect(
      isFeedImportCandidateRow({
        kind: 'hearing_aid',
        fileStatus: 'ok',
        dropStatus: 'ok',
        importStatus: null,
      }),
    ).toBe(true)
    expect(
      isFeedImportCandidateRow({
        kind: 'patient',
        fileStatus: 'ok',
        dropStatus: 'ok',
        importStatus: 'consumed',
      }),
    ).toBe(false)
    expect(
      isFeedImportCandidateRow({
        kind: 'appointment',
        fileStatus: 'ok',
        dropStatus: 'ok',
        importStatus: null,
      }),
    ).toBe(true)
  })

  it('held leftovers are not drain remaining and do not take the full lease', () => {
    expect(
      drainFeedImportCandidates([{ file: { importStatus: 'importing', importCursorRow: null } }]),
    ).toHaveLength(0)
    expect(
      drainFeedImportCandidates([{ file: { importStatus: null, importCursorRow: null } }]),
    ).toHaveLength(1)
    expect(
      drainFeedImportCandidates([{ file: { importStatus: 'importing', importCursorRow: 10 } }]),
    ).toHaveLength(1)
    expect(countsTowardInProgressFeedLease({ importStatus: 'importing', importCursorRow: null })).toBe(
      false,
    )
    expect(countsTowardInProgressFeedLease({ importStatus: 'importing', importCursorRow: 10 })).toBe(
      true,
    )
    expect(countsTowardInProgressFeedLease({ importStatus: null, importCursorRow: null })).toBe(true)
  })

  it('lease SQL keeps not-started files and drops held leftovers (MySQL 3VL)', () => {
    function mysqlOr(parts: Array<boolean | null>): boolean | null {
      if (parts.some((p) => p === true)) return true
      if (parts.every((p) => p === false)) return false
      return null
    }
    function whereKeeps(value: boolean | null): boolean {
      return value === true
    }
    function evalNotHeld(status: string | null, cursor: number | null): boolean | null {
      const isNull = status == null
      const neq = status == null ? null : status !== 'importing'
      const cursorSet = cursor != null
      return mysqlOr([isNull, neq, cursorSet])
    }
    function evalBuggyNotAnd(status: string | null, cursor: number | null): boolean | null {
      const eq = status == null ? null : status === 'importing'
      const cursorNull = cursor == null
      const and: boolean | null =
        eq === null ? (cursorNull ? null : false) : eq && cursorNull
      if (and === null) return null
      return !and
    }
    expect(IN_PROGRESS_FEED_NOT_HELD_SQL).toContain('f.import_status IS NULL')
    expect(IN_PROGRESS_FEED_NOT_HELD_SQL).toContain('f.import_status <> :importing')
    expect(IN_PROGRESS_FEED_NOT_HELD_SQL).toContain('f.import_cursor_row IS NOT NULL')
    expect(IN_PROGRESS_FEED_NOT_HELD_SQL).not.toContain('NOT (f.import_status = :importing')
    expect(whereKeeps(evalNotHeld(null, null))).toBe(true)
    expect(whereKeeps(evalBuggyNotAnd(null, null))).toBe(false)
    expect(whereKeeps(evalNotHeld('importing', null))).toBe(false)
    expect(whereKeeps(evalNotHeld('importing', 10))).toBe(true)
    expect(whereKeeps(evalNotHeld(null, null))).toBe(
      countsTowardInProgressFeedLease({ importStatus: null, importCursorRow: null }),
    )
    expect(whereKeeps(evalNotHeld('importing', null))).toBe(
      countsTowardInProgressFeedLease({ importStatus: 'importing', importCursorRow: null }),
    )
    expect(whereKeeps(evalNotHeld('importing', 10))).toBe(
      countsTowardInProgressFeedLease({ importStatus: 'importing', importCursorRow: 10 }),
    )
  })

  it('unclaimed practice id is not this org’s claim', () => {
    const suno = EHR_SYSTEM_BY_KEY.get('suno')!.code
    expect(
      orgClaimsSunoPractice({ ehrSystem: suno, ehrPracticeId: '1663' }, '4204', suno),
    ).toBe(false)
    expect(
      orgClaimsSunoPractice({ ehrSystem: suno, ehrPracticeId: '1663' }, '1663', suno),
    ).toBe(true)
    expect(orgClaimsSunoPractice({ ehrSystem: suno, ehrPracticeId: null }, '1663', suno)).toBe(
      false,
    )
  })

  it('import-status map plus age-to-gap / consume predicates', () => {
    expect(importStatusToSynthetic(null)).toBe('pending')
    expect(importStatusToSynthetic('importing')).toBe('pending')
    expect(importStatusToSynthetic('consumed')).toBe('consumed')
    expect(importStatusToSynthetic('gap')).toBe('gap')
    const older = new Date('2026-09-04T00:00:00.000Z')
    const newer = new Date('2026-09-07T00:00:00.000Z')
    expect(
      canConsumeWindow(
        [{ kind: 'patient', windowFrom: older, status: 'pending' }],
        { kind: 'patient', windowFrom: newer },
      ),
    ).toBe(false)
    expect(
      canConsumeWindow([{ kind: 'patient', windowFrom: older, status: 'gap' }], {
        kind: 'patient',
        windowFrom: newer,
      }),
    ).toBe(true)
  })
})

describe('one-time suno deactivatedAt clear', () => {
  it('clears suno API stamps and leaves feed tombstones and non-suno alone', () => {
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: SUNO_EHR_SYSTEM_CODE,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: null,
      }),
    ).toBe(true)
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: SUNO_EHR_SYSTEM_CODE,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: new Date('2026-09-07T00:00:00.000Z'),
      }),
    ).toBe(false)
    expect(
      shouldClearSunoApiDeactivatedAt({
        ehrSystem: 99,
        deactivatedAt: new Date('2026-01-01T00:00:00.000Z'),
        csvSourceUpdatedAt: null,
      }),
    ).toBe(false)
  })
})

describe('importPendingFeedFiles tenancy', () => {
  it('unclaimed org reads no split object', async () => {
    const splitGet: SunoSplitGetStore = {
      getObjectStreamByKey: async () => {
        throw new Error('must not Get')
      },
    }
    await importPendingFeedFiles({
      dataSource: {
        getRepository: () => {
          throw new Error('must not query inbound files')
        },
      } as never,
      org: { id: 1, ehrPracticeId: null, ehrSystem: 1 } as Org,
      connection: { id: 1, patientCsvImportedAt: null } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet,
      onHeartbeat: async () => {},
    })
  })

  it('skips a candidate whose file practice id is not the org claim and never Gets', async () => {
    const getObjectStreamByKey = vi.fn(async () => {
      throw new Error('must not Get')
    })
    listCandidates.mockResolvedValue([
      {
        kind: 'appointment',
        nightKey: '2026-09-08',
        windowFrom: new Date('2026-09-08T00:00:00.000Z'),
        drop: { deliveryId: '2026_09_08_04_01_56' },
        file: {
          id: 7,
          slug: 'fileslug12345678901234567',
          sunoPracticeId: '4204',
          rowCount: 1,
          importCursorRow: 0,
          importedAt: null,
        } as CdrInboundFile,
      } as FeedCandidate,
    ])
    await importPendingFeedFiles({
      dataSource: {
        getRepository: () => ({
          count: async () => 0,
          update: async () => ({}),
        }),
      } as never,
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: null,
        billingIdsRemappedAt: new Date('2026-09-01T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: { getObjectStreamByKey },
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-08T12:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(getObjectStreamByKey).not.toHaveBeenCalled()
  })
})

describe('SunoSplitGetStore', () => {
  it('walker port is Get-only — a mock with only getObjectStreamByKey type-checks', async () => {
    const splitGet: SunoSplitGetStore = {
      getObjectStreamByKey: async (key, claimedPracticeId) => {
        expect(key.startsWith(SUNO_SPLIT_PREFIX)).toBe(true)
        expect(key.startsWith(SUNO_ARCHIVE_PREFIX)).toBe(false)
        expect(claimedPracticeId).toBe('1663')
        return { body: csv(['practice_id,patient_id']), contentLength: 0 }
      },
    }
    await splitGet.getObjectStreamByKey(`${SUNO_SPLIT_PREFIX}1663/patient/2026_09_04_v1.csv`, '1663')
    expect('putObject' in splitGet).toBe(false)
    expect('archiveInboundObject' in splitGet).toBe(false)
    expect('listInboundInbox' in splitGet).toBe(false)
  })
})
