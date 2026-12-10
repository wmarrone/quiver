import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { ApiError } from '@quiver/api-client'
import { PRESENTER_TIMERS, TEST_SCREENS, publishTestLiveData } from '@quiver/care-presenter'
import { CARE_PRESENTER_SESSION_NOT_FOUND } from '@quiver/types'
import { QueryClient } from '@tanstack/react-query'
import { useEffect } from 'react'
import { MemoryRouter, useNavigate } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { resetAllQueries } from '@/lib/resetAppState'
import { endPresenterSessionNow } from '../presenterRuntime'
import { PRESENTER_STORAGE_KEY } from '../presenterSettings'
import {
  PresenterProvider,
  type PresenterContextValue,
  type PresenterProviderProps,
  usePresenter,
} from '../PresenterProvider'
import { StillPresentingBanner } from '../StillPresentingBanner'

const CARE_ORIGIN = 'https://care.example.test'
const SESSION_SLUG = 'a'.repeat(24)
const PATIENT_SLUG = 'b'.repeat(24)
const OTHER_PATIENT_SLUG = 'c'.repeat(24)
const VISIT_SLUG = 'd'.repeat(24)
const LABEL = { givenName: 'Test', familyName: 'Person', dateOfBirth: null }

const carePresenter = {
  start: vi.fn(),
  getActive: vi.fn(),
  resume: vi.fn(),
  heartbeat: vi.fn(),
  recordScreen: vi.fn(),
  recordHidden: vi.fn(),
  changeVisit: vi.fn(),
  suspend: vi.fn(),
  end: vi.fn(),
  listForPatient: vi.fn(),
}

vi.mock('@/providers/ApiClientProvider', () => ({
  useApiClient: () => ({ carePresenter }),
}))

const session = (over: Record<string, unknown> = {}) => ({
  slug: SESSION_SLUG,
  status: 'active' as const,
  patientSlug: PATIENT_SLUG,
  visit: {
    slug: VISIT_SLUG,
    scheduledAt: null,
    calendarDate: null,
    appointmentTypeKey: null,
  },
  presenter: { slug: 'e'.repeat(24), displayName: 'Provider' },
  actingAs: null,
  startedAt: '2026-11-22T12:00:00.000Z',
  endedAt: null,
  endReason: null,
  liveScreenKey: null,
  ...over,
})

interface FakeWall {
  closed: boolean
  postMessage: ReturnType<typeof vi.fn>
  close: ReturnType<typeof vi.fn>
  location: { href: string }
}

function blankWall(): FakeWall {
  const wall: FakeWall = {
    closed: false,
    postMessage: vi.fn(),
    close: vi.fn(() => {
      wall.closed = true
    }),
    location: { href: 'about:blank' },
  }
  return wall
}

/** A wall that is already on another origin: reading its location throws, as in a browser. */
function crossOriginWall(): FakeWall {
  const wall = blankWall()
  Object.defineProperty(wall, 'location', {
    get() {
      throw new DOMException('Blocked a frame from accessing a cross-origin frame.')
    },
  })
  return wall
}

function sent(wall: FakeWall): Array<Record<string, unknown>> {
  return wall.postMessage.mock.calls.map((c) => c[0] as Record<string, unknown>)
}

function sentTypes(wall: FakeWall): string[] {
  return sent(wall).map((m) => String(m['type']))
}

/** jsdom rejects a fake `source`, so it is set on the event after construction. */
function fromWall(wall: FakeWall, data: unknown, origin: string = CARE_ORIGIN): void {
  const ev = new MessageEvent('message', { data, origin })
  Object.defineProperty(ev, 'source', { value: wall })
  window.dispatchEvent(ev)
}

let presenter: PresenterContextValue
let navigateTo: (path: string) => void

function Probe() {
  const p = usePresenter()
  const navigate = useNavigate()
  useEffect(() => {
    navigateTo = (path) => navigate(path)
  }, [navigate])
  presenter = p
  return null
}

