import { Readable } from 'node:stream'
import { describe, expect, it, vi } from 'vitest'
import type { CdrInboundFile } from '../../../../entities/CdrInboundFile'
import type { CdrIngestionRun } from '../../../../entities/CdrIngestionRun'
import type { Org } from '../../../../entities/Org'
import type { OrgEhrConnection } from '../../../../entities/OrgEhrConnection'
import type { SunoSplitGetStore } from '../../sunoSplit/sunoSplitPorts'
import type { FeedCandidate } from '../feedCandidates'
import * as FeedCandidatesModule from '../feedCandidates'
import { importBillingFeedFile } from '../importBillingFeedFile'
import { importHearingAidFeedFile } from '../importHearingAidFile'
import { importPendingFeedFiles } from '../importPendingFeedFiles'
import { remapBillingIdsForOrg } from '../remapBillingIds'

vi.mock('../feedCandidates', async (importOriginal) => {
  const actual = await importOriginal<typeof FeedCandidatesModule>()
  return {
    ...actual,
    listFeedImportCandidates: vi.fn(),
  }
})

vi.mock('../importBillingFeedFile', () => ({
  importBillingFeedFile: vi.fn(async () => {
    throw new Error('hearing_aid must not enter importBillingFeedFile')
  }),
}))

vi.mock('../importHearingAidFile', () => ({
  importHearingAidFeedFile: vi.fn(async () => ({
    reachedEof: false,
    applied: 0,
    deferred: 0,
    rowErrors: 0,
    unattached: 0,
    skipped: 0,
    lastProcessedRow: null,
    headerError: null,
  })),
}))

vi.mock('../remapBillingIds', () => ({
  remapBillingIdsForOrg: vi.fn(async () => ({ status: 'budget-stop' })),
}))

const listCandidates = vi.mocked(FeedCandidatesModule.listFeedImportCandidates)
const billingWriter = vi.mocked(importBillingFeedFile)
const haWriter = vi.mocked(importHearingAidFeedFile)
const remapMock = vi.mocked(remapBillingIdsForOrg)

const unusedSplitGet: SunoSplitGetStore = {
  getObjectStreamByKey: async () => ({ body: Readable.from([]), contentLength: 0 }),
}

function haCandidate(importStatus: string | null = null): FeedCandidate {
  return {
    kind: 'hearing_aid',
    nightKey: '2026-09-04',
    windowFrom: new Date('2026-09-04T00:00:00.000Z'),
    drop: { deliveryId: '2026_09_04_04_02_40' },
    file: {
      id: 11,
      slug: 'fileha0012345678901234',
      sunoPracticeId: '1663',
      rowCount: 2,
      importCursorRow: null,
      importStatus,
      importedAt: null,
    } as CdrInboundFile,
  } as FeedCandidate
}

function ds(count = 0) {
  return {
    getRepository: () => ({
      count: async () => count,
      createQueryBuilder: () => ({
        innerJoinAndSelect: function inner() {
          return this
        },
        where: function where() {
          return this
        },
        andWhere: function andWhere() {
          return this
        },
        getMany: async () => [],
      }),
    }),
  } as never
}

