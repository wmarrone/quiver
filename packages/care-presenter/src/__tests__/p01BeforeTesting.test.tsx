import { act, cleanup, render, screen } from '@testing-library/react'
import { providerToWallMessageSchema, type ProviderToWallMessage } from '@quiver/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  findPresentable,
  isPresentable,
  listPresentable,
  type PresentableScreen,
  type ScreenInput,
} from '../contract'
import { suggestedOrder } from '../order'
import { CARE_SCREENS, SCREEN_REGISTRY } from '../screens'
import { WallApp } from '../wall/WallApp'

const STAFF = 'https://app.example.test'
const NONCE = 'abcdefghijklmnop1234'
const LABEL = { givenName: 'Alice', familyName: 'Example', dateOfBirth: '1950-01-02' }

type Listener = (ev: unknown) => void

function fakeWindow() {
  const listeners = new Map<string, Listener[]>()
  const win = {
    addEventListener: (type: string, fn: Listener) =>
      listeners.set(type, [...(listeners.get(type) ?? []), fn]),
    removeEventListener: (type: string, fn: Listener) =>
      listeners.set(
        type,
        (listeners.get(type) ?? []).filter((l) => l !== fn),
      ),
    setInterval: () => 1,
    clearInterval: () => undefined,
    close: vi.fn(),
  }
  return {
    win: win as unknown as Window,
    send: (data: unknown, source: unknown) => {
      for (const l of listeners.get('message') ?? []) l({ data, origin: STAFF, source })
    },
  }
}

function mountProdWall() {
  const opener = { postMessage: vi.fn() }
  const w = fakeWindow()
  render(
    <WallApp
      staffOrigin={STAFF}
      registry={SCREEN_REGISTRY}
      includeTestScreens={false}
      win={w.win}
      opener={opener as unknown as Window}
      now={() => 10_000}
    />,
  )
  const send = (msg: ProviderToWallMessage) => act(() => w.send(msg, opener))
  send({ v: 1, type: 'pair', nonce: NONCE, marker: 'K7' })
  return { send }
}

function renderP01OnWall(viewModel: Record<string, unknown> = { readiness: 'ready' }) {
  const { send } = mountProdWall()
  send({
    v: 1,
    type: 'render',
    nonce: NONCE,
    seq: 1,
    screenKey: 'p01-before-testing',
    viewModel,
    label: LABEL,
  })
}

function p01Screen(): PresentableScreen {
  const found = CARE_SCREENS.find((s) => s.key === 'p01-before-testing')
  if (found == null) throw new Error('p01-before-testing is not registered in CARE_SCREENS')
  return found
}

afterEach(() => cleanup())

describe('QVR-225-AC1: addition-only registration, ordering, and wallStyles styling seam', () => {
  it('registers p01-before-testing in CARE_SCREENS with the locked contract metadata', () => {
    const p01 = p01Screen()
    expect(p01.key).toBe('p01-before-testing')
    expect(p01.name).toBe('Before testing')
    expect(p01.description).toBe('Explain how hearing will be measured before audiometric testing.')
    expect(p01.patientSafe).toBe(true)
    expect(p01.enabled).toBe(true)
    expect(p01.isTestScreen).toBe(false)
    expect(p01.sortOrder).toBe(10)
    expect(p01.appliesTo).toEqual([])
    expect(p01.dataSource).toBeUndefined()
    expect(p01.ProviderTools).toBeTypeOf('function')
  })

  it('sorts ahead of test-a when test screens are on and applies to every visit type', () => {
    const all = listPresentable(SCREEN_REGISTRY, { includeTestScreens: true })
    expect(all[0]?.key).toBe('p01-before-testing')
    expect(all[1]?.key).toBe('test-a')

    for (const visitType of ['new_patient_eval', 'annual_retest', null]) {
      const ordered = suggestedOrder(all, visitType)
      expect(ordered[0]?.key).toBe('p01-before-testing')
    }
  })

  it('renders P01 on the wall with zero Tailwind classes, zero controls, and body text >= 24 px', () => {
    renderP01OnWall()
    const root = screen.getByTestId('p01-before-testing')
    expect(root.querySelectorAll('[class]')).toHaveLength(0)
    expect(root.hasAttribute('class')).toBe(false)
    expect(
      root.querySelectorAll('a, button, input, select, textarea, [role="button"]'),
    ).toHaveLength(0)

    const bodyNodes = Array.from(root.querySelectorAll('p, li'))
    expect(bodyNodes.length).toBeGreaterThanOrEqual(5)
    for (const node of bodyNodes) {
      const px = Number.parseInt((node as HTMLElement).style.fontSize, 10)
      expect(px).toBeGreaterThanOrEqual(24)
    }
  })
})

describe('QVR-225-AC2: production registry check and preserved isTestScreen invariant', () => {
  it('offers p01-before-testing when includeTestScreens is false while filtering out all test screens', () => {
    const prod = listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })
    expect(prod.map((s) => s.key)).toContain('p01-before-testing')
    expect(prod.filter((s) => s.isTestScreen)).toEqual([])

    const found = findPresentable(SCREEN_REGISTRY, 'p01-before-testing', {
      includeTestScreens: false,
    })
    expect(found?.key).toBe('p01-before-testing')
    expect(found != null && isPresentable(found, { includeTestScreens: false })).toBe(true)
  })

  it('rejects unsafe, disabled, or test-flagged variants and hides test-a in production', () => {
    const p01 = p01Screen()
    expect(isPresentable({ ...p01, patientSafe: false }, { includeTestScreens: false })).toBe(false)
    expect(isPresentable({ ...p01, enabled: false }, { includeTestScreens: false })).toBe(false)
    expect(isPresentable({ ...p01, isTestScreen: true }, { includeTestScreens: false })).toBe(false)
    expect(findPresentable(SCREEN_REGISTRY, 'test-a', { includeTestScreens: false })).toBeNull()
  })
})