function mount(
  openWindow: () => Window | null,
  initialPath = `/clinical-review/${PATIENT_SLUG}`,
  extra: Partial<PresenterProviderProps> = {},
) {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <PresenterProvider
        careOrigin={CARE_ORIGIN}
        registry={TEST_SCREENS}
        includeTestScreens
        openWindow={openWindow}
        tickMs={60_000}
        heartbeatMs={60_000}
        {...extra}
      >
        <Probe />
        <StillPresentingBanner />
      </PresenterProvider>
    </MemoryRouter>,
  )
}

const flush = () =>
  act(async () => {
    await Promise.resolve()
    await Promise.resolve()
  })

async function startAndPair(wall: FakeWall): Promise<string> {
  carePresenter.start.mockResolvedValue({ session: session(), label: LABEL })
  let ok = false
  await act(async () => {
    ok = await presenter.start({
      patientSlug: PATIENT_SLUG,
      visitSlug: VISIT_SLUG,
      xOrgContext: 'practice-slug',
    })
  })
  expect(ok).toBe(true)
  const nonce = presenter.session?.nonce
  if (nonce == null) throw new Error('session not started')
  act(() => fromWall(wall, { v: 1, type: 'hello', nonce: null }))
  act(() => fromWall(wall, { v: 1, type: 'state', nonce, showing: { kind: 'neutral' } }))
  return nonce
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  carePresenter.heartbeat.mockResolvedValue(session())
  carePresenter.recordScreen.mockResolvedValue({})
  carePresenter.recordHidden.mockResolvedValue({ screen: null, deduped: false })
  carePresenter.suspend.mockResolvedValue(session({ status: 'suspended' }))
  carePresenter.end.mockResolvedValue(session({ status: 'ended' }))
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('PresenterProvider', () => {
  it('opens the wall in the click, before the API answers, and points a new window at Care', async () => {
    const wall = blankWall()
    const openWindow = vi.fn(() => wall as unknown as Window)
    let resolveStart: (v: unknown) => void = () => undefined
    carePresenter.start.mockReturnValue(
      new Promise((resolve) => {
        resolveStart = resolve
      }),
    )
    mount(openWindow)

    let pending: Promise<boolean> = Promise.resolve(false)
    act(() => {
      pending = presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: 'practice-slug',
      })
    })
    // The window is open before anything is awaited (popup blockers need this).
    expect(openWindow).toHaveBeenCalledTimes(1)
    await act(async () => {
      await Promise.resolve()
    })
    // The API call is in flight and has not answered.
    expect(presenter.session).toBeNull()
    expect(carePresenter.start).toHaveBeenCalledWith(
      { patientSlug: PATIENT_SLUG, visitSlug: VISIT_SLUG },
      'practice-slug',
    )
    await act(async () => {
      resolveStart({ session: session(), label: LABEL })
      await pending
    })
    expect(wall.location.href).toBe(`${CARE_ORIGIN}/present`)
    expect(presenter.session?.slug).toBe(SESSION_SLUG)
  })

  it('reports a blocked popup and never calls the API', async () => {
    mount(() => null)
    let ok = true
    await act(async () => {
      ok = await presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: undefined,
      })
    })
    expect(ok).toBe(false)
    expect(presenter.startError).toEqual({ kind: 'popup_blocked' })
    expect(carePresenter.start).not.toHaveBeenCalled()
  })

  it('closes the blank window and reports a conflict when the user already has an open session', async () => {
    const wall = blankWall()
    carePresenter.start.mockRejectedValue(
      new ApiError({
        type: 'about:blank',
        status: 409,
        title: 'Conflict',
        detail: 'A display session is already open.',
      }),
    )
    carePresenter.getActive.mockResolvedValue(session())
    mount(() => wall as unknown as Window)
    await act(async () => {
      await presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: undefined,
      })
    })
    expect(wall.close).toHaveBeenCalled()
    expect(presenter.startError).toMatchObject({
      kind: 'conflict',
      existingSessionSlug: SESSION_SLUG,
    })
    expect(presenter.session).toBeNull()
  })

  it('answers the wall only with an exact target origin, never a wildcard', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    expect(wall.postMessage).toHaveBeenCalled()
    for (const call of wall.postMessage.mock.calls) {
      expect(call[1]).toBe(CARE_ORIGIN)
    }
    expect(sentTypes(wall)).toContain('pair')
    expect(presenter.state.phase).toBe('paired')
  })

  it('ignores messages from another origin or another window', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    carePresenter.start.mockResolvedValue({ session: session(), label: LABEL })
    await act(async () => {
      await presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: undefined,
      })
    })
    const nonce = presenter.session!.nonce

    act(() => fromWall(wall, { v: 1, type: 'hello', nonce: null }, 'https://evil.example.test'))
    act(() =>
      fromWall(
        wall,
        { v: 1, type: 'state', nonce, showing: { kind: 'neutral' } },
        'https://evil.example.test',
      ),
    )
    const stranger = blankWall()
    act(() => fromWall(stranger, { v: 1, type: 'hello', nonce: null }))
    act(() => fromWall(wall, { v: 1, type: 'eval', nonce: null }))

    expect(sentTypes(wall)).not.toContain('pair')
    expect(presenter.state.phase).toBe('waiting')
  })

  it('sends a patient-safe render to the wall and never the provider notes', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-a'))
    await flush()
    const render1 = sent(wall).find((m) => m['type'] === 'render')
    expect(render1).toMatchObject({ screenKey: 'test-a', label: LABEL })
    expect(JSON.stringify(render1)).not.toContain('providerNotes')
    // The shown screen is recorded for the session (metadata only).
    expect(carePresenter.recordScreen).toHaveBeenCalledWith(
      SESSION_SLUG,
      expect.objectContaining({ kind: 'shown', screenKey: 'test-a', isTestScreen: true }),
      'practice-slug',
    )
  })

  it('clears the wall when recording a screen or changing the visit returns 404', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    carePresenter.recordScreen.mockRejectedValue(
      new ApiError({ type: 'about:blank', status: 404, title: 'Not found' }),
    )
    act(() => presenter.show('test-a'))
    await flush()
    await flush()
    expect(presenter.session).toBeNull()
    expect(sentTypes(wall)).toContain('end')

    const wall2 = blankWall()
    mount(() => wall2 as unknown as Window)
    await startAndPair(wall2)
    carePresenter.changeVisit.mockRejectedValue(
      new ApiError({
        type: 'about:blank',
        status: 404,
        title: 'Session is gone',
        code: CARE_PRESENTER_SESSION_NOT_FOUND,
      }),
    )
    await act(async () => {
      await presenter.changeVisit(VISIT_SLUG)
    })
    expect(presenter.session).toBeNull()
    expect(sentTypes(wall2)).toContain('end')
  })

  it('keeps the wall when changing to a visit the server cannot find', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    carePresenter.changeVisit.mockRejectedValue(
      new ApiError({ type: 'about:blank', status: 404, title: 'Visit not found' }),
    )
    await expect(act(async () => presenter.changeVisit('missing-visit'))).rejects.toBeInstanceOf(
      ApiError,
    )
    expect(presenter.session).not.toBeNull()
    expect(sentTypes(wall)).not.toContain('end')
  })

  it('re-renders a live screen in place when its data changes, without a new shown row (AC-09)', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-live'))
    await flush()
    const records = carePresenter.recordScreen.mock.calls.length
    const renders = sent(wall).filter((m) => m['type'] === 'render').length
    act(() => publishTestLiveData({ ready: true }))
    await flush()
    expect(carePresenter.recordScreen.mock.calls.length).toBe(records)
    expect(sent(wall).filter((m) => m['type'] === 'render').length).toBe(renders + 1)
  })

  it('the next session does not render the previous patient’s screen data (C14)', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-live'))
    await flush()
    act(() => publishTestLiveData({ ready: true }))
    await flush()
    await act(async () => {
      await presenter.endSession()
    })
    await startAndPair(wall)
    act(() => presenter.show('test-live'))
    await flush()
    const renders = sent(wall).filter((m) => m['type'] === 'render')
    const last = renders.at(-1)
    expect(last?.['viewModel']).toMatchObject({ readiness: 'not_ready' })
  })

  it('the banner ends the session, or ends and closes the display, from another page (AC-41)', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => navigateTo('/'))
    fireEvent.click(screen.getByRole('button', { name: 'End' }))
    await flush()
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'provider_end', 'practice-slug')

    cleanup()
    carePresenter.end.mockClear()
    const wall2 = blankWall()
    mount(() => wall2 as unknown as Window)
    await startAndPair(wall2)
    act(() => navigateTo('/'))
    fireEvent.click(screen.getByRole('button', { name: 'End and close display' }))
    await flush()
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'provider_close', 'practice-slug')
    expect(sentTypes(wall2)).toContain('close')
  })

  it('ends the session on the server and clears the wall when the provider ends it', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-a'))
    await act(async () => {
      await presenter.endSession()
    })
    expect(sentTypes(wall)).toContain('end')
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'provider_end', 'practice-slug')
    expect(presenter.session).toBeNull()
    expect(window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)).toBeNull()
  })

  it('tells the wall to close when the provider closes the display', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    await act(async () => {
      await presenter.closeDisplay()
    })
    expect(sentTypes(wall)).toContain('close')
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'provider_close', 'practice-slug')
  })

  it('sends the wall to its neutral screen when the provider opens another patient', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-a'))
    wall.postMessage.mockClear()

    act(() => navigateTo(`/clinical-review/${OTHER_PATIENT_SLUG}`))

    expect(sentTypes(wall)).toEqual(['neutral'])
    expect(presenter.patientChangePending).toBe(true)
    // While the provider decides, no screen can be pushed to the wall.
    act(() => presenter.show('test-b'))
    expect(sentTypes(wall)).toEqual(['neutral'])

    carePresenter.recordScreen.mockClear()
    wall.postMessage.mockClear()
    const nonce = presenter.session?.nonce ?? null
    act(() =>
      fromWall(wall, {
        v: 1,
        type: 'state',
        nonce,
        showing: { kind: 'live', screenKey: 'test-a', seq: 1 },
      }),
    )
    expect(sentTypes(wall)).toContain('neutral')
    expect(sentTypes(wall)).not.toContain('render')
    expect(carePresenter.recordScreen).not.toHaveBeenCalled()
  })

  it('does not treat a list page or another area as a patient change', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => navigateTo('/clinical-review'))
    act(() => navigateTo('/settings'))
    expect(presenter.patientChangePending).toBe(false)
  })

  describe('resume after a provider reload (AC-60)', () => {
    const NONCE = 'f'.repeat(32)
    const seedAndResume = async (openWindow = vi.fn(() => null)) => {
      window.sessionStorage.setItem(
        PRESENTER_STORAGE_KEY,
        JSON.stringify({
          slug: SESSION_SLUG,
          nonce: NONCE,
          marker: 'ABCD',
          xOrgContext: 'practice-slug',
          pagehideAt: 1,
        }),
      )
      carePresenter.resume.mockResolvedValue({
        session: session({ liveScreenKey: null }),
        label: LABEL,
      })
      mount(openWindow as unknown as () => Window | null)
      await flush()
      await flush()
      return openWindow
    }

    it('restores the session without opening a window, which a popup blocker would stop', async () => {
      const openWindow = await seedAndResume()
      expect(carePresenter.resume).toHaveBeenCalledWith(SESSION_SLUG, 'practice-slug')
      expect(presenter.session?.slug).toBe(SESSION_SLUG)
      expect(presenter.session?.nonce).toBe(NONCE)
      expect(openWindow).not.toHaveBeenCalled()
    })

    it('adopts the wall from its first message that carries the stored nonce, then pairs', async () => {
      const wall = crossOriginWall()
      await seedAndResume()
      act(() => fromWall(wall, { v: 1, type: 'hello', nonce: NONCE }))
      const pair = sent(wall).find((m) => m['type'] === 'pair')
      expect(pair).toMatchObject({ nonce: NONCE, marker: 'ABCD' })
      for (const call of wall.postMessage.mock.calls) expect(call[1]).toBe(CARE_ORIGIN)
    })

    it('does not adopt a window from another origin, with another nonce, or with no nonce', async () => {
      const stranger = crossOriginWall()
      await seedAndResume()
      act(() =>
        fromWall(stranger, { v: 1, type: 'hello', nonce: NONCE }, 'https://evil.example.test'),
      )
      act(() => fromWall(stranger, { v: 1, type: 'hello', nonce: 'e'.repeat(32) }))
      act(() => fromWall(stranger, { v: 1, type: 'hello', nonce: null }))
      act(() => fromWall(stranger, { v: 1, type: 'bye' }))
      expect(stranger.postMessage).not.toHaveBeenCalled()
    })
  })

  it('drops the stored handles when the server says the session already ended', async () => {
    window.sessionStorage.setItem(
      PRESENTER_STORAGE_KEY,
      JSON.stringify({ slug: SESSION_SLUG, nonce: 'f'.repeat(32), marker: 'ABCD' }),
    )
    carePresenter.resume.mockResolvedValue({
      session: session({ status: 'ended', endReason: 'unplanned_close' }),
      label: null,
    })
    mount(() => blankWall() as unknown as Window)
    await act(async () => {
      await Promise.resolve()
    })
    await act(async () => {
      await Promise.resolve()
    })
    expect(presenter.session).toBeNull()
    expect(window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)).toBeNull()
  })

  it('drops stored handles and opens no wall when resume returns 404', async () => {
    window.sessionStorage.setItem(
      PRESENTER_STORAGE_KEY,
      JSON.stringify({
        slug: SESSION_SLUG,
        nonce: 'f'.repeat(32),
        marker: 'ABCD',
        xOrgContext: 'practice-slug',
      }),
    )
    const openWindow = vi.fn(() => blankWall() as unknown as Window)
    carePresenter.resume.mockRejectedValue(
      new ApiError({ type: 'about:blank', status: 404, title: 'Not found' }),
    )
    mount(openWindow)
    await flush()
    await flush()
    expect(presenter.session).toBeNull()
    expect(window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)).toBeNull()
    expect(openWindow).not.toHaveBeenCalled()
  })
})

