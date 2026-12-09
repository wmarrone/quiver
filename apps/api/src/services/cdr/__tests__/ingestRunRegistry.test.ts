import { afterEach, describe, expect, it, vi } from 'vitest'
import { type DataSource, Not } from 'typeorm'
import { CdrIngestionRun } from '../../../entities/CdrIngestionRun'
import {
  assertAcceptingNewIngest,
  assertNoRunningIngestForOrg,
  IngestAcceptingClosedError,
  interruptInFlightIngests,
  launchIngestWork,
  listInFlightIngests,
  OrgIngestBusyError,
  registerInFlightIngest,
  resetIngestRunRegistryForTests,
  stopAcceptingNewIngest,
  VISIT_DAY_INTAKE_SOURCE_REF,
} from '../ingestRunRegistry'

afterEach(() => {
  resetIngestRunRegistryForTests()
})

describe('ingestRunRegistry', () => {
  it('refuses new ingest after stopAcceptingNewIngest', () => {
    stopAcceptingNewIngest()
    expect(() => assertAcceptingNewIngest()).toThrow(IngestAcceptingClosedError)
  })

  it('throws OrgIngestBusyError when a running row exists for the org', async () => {
    const findOne = vi.fn().mockResolvedValue({ id: '99' })
    const ds = {
      getRepository: (entity: unknown) => {
        expect(entity).toBe(CdrIngestionRun)
        return { findOne }
      },
    } as unknown as DataSource

    await expect(assertNoRunningIngestForOrg(ds, 7)).rejects.toBeInstanceOf(OrgIngestBusyError)
    expect(findOne).toHaveBeenCalledWith({
      where: { orgId: 7, status: 'running', sourceRef: Not(VISIT_DAY_INTAKE_SOURCE_REF) },
      select: { id: true },
    })
  })

  it('awaitCompletion false returns before work finishes; true waits for terminal work', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    let finished = false

    const fireAndForget = launchIngestWork({
      run: { id: '1', orgId: 1, sourceRef: 'suno-incremental-sync' },
      awaitCompletion: false,
      work: async () => {
        await gate
        finished = true
      },
      onUnhandledError: () => {},
    })
    await fireAndForget
    expect(finished).toBe(false)
    expect(listInFlightIngests()).toHaveLength(1)

    const awaited = launchIngestWork({
      run: { id: '2', orgId: 2, sourceRef: 'suno-scheduled-incremental' },
      awaitCompletion: true,
      work: async () => {
        await gate
        finished = true
      },
      onUnhandledError: () => {},
    })
    expect(listInFlightIngests()).toHaveLength(2)
    release()
    await awaited
    expect(finished).toBe(true)
    // fire-and-forget finally also settles
    await Promise.resolve()
    expect(listInFlightIngests()).toHaveLength(0)
  })

  it('interruptInFlightIngests marks registered running rows interrupted', async () => {
    registerInFlightIngest({
      runId: 'run-a',
      orgId: 3,
      sourceRef: 'suno-incremental-sync',
    })
    const update = vi.fn().mockResolvedValue({ affected: 1 })
    const ds = {
      isInitialized: true,
      getRepository: () => ({ update }),
    } as unknown as DataSource

    const marked = await interruptInFlightIngests(ds)
    expect(marked).toBe(1)
    expect(update).toHaveBeenCalledWith(
      { id: 'run-a', status: 'running' },
      expect.objectContaining({ status: 'interrupted' }),
    )
    expect(listInFlightIngests()).toHaveLength(0)
  })
})
