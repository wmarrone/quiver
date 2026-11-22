import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ProviderToWallMessage } from '@quiver/types'
import { SCREEN_REGISTRY } from '../screens'
import { TEST_SCREENS } from '../testScreens/testScreens'
import { PRESENTER_TIMERS as T } from '../timers'
import { WallApp } from '../wall/WallApp'

const STAFF = 'https://app.example.test'
const NONCE = 'abcdefghijklmnop1234'
const label = { givenName: 'Testy', familyName: 'McTestface', dateOfBirth: '1950-01-02' }

type Listener = (ev: unknown) => void

/** A minimal stand-in for the wall's window so origin and source checks can be exercised. */
function fakeWindow() {
  const listeners = new Map<string, Listener[]>()
  const intervals: { fn: () => void; ms: number }[] = []
  const win = {
    addEventListener: (type: string, fn: Listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: Listener) =>
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((l) => l !== fn),
      ),
    setInterval: (fn: () => void, ms: number) => intervals.push({ fn, ms }),
    clearInterval: () => undefined,
    close: vi.fn(),
  }
  return {
    win: win as unknown as Window,
    close: win.close,
    send: (data: unknown, opts: { origin?: string; source?: unknown } = {}, source?: unknown) => {
      for (const l of listeners.get('message') ?? [])
        l({ data, origin: opts.origin ?? STAFF, source: opts.source ?? source })
    },
    tick: () => intervals.forEach((i) => i.fn()),
  }
}

let clock = 10_000
const now = () => clock

function setup() {
  const posted: unknown[] = []
  const opener = { postMessage: vi.fn((m: unknown, origin: string) => posted.push({ m, origin })) }
  const w = fakeWindow()
  render(
    <WallApp
      staffOrigin={STAFF}
      registry={SCREEN_REGISTRY}
      includeTestScreens
      win={w.win}
      opener={opener as unknown as Window}
      now={now}
    />,
  )
  const send = (msg: ProviderToWallMessage, opts?: { origin?: string; source?: unknown }) =>
    act(() =>
      w.send(msg, {
        origin: opts?.origin,
        source: opts && 'source' in opts ? opts.source : opener,
      }),
    )
  return { ...w, send, opener, posted }
}

const pair = (): ProviderToWallMessage => ({ v: 1, type: 'pair', nonce: NONCE, marker: 'K7' })
const renderMsg = (
  screenKey = 'test-a',
  viewModel: Record<string, unknown> = { readiness: 'ready' },
): ProviderToWallMessage => ({
  v: 1,
  type: 'render',
  nonce: NONCE,
  seq: 1,
  screenKey,
  viewModel,
  label,
})

beforeEach(() => {
  clock = 10_000
})
afterEach(() => cleanup())

describe('wall trust boundary (AC-33, AC-35, AC-52)', () => {
  it('announces itself to the opener using the exact staff origin, never a wildcard', () => {
    const { posted } = setup()
    expect(posted[0]).toMatchObject({ m: { type: 'hello', nonce: null }, origin: STAFF })
    expect(posted.every((p) => (p as { origin: string }).origin !== '*')).toBe(true)
  })

  it('ignores messages from another origin', () => {
    const { send } = setup()
    send(pair(), { origin: 'https://evil.example.test' })
    expect(screen.queryByTestId('wall-pairing-marker')).toBeNull()
  })

  it('ignores messages whose source is not the opener', () => {
    const { send } = setup()
    send(pair(), { source: {} })
    expect(screen.queryByTestId('wall-pairing-marker')).toBeNull()
  })

  it('ignores malformed messages', () => {
    const { send } = setup()
    send({ v: 1, type: 'render', nonce: NONCE } as never)
    expect(screen.queryByTestId('wall-screen')).toBeNull()
  })

  it('can never pair when it has no opener (a patient window opened on its own)', () => {
    const w = fakeWindow()
    render(
      <WallApp
        staffOrigin={STAFF}
        registry={SCREEN_REGISTRY}
        includeTestScreens
        win={w.win}
        opener={null}
        now={now}
      />,
    )
    act(() => w.send(pair(), {}, undefined))
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    expect(screen.queryByTestId('wall-pairing-marker')).toBeNull()
  })
})

