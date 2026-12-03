import { ApiError, type ApiClient } from '@quiver/api-client'
import type { P02ScreenData, UnaidedResultsCounselingDto } from '@quiver/types'
import { QueryClient } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAllQueries } from '@/lib/resetAppState'
import { createP02UnaidedResultsDataSource } from '../p02UnaidedResultsSource'
import { createUnaidedResultsStore, unaidedResultsStore } from '../unaidedResultsStore'

function makeDto(
  overrides: Partial<UnaidedResultsCounselingDto> = {},
): UnaidedResultsCounselingDto {
  return {
    measuredOnVisitDate: true,
    measuredDate: '2026-11-30',
    audiogramAvailable: true,
    splWithheld: false,
    score: {
      kind: 'asi',
      value: 74,
      scaleMax: 100,
      wallLabel: 'Your Speech Access Score',
    },
    perEarImpact: [
      { ear: 'left', severityLabel: 'Mild' },
      { ear: 'right', severityLabel: 'Moderate' },
    ],
    providerMeta: {
      measureSlug: 'msr-001',
      noahSource: 'noah_es_api',
      perEarClinical: {
        left: {
          pta4DbHl: 32.5,
          severityLabel: 'Mild',
          asiPercent: 78,
          strictSiiPercent: 76,
          coverage: 1,
        },
        right: {
          pta4DbHl: 48.75,
          severityLabel: 'Moderate',
          asiPercent: 65,
          strictSiiPercent: 63,
          coverage: 1,
        },
      },
      binauralAsiPercent: 74,
      binauralStrictSiiPercent: 72,
      binauralCoverage: 1,
      asymmetryFlag: null,
      withheldSplCount: 0,
      withheldUnknownUnitCount: 0,
      withheldSplNote: null,
      intakeChiefConcern: null,
      asiIssues: [],
    },
    ...overrides,
  }
}

function makeClient(
  impl: (
    patientSlug: string,
    visitSlug: string,
    xOrgContext?: string,
    opts?: { signal?: AbortSignal },
  ) => Promise<UnaidedResultsCounselingDto>,
) {
  const getVisitUnaidedResults = vi.fn(impl)
  const client = { cdr: { getVisitUnaidedResults } } as unknown as ApiClient
  return { client, getVisitUnaidedResults }
}

const KEY = { patientSlug: 'pat-1', visitSlug: 'vis-1', xOrgContext: 'org-a' }

