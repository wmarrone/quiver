import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { SCREEN_REGISTRY, WallApp } from '@quiver/care-presenter'
import { useEffect, useState } from 'react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { PresenterProvider, type PresenterContextValue, usePresenter } from '../PresenterProvider'
import { PresenterView } from '../PresenterView'

const STAFF_ORIGIN = window.location.origin
const CARE_ORIGIN = 'https://care.example.test'
const SESSION_SLUG = 'a'.repeat(24)
const PATIENT_SLUG = 'b'.repeat(24)
const VISIT_SLUG = 'd'.repeat(24)
const LABEL = { givenName: 'Alice', familyName: 'Example', dateOfBirth: '1950-01-02' }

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

vi.mock('@/hooks/useCdrPatients', () => ({
  useCdrPatientVisits: () => ({
    data: {
      items: [
        {
          slug: VISIT_SLUG,
          scheduledAt: '2026-11-30T15:00:00.000Z',
          appointmentType: null,
        },
      ],
    },
  }),
}))

vi.mock('../SessionSummary', () => ({
  SessionSummary: ({ visitSlug }: { visitSlug?: string }) => (
    <div data-testid="session-summary">{visitSlug}</div>
  ),
}))

type MessageListener = (ev: unknown) => void

interface RecordedWallMessage {
  msg: Record<string, unknown>
  targetOrigin: string
}