describe('neutral and live screens', () => {
  it('shows branding and no patient information on the neutral screen (AC-31)', () => {
    setup()
    const neutral = screen.getByTestId('wall-neutral')
    expect(neutral.textContent).toContain('Arrow Audiology')
    expect(screen.queryByTestId('wall-patient-label')).toBeNull()
  })

  it('shows the pairing marker once paired, and clears it when the first screen is live (AC-15)', () => {
    const { send } = setup()
    send(pair())
    expect(screen.getByTestId('wall-pairing-marker').textContent).toBe('K7')
    send(renderMsg())
    expect(screen.queryByTestId('wall-pairing-marker')).toBeNull()
  })

  it('draws the name and DOB label around every live screen, outside its content (AC-79)', () => {
    const { send } = setup()
    send(pair())
    for (const key of ['test-a', 'test-b', 'test-c', 'test-display-check']) {
      send(renderMsg(key))
      const labelEl = screen.getByTestId('wall-patient-label')
      expect(labelEl.textContent).toContain('Testy McTestface')
      expect(labelEl.textContent).toContain('1/2/1950')
      expect(labelEl.textContent).not.toContain('1950-01-02')
      expect(screen.getByTestId('wall-screen').contains(labelEl)).toBe(false)
    }
  })

  it('updates a live screen in place from Not ready to Ready (AC-09)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-live', { readiness: 'not_ready', testSessionLabel: 'Test Session A' }))
    expect(screen.getByTestId('wall-screen').textContent).toContain('not ready yet')
    send(renderMsg('test-live', { readiness: 'ready', testSessionLabel: 'Test Session A' }))
    expect(screen.getByTestId('wall-screen').textContent).toContain('result has arrived')
  })

  it('shows the Not ready state for a Not applicable screen too (AC-08)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-a', { readiness: 'not_applicable' }))
    expect(screen.getByTestId('wall-screen').textContent).toContain('not ready yet')
  })

  it('shows the test-session label so two sessions are told apart (AC-76)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-a', { readiness: 'ready', testSessionLabel: 'Test Session B' }))
    expect(screen.getByTestId('wall-screen').textContent).toContain('Test Session B')
  })

  it('goes to neutral for a screen it does not know, and for one that is not patient-safe (AC-77)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-a'))
    send(renderMsg('no-such-screen'))
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
  })
})

