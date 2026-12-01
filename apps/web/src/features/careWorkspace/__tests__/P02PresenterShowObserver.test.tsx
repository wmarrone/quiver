import type { ApiClient } from '@quiver/api-client'
import { P02_UNAIDED_RESULTS_SCREEN_ID } from '@quiver/care-presenter'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { P02PresenterShowObserver } from '../P02PresenterShowObserver'
import type { UnaidedResultsStore } from '../unaidedResultsStore'

const mockClient = {} as ApiClient

let presenterSnapshot: {
  session: {
    nonce: string
    patientSlug: string
    visitSlug: string
    xOrgContext: string | undefined
  } | null
  state: { liveScreenKey: string | null }
} = {
  session: null,
  state: { liveScreenKey: null },
}

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => mockClient,
}))

vi.mock('@/features/presenter', () => ({
  usePresenter: () => presenterSnapshot,
}))

describe('P02PresenterShowObserver (QVR-224 / FLO224-5)', () => {
  beforeEach(() => {
    presenterSnapshot = { session: null, state: { liveScreenKey: null } }
  })

  it('refreshes unaidedResultsStore once per P02 show transition and re-triggers after leaving P02', () => {
    const refreshForSession = vi.fn().mockResolvedValue(undefined)
    const store = { refreshForSession } as unknown as UnaidedResultsStore

    // No open session -> no refresh.
    const { rerender } = render(<P02PresenterShowObserver store={store} />)
    expect(refreshForSession).not.toHaveBeenCalled()

    // Non-P02 screen live -> no refresh.
    presenterSnapshot = {
      session: {
        nonce: 'n-1',
        patientSlug: 'pat-1',
        visitSlug: 'vis-1',
        xOrgContext: 'org-1',
      },
      state: { liveScreenKey: 'p01-before-testing' },
    }
    rerender(<P02PresenterShowObserver store={store} />)
    expect(refreshForSession).not.toHaveBeenCalled()

    // Transition to P02 -> refreshes once with session coordinates.
    presenterSnapshot = {
      ...presenterSnapshot,
      state: { liveScreenKey: P02_UNAIDED_RESULTS_SCREEN_ID },
    }
    rerender(<P02PresenterShowObserver store={store} />)
    expect(refreshForSession).toHaveBeenCalledTimes(1)
    expect(refreshForSession).toHaveBeenLastCalledWith({
      patientSlug: 'pat-1',
      visitSlug: 'vis-1',
      xOrgContext: 'org-1',
      client: mockClient,
    })

    // Re-render while still on same P02 screen -> deduplicated.
    rerender(<P02PresenterShowObserver store={store} />)
    expect(refreshForSession).toHaveBeenCalledTimes(1)

    // Leave P02 and return -> triggers a fresh fetch.
    presenterSnapshot = { ...presenterSnapshot, state: { liveScreenKey: null } }
    rerender(<P02PresenterShowObserver store={store} />)
    presenterSnapshot = {
      ...presenterSnapshot,
      state: { liveScreenKey: P02_UNAIDED_RESULTS_SCREEN_ID },
    }
    rerender(<P02PresenterShowObserver store={store} />)
    expect(refreshForSession).toHaveBeenCalledTimes(2)
  })
})