describe('presenter teardown (AC-78)', () => {
  it.each(['logout', 'acting_as_change', 'session_expired', 'org_switch'] as const)(
    'ends the session and clears the wall on %s',
    async (reason) => {
      const wall = blankWall()
      mount(() => wall as unknown as Window)
      await startAndPair(wall)
      act(() => presenter.show('test-a'))

      await act(async () => {
        await endPresenterSessionNow(reason)
      })

      expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, reason, 'practice-slug')
      expect(sentTypes(wall)).toContain('end')
      expect(presenter.session).toBeNull()
    },
  )

  it('is wired into the cache wipe, so an org switch cannot leave a patient on the wall', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    act(() => presenter.show('test-a'))

    await act(async () => {
      await resetAllQueries(new QueryClient())
    })

    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'org_switch', 'practice-slug')
    expect(sentTypes(wall)).toContain('end')
  })

  it('does nothing when no session is open', async () => {
    mount(() => blankWall() as unknown as Window)
    await act(async () => {
      await endPresenterSessionNow('logout')
    })
    expect(carePresenter.end).not.toHaveBeenCalled()
  })

  it('still clears the wall when the end call fails', async () => {
    const wall = blankWall()
    carePresenter.end.mockRejectedValue(new Error('offline'))
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    await act(async () => {
      await endPresenterSessionNow('logout')
    })
    expect(sentTypes(wall)).toContain('end')
    expect(presenter.session).toBeNull()
  })
})