function createCrossWindowBridge() {
  const wallListeners = new Map<string, MessageListener[]>()
  const sentToWall: RecordedWallMessage[] = []
  let onNavigate: ((href: string) => void) | null = null
  let currentHref = 'about:blank'

  const wallHandle = {
    closed: false,
    close: vi.fn(() => {
      wallHandle.closed = true
    }),
    postMessage: vi.fn((data: unknown, targetOrigin: string) => {
      sentToWall.push({ msg: data as Record<string, unknown>, targetOrigin })
      queueMicrotask(() => {
        for (const listener of wallListeners.get('message') ?? []) {
          listener({ data, origin: STAFF_ORIGIN, source: openerHandle })
        }
      })
    }),
    location: {
      get href() {
        return currentHref
      },
      set href(next: string) {
        currentHref = next
        onNavigate?.(next)
      },
    },
  }

  const openerHandle = {
    postMessage: vi.fn((data: unknown, targetOrigin: string) => {
      if (targetOrigin !== STAFF_ORIGIN) return
      queueMicrotask(() => {
        const ev = new MessageEvent('message', { data, origin: CARE_ORIGIN })
        Object.defineProperty(ev, 'source', { value: wallHandle })
        window.dispatchEvent(ev)
      })
    }),
  }

  const wallWin = {
    addEventListener: (type: string, fn: MessageListener) =>
      wallListeners.set(type, [...(wallListeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: MessageListener) =>
      wallListeners.set(
        type,
        (wallListeners.get(type) ?? []).filter((l) => l !== fn),
      ),
    setInterval: () => 1,
    clearInterval: () => undefined,
    close: wallHandle.close,
  }

  return {
    wallHandle: wallHandle as unknown as Window,
    wallWin: wallWin as unknown as Window,
    openerHandle: openerHandle as unknown as Window,
    sentToWall,
    onNavigate: (cb: (href: string) => void) => {
      onNavigate = cb
    },
  }
}

const flushMessages = async () => {
  for (let i = 0; i < 6; i += 1) {
    await act(async () => {
      await Promise.resolve()
    })
  }
}

const activeSession = () => ({
  slug: SESSION_SLUG,
  status: 'active' as const,
  patientSlug: PATIENT_SLUG,
  visit: {
    slug: VISIT_SLUG,
    scheduledAt: '2026-11-30T15:00:00.000Z',
    calendarDate: '2026-11-30',
    appointmentTypeKey: null,
  },
  presenter: { slug: 'e'.repeat(24), displayName: 'Provider' },
  actingAs: null,
  startedAt: '2026-11-30T15:00:00.000Z',
  endedAt: null,
  endReason: null,
  liveScreenKey: null,
})

let presenter: PresenterContextValue

function Probe() {
  presenter = usePresenter()
  return null
}

function Harness({ bridge }: { bridge: ReturnType<typeof createCrossWindowBridge> }) {
  const [wallMounted, setWallMounted] = useState(false)

  useEffect(() => {
    bridge.onNavigate((href) => {
      if (href === `${CARE_ORIGIN}/present`) setWallMounted(true)
    })
  }, [bridge])

  return (
    <MemoryRouter initialEntries={[`/clinical-review/${PATIENT_SLUG}/present`]}>
      <PresenterProvider
        careOrigin={CARE_ORIGIN}
        registry={SCREEN_REGISTRY}
        includeTestScreens={false}
        openWindow={() => bridge.wallHandle}
        tickMs={60_000}
        heartbeatMs={60_000}
      >
        <Probe />
        <PresenterView patientSlug={PATIENT_SLUG} />
      </PresenterProvider>
      {wallMounted ? (
        <WallApp
          staffOrigin={STAFF_ORIGIN}
          registry={SCREEN_REGISTRY}
          includeTestScreens={false}
          win={bridge.wallWin}
          opener={bridge.openerHandle}
          now={() => 10_000}
        />
      ) : null}
    </MemoryRouter>
  )
}

beforeEach(() => {
  vi.clearAllMocks()
  window.sessionStorage.clear()
  carePresenter.start.mockResolvedValue({ session: activeSession(), label: LABEL })
  carePresenter.heartbeat.mockResolvedValue(activeSession())
  carePresenter.recordScreen.mockResolvedValue({})
  carePresenter.recordHidden.mockResolvedValue({ screen: null, deduped: false })
  carePresenter.suspend.mockResolvedValue({ ...activeSession(), status: 'suspended' })
  carePresenter.end.mockResolvedValue({ ...activeSession(), status: 'ended' })
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('QVR-225-AC3 & QVR-225-AC5: P01 PresenterView bridged to real WallApp', () => {
  it('shows P01 on the wall, records exact 4-key payload (BH225P-1), isolates notes/callout to provider panel, and clears to neutral on End', async () => {
    const bridge = createCrossWindowBridge()
    render(<Harness bridge={bridge} />)

    await act(async () => {
      const ok = await presenter.start({
        patientSlug: PATIENT_SLUG,
        visitSlug: VISIT_SLUG,
        xOrgContext: 'practice-slug',
      })
      expect(ok).toBe(true)
    })
    await flushMessages()

    const presenterEl = screen.getByTestId('presenter-view')
    const wallRoot = screen.getByTestId('wall-root')

    // Production list offers P01 under its provider list name and hides built-in test screens.
    const p01Row = within(presenterEl).getByTestId('screen-p01-before-testing')
    expect(p01Row.textContent).toContain('Before testing')
    expect(within(presenterEl).queryByTestId('screen-test-a')).toBeNull()

    // Select P01 in PresenterView.
    fireEvent.click(within(p01Row).getByRole('button', { name: 'Show on display' }))
    await flushMessages()

    // Wall renders locked patient-facing content with zero crosshairs / target / fake score.
    const wallScreen = within(wallRoot).getByTestId('wall-screen')
    expect(within(wallScreen).getByRole('heading', { level: 1 }).textContent).toBe(
      'How we measure your hearing',
    )

    const scoreRing = within(wallScreen).getByTestId('p01-score-ring')
    expect(scoreRing.textContent).not.toMatch(/\d/)
    expect(wallScreen.textContent).toContain('Your Speech Access Score: after testing')

    const bullseye = within(wallScreen).getByTestId('p01-neutral-bullseye')
    const circles = Array.from(bullseye.querySelectorAll('circle'))
    expect(circles).toHaveLength(4)
    for (const circle of circles) expect(circle.getAttribute('fill')).toBe('none')
    expect(bullseye.querySelectorAll('line')).toHaveLength(0)
    expect(bullseye.querySelectorAll('path, polygon, rect, text')).toHaveLength(0)

    expect(wallScreen.textContent).toContain('One clear score, explained in plain language')
    expect(wallScreen.textContent).toContain('Your real-world listening goals')
    expect(wallScreen.textContent).toContain(
      'Tracked over time across 12 dimensions of hearing care',
    )
    expect(wallScreen.textContent).not.toContain('8 dimensions')
    expect(wallScreen.textContent).not.toMatch(/personal target/i)
    expect(wallScreen.textContent).toContain(
      "Testing is simple and painless. It takes about 20 to 30 minutes, and we'll go through your results together right after.",
    )

    // Patient label stays outside wall-screen.
    const patientLabel = within(wallRoot).getByTestId('wall-patient-label')
    expect(patientLabel.textContent).toContain('Alice Example')
    expect(wallScreen.contains(patientLabel)).toBe(false)

    // BH225P-1: screen-record payload carries exact 4 keys and nothing else.
    expect(carePresenter.recordScreen).toHaveBeenCalledTimes(1)
    const [recordedSlug, recordedBody, recordedOrg] = carePresenter.recordScreen.mock.calls[0] as [
      string,
      Record<string, unknown>,
      string,
    ]
    expect(recordedSlug).toBe(SESSION_SLUG)
    expect(recordedOrg).toBe('practice-slug')
    expect(Object.keys(recordedBody).sort()).toEqual([
      'isTestScreen',
      'kind',
      'readiness',
      'screenKey',
    ])
    expect(recordedBody).toEqual({
      kind: 'shown',
      screenKey: 'p01-before-testing',
      readiness: 'ready',
      isTestScreen: false,
    })

    // AC5 + Bob Q2: providerNotes bullets appear in exact order on the provider panel.
    const notesEl = within(presenterEl).getByTestId('provider-notes')
    const referralHold =
      'Confirm there is no medical-referral hold from the intake review before starting.'
    const companion = 'If a family member is with the patient, invite them to follow along.'
    const twelveDimensions =
      "Explain that today's testing gives one clear Speech Access Score, that we'll agree their own real-world listening goals together, and that their Care Report follows their hearing care across 12 dimensions over time. Don't promise a personal target before fitting."

    const notesText = notesEl.textContent ?? ''
    expect(notesText).toContain(`• ${referralHold}`)
    expect(notesText).toContain(`• ${companion}`)
    expect(notesText).toContain(`• ${twelveDimensions}`)
    expect(notesText.indexOf(referralHold)).toBeLessThan(notesText.indexOf(companion))
    expect(notesText.indexOf(companion)).toBeLessThan(notesText.indexOf(twelveDimensions))

    // FLO225P-4: visually distinct referral-hold callout appears on the provider panel only.
    const callout = within(presenterEl).getByTestId('p01-referral-hold-callout')
    expect(callout.getAttribute('role')).toBe('note')
    expect(callout.textContent).toContain('Check before starting')
    expect(callout.textContent).toContain(referralHold)
    expect(callout.style.borderLeft).not.toBe('')
    expect(callout.style.background).not.toBe('')

    // Negative leak checks: every postMessage to the wall and the whole wall DOM stay clean.
    expect(bridge.sentToWall.length).toBeGreaterThan(0)
    for (const entry of bridge.sentToWall) {
      expect(entry.targetOrigin).toBe(CARE_ORIGIN)
      if (entry.msg['type'] === 'render') {
        const vm = entry.msg['viewModel'] as Record<string, unknown>
        expect(Object.keys(vm).sort()).toEqual(['readiness'])
      }
      const wire = JSON.stringify(entry.msg)
      for (const forbidden of [
        'Check before starting',
        'medical-referral hold',
        'family member',
        'invite them to follow along',
        "Don't promise a personal target",
        'providerNotes',
      ]) {
        expect(wire).not.toContain(forbidden)
      }
    }
    expect(within(wallRoot).queryByTestId('p01-referral-hold-callout')).toBeNull()
    for (const forbidden of [
      'Check before starting',
      'medical-referral hold',
      'family member',
      'invite them to follow along',
      "Don't promise a personal target",
      'providerNotes',
    ]) {
      expect(wallRoot.textContent).not.toContain(forbidden)
    }

    // Ending the session clears WallApp to neutral and removes P01 and the patient label.
    fireEvent.click(within(presenterEl).getByRole('button', { name: 'End session' }))
    await flushMessages()

    expect(carePresenter.end).toHaveBeenCalledWith(SESSION_SLUG, 'provider_end', 'practice-slug')
    expect(within(wallRoot).getByTestId('wall-neutral')).toBeInTheDocument()
    expect(within(wallRoot).queryByTestId('wall-screen')).toBeNull()
    expect(within(wallRoot).queryByTestId('wall-patient-label')).toBeNull()
    expect(within(wallRoot).queryByTestId('p01-before-testing')).toBeNull()
  })
})