describe('hearing_aid walker branch', () => {
  it('never enters the billing writer', async () => {
    listCandidates.mockResolvedValue([haCandidate()])
    haWriter.mockClear()
    billingWriter.mockClear()
    await importPendingFeedFiles({
      dataSource: ds(0),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-12T18:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(haWriter).toHaveBeenCalledTimes(1)
    expect(billingWriter).not.toHaveBeenCalled()
  })

  it('does not start HA when the patient CSV gate is closed', async () => {
    listCandidates.mockResolvedValue([haCandidate()])
    haWriter.mockClear()
    await importPendingFeedFiles({
      dataSource: ds(0),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: null,
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-12T18:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(haWriter).not.toHaveBeenCalled()
    expect(billingWriter).not.toHaveBeenCalled()
  })

  it('does not start HA while remap is in flight and billing facts exist', async () => {
    listCandidates.mockResolvedValue([haCandidate()])
    haWriter.mockClear()
    remapMock.mockResolvedValue({ status: 'budget-stop' })
    const pass = await importPendingFeedFiles({
      dataSource: ds(3),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: null,
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-12T18:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(haWriter).not.toHaveBeenCalled()
    expect(billingWriter).not.toHaveBeenCalled()
    expect(pass.budgetStopped).toBe(true)
  })

  it('skips starting HA during Chicago VCP hour only when importStatus is null', async () => {
    const vcpNow = new Date('2026-09-12T07:00:00.000Z')
    listCandidates.mockResolvedValue([haCandidate(null)])
    haWriter.mockClear()
    await importPendingFeedFiles({
      dataSource: ds(0),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => vcpNow,
      budgetMs: 60_000,
    })
    expect(haWriter).not.toHaveBeenCalled()

    listCandidates.mockResolvedValue([haCandidate('importing')])
    haWriter.mockClear()
    await importPendingFeedFiles({
      dataSource: ds(0),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => vcpNow,
      budgetMs: 60_000,
    })
    expect(haWriter).toHaveBeenCalledTimes(1)
  })

  it('does not gap a resumed Sep 4 HA file 14 days after the night key', async () => {
    const persisted: Array<{ importStatus?: string }> = []
    listCandidates.mockResolvedValue([haCandidate('importing')])
    haWriter.mockResolvedValue({
      reachedEof: true,
      applied: 2,
      deferred: 0,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: 1,
      headerError: null,
    })
    const dataSource = {
      getRepository: () => ({
        count: async () => 0,
        createQueryBuilder: () => ({
          innerJoinAndSelect: function inner() {
            return this
          },
          where: function where() {
            return this
          },
          andWhere: function andWhere() {
            return this
          },
          getMany: async () => [
            {
              kind: 'hearing_aid',
              importStatus: 'importing',
              drop: { deliveryId: '2026_09_04_04_02_40' },
            },
          ],
        }),
        update: async (_id: number, patch: { importStatus?: string }) => {
          persisted.push(patch)
        },
      }),
      transaction: async (fn: (manager: unknown) => Promise<void>) => {
        await fn({
          getRepository: () => ({
            update: async (_id: number, patch: { importStatus?: string }) => {
              persisted.push(patch)
            },
          }),
        })
      },
    } as never
    await importPendingFeedFiles({
      dataSource,
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: new Date('2026-09-11T00:00:00.000Z'),
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-18T00:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(persisted.some((p) => p.importStatus === 'gap')).toBe(false)
    expect(persisted.some((p) => p.importStatus === 'consumed')).toBe(true)
    haWriter.mockResolvedValue({
      reachedEof: false,
      applied: 0,
      deferred: 0,
      rowErrors: 0,
      unattached: 0,
      skipped: 0,
      lastProcessedRow: null,
      headerError: null,
    })
  })

  it('starts HA for a new org with no billing facts while the remap stamp is still null', async () => {
    listCandidates.mockResolvedValue([haCandidate()])
    haWriter.mockClear()
    remapMock.mockResolvedValue({ status: 'waiting-catalog' })
    await importPendingFeedFiles({
      dataSource: ds(0),
      org: { id: 1, ehrPracticeId: '1663', ehrSystem: 1 } as Org,
      connection: {
        id: 1,
        patientCsvImportedAt: new Date('2026-09-08T00:00:00.000Z'),
        billingIdsRemappedAt: null,
      } as OrgEhrConnection,
      run: { id: '1' } as CdrIngestionRun,
      splitGet: unusedSplitGet,
      onHeartbeat: async () => {},
      now: () => new Date('2026-09-12T18:00:00.000Z'),
      budgetMs: 60_000,
    })
    expect(haWriter).toHaveBeenCalledTimes(1)
  })
})