describe('app-wide activity and the inactivity warning (AC-54, AC-55)', () => {
  const T0 = 1_000_000
  const MINUTE = 60_000
  let clock = T0
  const mountLive = async (wall: FakeWall) => {
    clock = T0
    mount(() => wall as unknown as Window, undefined, { now: () => clock, tickMs: 10 })
    await startAndPair(wall)
    act(() => presenter.show('test-a'))
  }
  // The wall reports what it shows every couple of seconds. The clock jumps in these tests, so the
  // wall's report is sent at each new time, as it would arrive in real life.
  const tick = async (wall: FakeWall) => {
    act(() =>
      fromWall(wall, {
        v: 1,
        type: 'state',
        nonce: presenter.session?.nonce ?? null,
        showing: { kind: 'live', screenKey: 'test-a', seq: 1 },
      }),
    )
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
  }

  it('warns after 58 minutes without activity on any page, not only the presenter view', async () => {
    const wall = blankWall()
    await mountLive(wall)
    act(() => navigateTo('/clinical-review'))
    clock = T0 + 58 * MINUTE
    await tick(wall)
    expect(presenter.state.inactivityWarning).toBe(true)
    expect(screen.getByTestId('inactivity-warning')).toBeInTheDocument()
  })

  it('counts work anywhere in Quiver as activity, so the session survives an hour on the chart', async () => {
    const wall = blankWall()
    await mountLive(wall)
    act(() => navigateTo('/clinical-review'))
    clock = T0 + 58 * MINUTE
    await tick(wall)
    expect(presenter.state.inactivityWarning).toBe(true)

    // The provider is working on another page, nowhere near the presenter view.
    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    })
    expect(presenter.state.inactivityWarning).toBe(false)

    clock = T0 + 61 * MINUTE
    await tick(wall)
    expect(presenter.session).not.toBeNull()
    expect(carePresenter.end).not.toHaveBeenCalled()
  })

  it('ends the session as inactive after an hour with no activity at all', async () => {
    const wall = blankWall()
    await mountLive(wall)
    clock = T0 + PRESENTER_TIMERS.inactivityMs + 1_000
    await tick(wall)
    expect(carePresenter.end).toHaveBeenCalledWith(
      SESSION_SLUG,
      'inactivity_timeout',
      'practice-slug',
    )
    expect(sentTypes(wall)).toContain('end')
  })
})