describe('QVR-225-AC4: wall payload hygiene, static preview, and unmarked visuals', () => {
  it('returns exact allowlisted keys ["readiness"] from buildViewModel and ignores poisoned input', () => {
    const p01 = p01Screen()
    const poisoned: ScreenInput = {
      data: {
        givenName: 'Alice',
        familyName: 'Example',
        dateOfBirth: '1950-01-02',
        patientSlug: 'a'.repeat(24),
        score: 87,
        target: 65,
        providerNotes: 'leaked',
      },
      testSessionLabel: 'Test Session K7M2',
    }

    expect(p01.readiness(poisoned)).toBe('ready')
    const vm = p01.buildViewModel(poisoned)
    expect(Object.keys(vm).sort()).toEqual(['readiness'])
    expect(vm).toEqual({ readiness: 'ready' })

    const serialized = JSON.stringify(vm)
    for (const forbidden of [
      'Alice',
      'Example',
      '1950-01-02',
      'a'.repeat(24),
      'Test Session',
      'K7M2',
      'providerNotes',
      'leaked',
      'medical-referral',
      'family member',
      'score',
      'target',
    ]) {
      expect(serialized).not.toContain(forbidden)
    }
    expect(serialized).not.toMatch(/\d/)

    expect(Object.keys(p01.previewViewModel).sort()).toEqual(['readiness'])
    expect(p01.previewViewModel).toEqual({ readiness: 'ready' })

    const parsed = providerToWallMessageSchema.safeParse({
      v: 1,
      type: 'render',
      nonce: NONCE,
      seq: 1,
      screenKey: 'p01-before-testing',
      viewModel: vm,
      label: LABEL,
    })
    expect(parsed.success).toBe(true)
  })

  it('renders locked wall copy, empty score ring, and 4-ring bullseye with zero <line> elements (FLO225P-1)', () => {
    renderP01OnWall()
    const wallScreen = screen.getByTestId('wall-screen')

    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
      'How we measure your hearing',
    )

    const scoreRing = screen.getByTestId('p01-score-ring')
    expect(scoreRing.textContent).not.toMatch(/\d/)
    expect(wallScreen.textContent).toContain('Your Speech Access Score: after testing')

    const bullseye = screen.getByTestId('p01-neutral-bullseye')
    const circles = Array.from(bullseye.querySelectorAll('circle'))
    expect(circles).toHaveLength(4)
    for (const circle of circles) {
      expect(circle.getAttribute('fill')).toBe('none')
    }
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
  })

  it.each(['not_ready', 'not_applicable'] as const)(
    'renders the NotReady fallback cleanly when readiness is %s',
    (readiness) => {
      renderP01OnWall({ readiness })
      const fallback = screen.getByTestId('p01-before-testing-not-ready')
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe(
        'How we measure your hearing',
      )
      expect(fallback.textContent).toContain('This screen is not ready yet.')
      expect(fallback.querySelectorAll('[class]')).toHaveLength(0)
      expect(
        fallback.querySelectorAll('a, button, input, select, textarea, [role="button"]'),
      ).toHaveLength(0)
    },
  )
})

describe('QVR-225-AC5: generic providerNotes ordering and referral-hold visual callout hygiene', () => {
  it('orders the three "• " providerNotes bullets starting with referral-hold check (FLO225-4, Bob Q2)', () => {
    const notes = p01Screen().providerNotes ?? ''
    const referralHold =
      'Confirm there is no medical-referral hold from the intake review before starting.'
    const companion = 'If a family member is with the patient, invite them to follow along.'
    const twelveDimensions =
      "Explain that today's testing gives one clear Speech Access Score, that we'll agree their own real-world listening goals together, and that their Care Report follows their hearing care across 12 dimensions over time. Don't promise a personal target before fitting."

    expect(notes).toContain(`• ${referralHold}`)
    expect(notes).toContain(`• ${companion}`)
    expect(notes).toContain(`• ${twelveDimensions}`)

    const i1 = notes.indexOf(referralHold)
    const i2 = notes.indexOf(companion)
    const i3 = notes.indexOf(twelveDimensions)
    expect(i1).toBeGreaterThanOrEqual(0)
    expect(i2).toBeGreaterThan(i1)
    expect(i3).toBeGreaterThan(i2)
    expect(notes).not.toMatch(/dob|dateOfBirth|givenName|familyName|patientSlug/i)
  })

  it('provides a visually distinct, non-interactive ProviderTools callout for referral-hold (FLO225P-4)', () => {
    const Tools = p01Screen().ProviderTools
    expect(Tools).toBeTypeOf('function')
    if (Tools == null) throw new Error('ProviderTools missing')

    render(<Tools />)
    const callout = screen.getByTestId('p01-referral-hold-callout')
    expect(callout.getAttribute('role')).toBe('note')
    expect(callout.textContent).toContain('Check before starting')
    expect(callout.textContent).toContain(
      'Confirm there is no medical-referral hold from the intake review before starting.',
    )
    expect(callout.style.borderLeft).not.toBe('')
    expect(callout.style.background).not.toBe('')
    expect(callout.hasAttribute('class')).toBe(false)
    expect(callout.querySelectorAll('[class]')).toHaveLength(0)
    expect(
      callout.querySelectorAll('a, button, input, select, textarea, [role="button"]'),
    ).toHaveLength(0)
  })

  it('never renders providerNotes or the referral-hold callout on the wall DOM', () => {
    renderP01OnWall()
    const wallRoot = screen.getByTestId('wall-root')
    expect(screen.queryByTestId('p01-referral-hold-callout')).toBeNull()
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
  })
})