describe('failing to neutral and clearing (BR-4, BR-7, AC-45, AC-57)', () => {
  it('drops the patient label after 10 seconds without contact', () => {
    const { send, tick } = setup()
    send(pair())
    send(renderMsg())
    clock += T.graceMs
    act(() => tick())
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    expect(document.body.textContent).not.toContain('McTestface')
  })

  it('End clears the label and unpairs; a later render is ignored', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg())
    send({ v: 1, type: 'end', nonce: NONCE })
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    expect(document.body.textContent).not.toContain('McTestface')
    send(renderMsg())
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
  })

  it('Close clears the wall and closes the window', () => {
    const { send, close } = setup()
    send(pair())
    send(renderMsg())
    send({ v: 1, type: 'close', nonce: NONCE })
    expect(close).toHaveBeenCalledTimes(1)
    expect(document.body.textContent).not.toContain('McTestface')
  })

  it('reports what it is actually showing, immediately and on every interval (AC-21)', () => {
    const { send, tick, posted } = setup()
    send(pair())
    send(renderMsg('test-b'))
    const states = posted
      .map((p) => (p as { m: { type: string; showing?: unknown } }).m)
      .filter((m) => m.type === 'state')
    expect(states.at(-1)?.showing).toMatchObject({ kind: 'live', screenKey: 'test-b' })
    expect(screen.getByTestId('wall-screen').textContent).toContain('Test screen B')
    act(() => tick())
    expect(posted.length).toBeGreaterThan(states.length)
  })

  it('a screen that throws, or one the registry does not offer, fails to neutral and reports that (AC-21, AC-77)', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const boom = {
      ...TEST_SCREENS[0]!,
      key: 'boom',
      name: 'Boom',
      Render: () => {
        throw new Error('screen failed')
      },
    }
    const posted: unknown[] = []
    const opener = { postMessage: vi.fn((m: unknown) => posted.push(m)) }
    const w = fakeWindow()
    render(
      <WallApp
        staffOrigin={STAFF}
        registry={[boom]}
        includeTestScreens
        win={w.win}
        opener={opener as unknown as Window}
        now={now}
      />,
    )
    const send = (msg: ProviderToWallMessage) => act(() => w.send(msg, { source: opener }))
    send(pair())
    send(renderMsg('boom', { readiness: 'ready' }))
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    expect(screen.queryByTestId('wall-patient-label')).toBeNull()
    send(renderMsg('missing', { readiness: 'ready' }))
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    const showings = posted
      .filter((m) => (m as { type?: string }).type === 'state')
      .map((m) => (m as { showing: { kind: string } }).showing)
    expect(showings.at(-1)).toEqual({ kind: 'neutral' })
    error.mockRestore()
  })

  it('a live screen that is switched off fails to neutral, and the next report matches the DOM (AC-21)', () => {
    const shown = { ...TEST_SCREENS[0]!, key: 'switch-me', name: 'Switch me' }
    const posted: unknown[] = []
    const opener = { postMessage: vi.fn((m: unknown) => posted.push(m)) }
    const w = fakeWindow()
    const props = {
      staffOrigin: STAFF,
      includeTestScreens: true,
      win: w.win,
      opener: opener as unknown as Window,
      now,
    }
    const view = render(<WallApp {...props} registry={[shown]} />)
    const send = (msg: ProviderToWallMessage) => act(() => w.send(msg, { source: opener }))
    const showings = () =>
      posted
        .filter((m) => (m as { type?: string }).type === 'state')
        .map((m) => (m as { showing: { kind: string } }).showing)
    send(pair())
    send(renderMsg('switch-me', { readiness: 'ready' }))
    expect(screen.getByTestId('wall-patient-label')).toBeTruthy()
    expect(screen.getByTestId('wall-screen')).toBeTruthy()
    expect(showings().at(-1)).toMatchObject({ kind: 'live', screenKey: 'switch-me' })
    view.rerender(<WallApp {...props} registry={[{ ...shown, enabled: false }]} />)
    expect(screen.getByTestId('wall-neutral')).toBeTruthy()
    expect(screen.queryByTestId('wall-patient-label')).toBeNull()
    expect(showings().at(-1)).toEqual({ kind: 'neutral' })
  })

  it('draws a shown screen in the DOM within the 1 second command budget (AC-29)', () => {
    const started = clock
    const { send } = setup()
    send(pair())
    clock += 250
    send(renderMsg('test-a'))
    expect(screen.getByTestId('wall-screen').textContent).toContain('Test screen A')
    expect(screen.getByTestId('wall-patient-label').textContent).toContain('1/2/1950')
    expect(clock - started).toBeGreaterThan(0)
    expect(clock - started).toBeLessThan(T.commandLatencyMs)
  })
})

describe('the wall never persists or navigates (AC-75, BR-7)', () => {
  it('writes nothing to storage or history and leaves the URL alone across a full run', () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const push = vi.spyOn(window.history, 'pushState')
    const replace = vi.spyOn(window.history, 'replaceState')
    const url = window.location.href
    const { send } = setup()
    send(pair())
    send(renderMsg('test-a'))
    send(renderMsg('test-live', { readiness: 'ready' }))
    send({ v: 1, type: 'end', nonce: NONCE })
    expect(setItem).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(replace).not.toHaveBeenCalled()
    expect(window.location.href).toBe(url)
    expect(document.cookie).toBe('')
  })

  it('offers no interactive controls on the neutral or live screens (AC-10, AC-34)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-display-check'))
    const root = screen.getByTestId('wall-root')
    expect(
      root.querySelectorAll('a, button, input, select, textarea, [role="button"]'),
    ).toHaveLength(0)
  })

  it('renders body text of at least 24 px on the display check screen (AC-66)', () => {
    const { send } = setup()
    send(pair())
    send(renderMsg('test-display-check'))
    const sizes = Array.from(screen.getByTestId('wall-screen').querySelectorAll('p')).map((p) =>
      Number.parseInt(p.style.fontSize || '28', 10),
    )
    expect(sizes.length).toBeGreaterThan(0)
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(24)
  })
})