describe('a display that never connects', () => {
  it('gives up, closes the window, and ends the session (spec section 6)', async () => {
    const wall = blankWall()
    const T0 = 5_000_000
    let clock = T0
    mount(() => wall as unknown as Window, undefined, { now: () => clock, tickMs: 10 })
    carePresenter.start.mockResolvedValue({ session: session(), label: LABEL })
    await act(async () => {
      await presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: undefined,
      })
    })
    clock = T0 + PRESENTER_TIMERS.waitingMs
    await act(async () => {
      await new Promise((r) => setTimeout(r, 40))
    })
    expect(sentTypes(wall)).toContain('close')
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'pairing_timeout', undefined)
    expect(presenter.session).toBeNull()
    expect(presenter.lastEnded?.reason).toBe('pairing_timeout')
  })
})

describe('shown screens are recorded in command order', () => {
  it('sends one record request at a time, in the order the provider pressed', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    const order: string[] = []
    const releases: Array<() => void> = []
    carePresenter.recordScreen.mockImplementation(
      (_slug: string, body: { screenKey: string }) =>
        new Promise((resolve) => {
          order.push(`start:${body.screenKey}`)
          releases.push(() => {
            order.push(`done:${body.screenKey}`)
            resolve({})
          })
        }),
    )
    act(() => presenter.show('test-a'))
    act(() => presenter.show('test-b'))
    act(() => presenter.show('test-c'))
    await flush()
    // Only the first is in flight until it finishes.
    expect(order).toEqual(['start:test-a'])
    releases[0]!()
    await flush()
    expect(order).toEqual(['start:test-a', 'done:test-a', 'start:test-b'])
    releases[1]!()
    await flush()
    releases[2]!()
    await flush()
    expect(order).toEqual([
      'start:test-a',
      'done:test-a',
      'start:test-b',
      'done:test-b',
      'start:test-c',
      'done:test-c',
    ])
  })
})