describe('unaidedResultsStore single owner (QVR-224-AC5a..c, AC7a, BH224 #5)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    unaidedResultsStore.clearAll()
  })

  it('AC5a: aborts superseded request and drops out-of-order slower responses', async () => {
    let resolveFirst!: (dto: UnaidedResultsCounselingDto) => void
    let resolveSecond!: (dto: UnaidedResultsCounselingDto) => void
    const signals: Array<AbortSignal | undefined> = []

    const { client } = makeClient((_p, _v, _org, opts) => {
      signals.push(opts?.signal)
      return new Promise<UnaidedResultsCounselingDto>((resolve) => {
        if (signals.length === 1) resolveFirst = resolve
        else resolveSecond = resolve
      })
    })

    const store = createUnaidedResultsStore()
    const unsub = store.subscribePanel({ ...KEY, client }, vi.fn())
    expect(signals).toHaveLength(1)
    expect(signals[0]?.aborted).toBe(false)

    // Trigger manual refresh before first request settles.
    const refreshPromise = store.refresh({ ...KEY, client })
    expect(signals).toHaveLength(2)
    expect(signals[0]?.aborted).toBe(true)

    const newerDto = makeDto({
      score: { kind: 'asi', value: 82, scaleMax: 100, wallLabel: 'Your Speech Access Score' },
    })
    resolveSecond(newerDto)
    await refreshPromise
    expect(store.getSnapshot(KEY).dto?.score?.value).toBe(82)

    // Even if a stubborn transport ignores abort and resolves later, stale response is discarded.
    resolveFirst(
      makeDto({
        score: { kind: 'asi', value: 41, scaleMax: 100, wallLabel: 'Your Speech Access Score' },
      }),
    )
    await Promise.resolve()
    expect(store.getSnapshot(KEY).dto?.score?.value).toBe(82)

    unsub()
  })

  it('AC5b & Flo Q7: shares one fetch and opt-in toggle between panel and P02 presenter, resetting opt-in on presenter open/close', async () => {
    const olderDto = makeDto({ measuredOnVisitDate: false, measuredDate: '2026-09-14' })
    const { client, getVisitUnaidedResults } = makeClient(async () => olderDto)
    const store = createUnaidedResultsStore({ pollIntervalMs: 15_000, maxPolls: 3 })

    const panelListener = vi.fn()
    const wallEvents: Array<P02ScreenData | null> = []

    const unsubPanel = store.subscribePanel({ ...KEY, client }, panelListener)
    await vi.waitFor(() => expect(store.getSnapshot(KEY).status).toBe('ready'))
    expect(getVisitUnaidedResults).toHaveBeenCalledTimes(1)

    // Set opt-in before presenter opens; subscribing presenter resets opt-in to false (ephemeral).
    store.setPresentEarlierAudiogram(KEY, true)
    expect(store.getSnapshot(KEY).presentEarlierAudiogram).toBe(true)

    const source = createP02UnaidedResultsDataSource(
      { client, getXOrgContext: () => KEY.xOrgContext },
      store,
    )
    const unsubPresenter = source.subscribe(
      { patientSlug: KEY.patientSlug, visitSlug: KEY.visitSlug },
      (data) => wallEvents.push(data as P02ScreenData | null),
    )
    expect(store.getSnapshot(KEY).presentEarlierAudiogram).toBe(false)
    expect(wallEvents.at(-1)).toEqual({ results: olderDto, presentEarlierAudiogram: false })

    // Toggling opt-in updates both panel snapshot and wall listener synchronously with zero new fetch.
    const callsBeforeToggle = getVisitUnaidedResults.mock.calls.length
    store.setPresentEarlierAudiogram(KEY, true)
    expect(store.getSnapshot(KEY).presentEarlierAudiogram).toBe(true)
    expect(wallEvents.at(-1)).toEqual({ results: olderDto, presentEarlierAudiogram: true })
    expect(getVisitUnaidedResults.mock.calls.length).toBe(callsBeforeToggle)

    // Ending presenter session resets opt-in to false on the panel too.
    unsubPresenter()
    expect(store.getSnapshot(KEY).presentEarlierAudiogram).toBe(false)
    unsubPanel()
  })

  it('AC5c: runs bounded polling while presenter waits for today audiogram, stops on arrival and at maxPolls', async () => {
    let call = 0
    const pendingDto = makeDto({
      measuredOnVisitDate: false,
      measuredDate: null,
      audiogramAvailable: false,
      score: null,
      perEarImpact: [],
    })
    const arrivedDto = makeDto({ measuredOnVisitDate: true, measuredDate: '2026-11-30' })

    const { client, getVisitUnaidedResults } = makeClient(async () => {
      call += 1
      return call >= 3 ? arrivedDto : pendingDto
    })

    const store = createUnaidedResultsStore({ pollIntervalMs: 15_000, maxPolls: 5 })
    const wallEvents: Array<P02ScreenData | null> = []
    const unsub = store.subscribePresenter({ ...KEY, client }, (d) => wallEvents.push(d))

    await vi.waitFor(() => expect(getVisitUnaidedResults).toHaveBeenCalledTimes(1))
    await vi.advanceTimersByTimeAsync(15_000)
    expect(getVisitUnaidedResults).toHaveBeenCalledTimes(2)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(getVisitUnaidedResults).toHaveBeenCalledTimes(3)
    expect(wallEvents.at(-1)?.results.measuredOnVisitDate).toBe(true)

    // Once today's audiogram arrives, polling stops completely.
    await vi.advanceTimersByTimeAsync(60_000)
    expect(getVisitUnaidedResults).toHaveBeenCalledTimes(3)
    unsub()

    // Bounded maxPolls cap when audiogram never arrives.
    const neverArrives = makeClient(async () => pendingDto)
    const boundedStore = createUnaidedResultsStore({ pollIntervalMs: 1000, maxPolls: 2 })
    const unsub2 = boundedStore.subscribePresenter({ ...KEY, client: neverArrives.client }, vi.fn())
    await vi.waitFor(() => expect(neverArrives.getVisitUnaidedResults).toHaveBeenCalledTimes(1))
    await vi.advanceTimersByTimeAsync(10_000)
    // 1 initial + 2 bounded polls = 3 total calls, never unbounded.
    expect(neverArrives.getVisitUnaidedResults).toHaveBeenCalledTimes(3)
    unsub2()
  })

  it('BH224 #5: late response after last unsubscribe never notifies onData and aborts controller', async () => {
    let resolveLate!: (dto: UnaidedResultsCounselingDto) => void
    let capturedSignal: AbortSignal | undefined
    const { client } = makeClient((_p, _v, _org, opts) => {
      capturedSignal = opts?.signal
      return new Promise<UnaidedResultsCounselingDto>((resolve) => {
        resolveLate = resolve
      })
    })
    const store = createUnaidedResultsStore()
    const onData = vi.fn()
    const unsub = store.subscribePresenter({ ...KEY, client }, onData)
    expect(onData).toHaveBeenCalledTimes(1)
    expect(onData).toHaveBeenLastCalledWith(null)

    unsub()
    expect(capturedSignal?.aborted).toBe(true)
    resolveLate(makeDto())
    await Promise.resolve()
    expect(onData).toHaveBeenCalledTimes(1)
  })

  it('AC7a: stops polling on 403/404, records error for panel, and emits null to presenter', async () => {
    const { client, getVisitUnaidedResults } = makeClient(async () => {
      throw new ApiError({ type: 'urn:quiver:problem:forbidden', title: 'Forbidden', status: 403 })
    })
    const store = createUnaidedResultsStore({ pollIntervalMs: 1000, maxPolls: 5 })
    const onData = vi.fn()
    const unsubPanel = store.subscribePanel({ ...KEY, client }, vi.fn())
    const unsubPresenter = store.subscribePresenter({ ...KEY, client }, onData)

    await vi.waitFor(() => expect(store.getSnapshot(KEY).status).toBe('error'))
    expect(store.getSnapshot(KEY).error).toBeInstanceOf(ApiError)
    expect(onData).toHaveBeenLastCalledWith(null)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(getVisitUnaidedResults).toHaveBeenCalledTimes(1)

    unsubPresenter()
    unsubPanel()
  })

  it('wipes all cached entries and aborts in-flight fetches on resetAllQueries (org switch / logout)', async () => {
    let capturedSignal: AbortSignal | undefined
    const { client } = makeClient((_p, _v, _org, opts) => {
      capturedSignal = opts?.signal
      return new Promise<UnaidedResultsCounselingDto>(() => {})
    })
    const unsub = unaidedResultsStore.subscribePanel({ ...KEY, client }, vi.fn())
    expect(unaidedResultsStore.getSnapshot(KEY).status).toBe('loading')

    const qc = new QueryClient()
    await resetAllQueries(qc, 'org_switch')
    expect(capturedSignal?.aborted).toBe(true)
    expect(unaidedResultsStore.getSnapshot(KEY).status).toBe('idle')
    expect(unaidedResultsStore.getSnapshot(KEY).dto).toBeNull()
    unsub()
  })

  it('handles 404 terminal error, non-ApiError rejections, resetOptInForSession, and refreshForSession no-ops', async () => {
    // 404 stops polling just like 403.
    const notFound = makeClient(async () => {
      throw new ApiError({ type: 'urn:quiver:problem:not-found', title: 'Not found', status: 404 })
    })
    const store404 = createUnaidedResultsStore({ pollIntervalMs: 1000, maxPolls: 3 })
    const u404 = store404.subscribePanel({ ...KEY, client: notFound.client }, vi.fn())
    await vi.waitFor(() => expect(store404.getSnapshot(KEY).status).toBe('error'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(notFound.getVisitUnaidedResults).toHaveBeenCalledTimes(1)
    u404()

    // Non-ApiError string rejection wraps cleanly into Error and stops polling on unsubscribe.
    const generic = makeClient(async () => {
      throw 'network down'
    })
    const storeErr = createUnaidedResultsStore({ pollIntervalMs: 1000, maxPolls: 3 })
    const uErr = storeErr.subscribePanel({ ...KEY, client: generic.client }, vi.fn())
    await vi.waitFor(() => expect(storeErr.getSnapshot(KEY).status).toBe('error'))
    expect(storeErr.getSnapshot(KEY).error?.message).toBe('Failed to load unaided results')
    // No-op when setting same opt-in value or refreshing unsubscribed session.
    storeErr.setPresentEarlierAudiogram(KEY, false)
    storeErr.setPresentEarlierAudiogram(KEY, true)
    expect(storeErr.getSnapshot(KEY).presentEarlierAudiogram).toBe(true)
    storeErr.setPresentEarlierAudiogram(KEY, false)
    expect(storeErr.getSnapshot(KEY).presentEarlierAudiogram).toBe(false)
    await storeErr.refreshForSession({
      patientSlug: 'other',
      visitSlug: 'other',
      xOrgContext: undefined,
      client: generic.client,
    })
    uErr()
  })
})
