import { ApiError, type ApiClient } from '@quiver/api-client'
import type { P02ScreenData, UnaidedResultsCounselingDto } from '@quiver/types'

export const DEFAULT_UNAIDED_RESULTS_POLL_INTERVAL_MS = 15_000
export const DEFAULT_UNAIDED_RESULTS_MAX_POLLS = 20

export interface UnaidedResultsKeyParams {
  patientSlug: string
  visitSlug: string
  xOrgContext: string | undefined
}

export interface UnaidedResultsFetchParams extends UnaidedResultsKeyParams {
  client: ApiClient
}

export interface UnaidedResultsSnapshot {
  readonly status: 'idle' | 'loading' | 'ready' | 'error'
  readonly dto: UnaidedResultsCounselingDto | null
  readonly error: Error | null
  readonly presentEarlierAudiogram: boolean
  readonly isRefreshing: boolean
}

export interface UnaidedResultsStoreOptions {
  pollIntervalMs?: number
  maxPolls?: number
}

export type UnaidedResultsPanelListener = () => void
export type UnaidedResultsPresenterListener = (data: P02ScreenData | null) => void

export interface UnaidedResultsStore {
  getSnapshot(params: UnaidedResultsKeyParams): UnaidedResultsSnapshot
  subscribePanel(
    params: UnaidedResultsFetchParams,
    listener: UnaidedResultsPanelListener,
  ): () => void
  subscribePresenter(
    params: UnaidedResultsFetchParams,
    onData: UnaidedResultsPresenterListener,
  ): () => void
  refresh(params: UnaidedResultsFetchParams): Promise<void>
  refreshForSession(params: UnaidedResultsFetchParams): Promise<void>
  setPresentEarlierAudiogram(params: UnaidedResultsKeyParams, next: boolean): void
  clearAll(): void
}

interface StoreEntry {
  key: string
  params: UnaidedResultsKeyParams
  client: ApiClient | null
  snapshot: UnaidedResultsSnapshot
  controller: AbortController | null
  requestSeq: number
  pollTimer: ReturnType<typeof setTimeout> | null
  pollCount: number
  panelListeners: Set<UnaidedResultsPanelListener>
  presenterListeners: Set<UnaidedResultsPresenterListener>
}

export const EMPTY_UNAIDED_RESULTS_SNAPSHOT: UnaidedResultsSnapshot = Object.freeze({
  status: 'idle',
  dto: null,
  error: null,
  presentEarlierAudiogram: false,
  isRefreshing: false,
})

export function unaidedResultsKey(params: UnaidedResultsKeyParams): string {
  return `${params.xOrgContext ?? ''}::${params.patientSlug}::${params.visitSlug}`
}

function toPresenterPayload(snapshot: UnaidedResultsSnapshot): P02ScreenData | null {
  if (snapshot.dto == null) return null
  return {
    results: snapshot.dto,
    presentEarlierAudiogram: snapshot.presentEarlierAudiogram,
  }
}

function isAbortError(err: unknown): boolean {
  return (
    (err instanceof DOMException && err.name === 'AbortError') ||
    (err instanceof Error && err.name === 'AbortError')
  )
}

function isTerminalHttpStatus(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 403 || err.status === 404)
}

function clearPollTimer(entry: StoreEntry): void {
  if (entry.pollTimer != null) {
    clearTimeout(entry.pollTimer)
    entry.pollTimer = null
  }
}

function abortInFlight(entry: StoreEntry): void {
  if (entry.controller != null) {
    entry.controller.abort()
    entry.controller = null
  }
}

function notifyPanel(entry: StoreEntry): void {
  for (const listener of [...entry.panelListeners]) listener()
}

function notifyPresenter(entry: StoreEntry): void {
  const payload = toPresenterPayload(entry.snapshot)
  for (const listener of [...entry.presenterListeners]) listener(payload)
}