describe('the test-session label (AC-76)', () => {
  it('differs between two sessions, so they can be told apart', async () => {
    const labelFor = async () => {
      const wall = blankWall()
      const view = mount(() => wall as unknown as Window)
      await startAndPair(wall)
      act(() => presenter.show('test-a'))
      const render1 = sent(wall).find((m) => m['type'] === 'render') as {
        viewModel: { testSessionLabel: string }
      }
      await act(async () => {
        await presenter.endSession()
      })
      view.unmount()
      window.sessionStorage.clear()
      return render1.viewModel.testSessionLabel
    }
    const first = await labelFor()
    const second = await labelFor()
    expect(first).toMatch(/^Test Session [A-Z2-9]{4}$/)
    expect(second).toMatch(/^Test Session [A-Z2-9]{4}$/)
    expect(first).not.toBe(second)
  })
})

describe('the provider unmounting with a session open', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'locks')
  })

  it('clears the wall, ends the session, and gives the one-session lock back', async () => {
    // A minimal Web Locks: one holder at a time, released when the callback's promise settles.
    let held = false
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: (_name: string, _opts: unknown, cb: (lock: object | null) => Promise<void>) => {
          if (held) return cb(null)
          held = true
          return cb({}).finally(() => {
            held = false
          })
        },
      },
    })
    const wall = blankWall()
    const view = mount(() => wall as unknown as Window)
    await startAndPair(wall)
    expect(held).toBe(true)

    view.unmount()
    await flush()

    expect(sentTypes(wall)).toContain('end')
    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'session_expired', 'practice-slug')
    expect(held).toBe(false)
    expect(window.sessionStorage.getItem(PRESENTER_STORAGE_KEY)).toBeNull()

    // The next mount can start again; it is not told another window holds the session.
    const wall2 = blankWall()
    mount(() => wall2 as unknown as Window)
    await startAndPair(wall2)
    expect(presenter.startError).toBeNull()
  })
})

describe('Care screen gate refusal handling (QVR-268 / Bob R2 #1)', () => {
  it('leaves the session open when recordScreen returns 403 presenter_screen_gate_disabled, and still ends on 404', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)

    carePresenter.recordScreen.mockRejectedValueOnce(
      new ApiError({
        type: '/problems/forbidden',
        title: 'Care presenter screen is disabled',
        status: 403,
        code: 'presenter_screen_gate_disabled',
      }),
    )
    act(() => presenter.show('test-a'))
    await flush()
    expect(presenter.session?.slug).toBe(SESSION_SLUG)
    expect(carePresenter.end).not.toHaveBeenCalled()

    carePresenter.recordScreen.mockRejectedValueOnce(
      new ApiError({
        type: '/problems/not-found',
        title: 'Presenter session not found',
        status: 404,
      }),
    )
    act(() => presenter.show('test-b'))
    await flush()
    expect(presenter.session).toBeNull()
  })
})

describe('Second-tab launch presenter isolation (QVR-245 AC 12)', () => {
  it('mounting a second PresenterProvider with empty sessionStorage makes zero presenter API calls and leaves the live display untouched', async () => {
    const wall = blankWall()
    mount(() => wall as unknown as Window)
    await startAndPair(wall)
    const tab1Presenter = presenter
    expect(tab1Presenter.session?.slug).toBe(SESSION_SLUG)
    expect(wall.closed).toBe(false)

    // Clear API mocks and simulate a new browser tab's fresh empty sessionStorage.
    vi.clearAllMocks()
    window.sessionStorage.clear()

    let tab2Presenter: PresenterContextValue | undefined
    function Tab2Probe() {
      tab2Presenter = usePresenter()
      return null
    }
    const tab2 = render(
      <MemoryRouter initialEntries={[`/clinical-review/${PATIENT_SLUG}/visits/${VISIT_SLUG}`]}>
        <PresenterProvider
          careOrigin={CARE_ORIGIN}
          registry={TEST_SCREENS}
          includeTestScreens
          openWindow={() => null}
          tickMs={60_000}
          heartbeatMs={60_000}
        >
          <Tab2Probe />
        </PresenterProvider>
      </MemoryRouter>,
    )
    await flush()

    expect(carePresenter.start).not.toHaveBeenCalled()
    expect(carePresenter.resume).not.toHaveBeenCalled()
    expect(carePresenter.suspend).not.toHaveBeenCalled()
    expect(carePresenter.end).not.toHaveBeenCalled()
    expect(carePresenter.getActive).not.toHaveBeenCalled()
    expect(tab2Presenter?.session).toBeNull()
    expect(tab1Presenter.session?.slug).toBe(SESSION_SLUG)
    expect(wall.closed).toBe(false)

    tab2.unmount()
    await flush()
    expect(carePresenter.end).not.toHaveBeenCalled()
    expect(wall.closed).toBe(false)
  })
})