/**
 * Single client-side owner of unaided audiogram counseling results per `(xOrgContext, patientSlug, visitSlug)`
 * (QVR-224: Bob #2, BH224 #5, FLO224-5). Both `ResultsStepPanel` and P02's `ScreenDataSource` subscribe
 * to the same entry; zero parallel React Query cache exists for this endpoint.
 */
export function createUnaidedResultsStore(
  options: UnaidedResultsStoreOptions = {},
): UnaidedResultsStore {
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_UNAIDED_RESULTS_POLL_INTERVAL_MS
  const maxPolls = options.maxPolls ?? DEFAULT_UNAIDED_RESULTS_MAX_POLLS
  const entries = new Map<string, StoreEntry>()

  function getOrCreateEntry(params: UnaidedResultsKeyParams, client?: ApiClient): StoreEntry {
    const key = unaidedResultsKey(params)
    let entry = entries.get(key)
    if (entry == null) {
      entry = {
        key,
        params: {
          patientSlug: params.patientSlug,
          visitSlug: params.visitSlug,
          xOrgContext: params.xOrgContext,
        },
        client: client ?? null,
        snapshot: EMPTY_UNAIDED_RESULTS_SNAPSHOT,
        controller: null,
        requestSeq: 0,
        pollTimer: null,
        pollCount: 0,
        panelListeners: new Set(),
        presenterListeners: new Set(),
      }
      entries.set(key, entry)
    } else if (client != null) {
      entry.client = client
    }
    return entry
  }

  function cleanupIfUnused(entry: StoreEntry): void {
    if (entry.panelListeners.size === 0 && entry.presenterListeners.size === 0) {
      abortInFlight(entry)
      clearPollTimer(entry)
      entries.delete(entry.key)
    }
  }

  function scheduleNextPoll(entry: StoreEntry): void {
    clearPollTimer(entry)
    if (entries.get(entry.key) !== entry) return
    if (entry.presenterListeners.size === 0) return
    if (entry.snapshot.dto?.measuredOnVisitDate === true) return
    if (entry.pollCount >= maxPolls) return
    if (entry.client == null) return

    entry.pollTimer = setTimeout(() => {
      entry.pollTimer = null
      if (entries.get(entry.key) !== entry || entry.presenterListeners.size === 0) return
      if (entry.pollCount >= maxPolls || entry.client == null) return
      entry.pollCount += 1
      void executeFetch(entry, entry.client)
    }, pollIntervalMs)
  }

  function handleFetchError(entry: StoreEntry, err: unknown): void {
    const normalizedError = err instanceof Error ? err : new Error('Failed to load unaided results')
    if (isTerminalHttpStatus(err)) {
      entry.snapshot = Object.freeze({
        status: 'error',
        dto: null,
        error: normalizedError,
        presentEarlierAudiogram: false,
        isRefreshing: false,
      })
      notifyPanel(entry)
      notifyPresenter(entry)
      return
    }
    entry.snapshot = Object.freeze({
      status: entry.snapshot.dto != null ? 'ready' : 'error',
      dto: entry.snapshot.dto,
      error: normalizedError,
      presentEarlierAudiogram: entry.snapshot.presentEarlierAudiogram,
      isRefreshing: false,
    })
    notifyPanel(entry)
    scheduleNextPoll(entry)
  }

  async function executeFetch(entry: StoreEntry, client: ApiClient): Promise<void> {
    if (entries.get(entry.key) !== entry) return
    entry.client = client
    entry.requestSeq += 1
    const seq = entry.requestSeq

    abortInFlight(entry)
    clearPollTimer(entry)

    const controller = new AbortController()
    entry.controller = controller

    entry.snapshot = Object.freeze({
      ...entry.snapshot,
      status: entry.snapshot.dto == null ? 'loading' : entry.snapshot.status,
      isRefreshing: true,
    })
    notifyPanel(entry)

    try {
      const dto = await client.cdr.getVisitUnaidedResults(
        entry.params.patientSlug,
        entry.params.visitSlug,
        entry.params.xOrgContext,
        { signal: controller.signal },
      )
      if (
        entries.get(entry.key) !== entry ||
        seq !== entry.requestSeq ||
        controller.signal.aborted
      ) {
        return
      }
      entry.controller = null
      const nextOptIn = dto.measuredOnVisitDate ? false : entry.snapshot.presentEarlierAudiogram
      entry.snapshot = Object.freeze({
        status: 'ready',
        dto,
        error: null,
        presentEarlierAudiogram: nextOptIn,
        isRefreshing: false,
      })
      notifyPanel(entry)
      notifyPresenter(entry)
      if (!dto.measuredOnVisitDate) scheduleNextPoll(entry)
    } catch (err) {
      if (
        entries.get(entry.key) !== entry ||
        seq !== entry.requestSeq ||
        controller.signal.aborted
      ) {
        return
      }
      if (isAbortError(err)) return
      entry.controller = null
      handleFetchError(entry, err)
    }
  }

  return {
    getSnapshot(params) {
      return entries.get(unaidedResultsKey(params))?.snapshot ?? EMPTY_UNAIDED_RESULTS_SNAPSHOT
    },

    subscribePanel(params, listener) {
      const entry = getOrCreateEntry(params, params.client)
      entry.panelListeners.add(listener)
      if (entry.snapshot.status === 'idle' && !entry.snapshot.isRefreshing) {
        void executeFetch(entry, params.client)
      }
      return () => {
        entry.panelListeners.delete(listener)
        cleanupIfUnused(entry)
      }
    },

    subscribePresenter(params, onData) {
      const entry = getOrCreateEntry(params, params.client)
      entry.presenterListeners.add(onData)
      entry.pollCount = 0
      // Ephemeral earlier-audiogram opt-in resets on every presenter open or visit switch (Flo Q7).
      if (entry.snapshot.presentEarlierAudiogram) {
        entry.snapshot = Object.freeze({ ...entry.snapshot, presentEarlierAudiogram: false })
        notifyPanel(entry)
      }
      onData(toPresenterPayload(entry.snapshot))
      if (
        !entry.snapshot.isRefreshing &&
        (entry.snapshot.status === 'idle' || entry.snapshot.dto?.measuredOnVisitDate !== true)
      ) {
        void executeFetch(entry, params.client)
      }
      return () => {
        entry.presenterListeners.delete(onData)
        if (entry.presenterListeners.size === 0) {
          clearPollTimer(entry)
          if (entry.snapshot.presentEarlierAudiogram) {
            entry.snapshot = Object.freeze({ ...entry.snapshot, presentEarlierAudiogram: false })
            notifyPanel(entry)
          }
        }
        cleanupIfUnused(entry)
      }
    },

    async refresh(params) {
      const entry = getOrCreateEntry(params, params.client)
      entry.pollCount = 0
      await executeFetch(entry, params.client)
    },

    async refreshForSession(params) {
      const key = unaidedResultsKey(params)
      const entry = entries.get(key)
      if (entry == null) return
      entry.pollCount = 0
      await executeFetch(entry, params.client)
    },

    setPresentEarlierAudiogram(params, next) {
      const entry = entries.get(unaidedResultsKey(params))
      if (entry == null || entry.snapshot.presentEarlierAudiogram === next) return
      entry.snapshot = Object.freeze({ ...entry.snapshot, presentEarlierAudiogram: next })
      notifyPanel(entry)
      notifyPresenter(entry)
    },

    clearAll() {
      const existing = [...entries.values()]
      entries.clear()
      for (const entry of existing) {
        entry.requestSeq += 1
        abortInFlight(entry)
        clearPollTimer(entry)
        entry.snapshot = EMPTY_UNAIDED_RESULTS_SNAPSHOT
        notifyPanel(entry)
        for (const listener of [...entry.presenterListeners]) listener(null)
      }
    },
  }
}

export const unaidedResultsStore: UnaidedResultsStore = createUnaidedResultsStore()
