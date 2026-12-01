import { act, cleanup, render, screen } from '@testing-library/react'
import {
  p02WallViewModelSchema,
  providerToWallMessageSchema,
  type ProviderToWallMessage,
  type UnaidedResultsCounselingDto,
} from '@quiver/types'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  isPresentable,
  listPresentable,
  type PresentableScreen,
  type ScreenInput,
} from '../contract'
import { CARE_SCREENS, SCREEN_REGISTRY } from '../screens'
import {
  P02_UNAIDED_RESULTS_SCREEN_ID,
  formatOlderResultBanner,
} from '../careScreens/p02UnaidedResults'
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

function renderP02OnWall(viewModel: Record<string, unknown>) {
  const { send } = mountProdWall()
  send({
    v: 1,
    type: 'render',
    nonce: NONCE,
    seq: 1,
    screenKey: P02_UNAIDED_RESULTS_SCREEN_ID,
    viewModel,
    label: LABEL,
  })
}

function p02Screen(): PresentableScreen {
  const found = CARE_SCREENS.find((s) => s.key === P02_UNAIDED_RESULTS_SCREEN_ID)
  if (found == null) throw new Error('p02-unaided-results is not registered in CARE_SCREENS')
  return found
}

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
      value: 64,
      scaleMax: 100,
      wallLabel: 'Your Speech Access Score',
    },
    perEarImpact: [
      { ear: 'left', severityLabel: 'Mild' },
      { ear: 'right', severityLabel: 'Moderate' },
    ],
    providerMeta: {
      measureSlug: 'm'.repeat(24),
      noahSource: 'noah_es_api',
      perEarClinical: {
        left: {
          pta4DbHl: 32.5,
          severityLabel: 'Mild',
          asiPercent: 68,
          strictSiiPercent: 61,
          coverage: 1,
        },
        right: {
          pta4DbHl: 47.5,
          severityLabel: 'Moderate',
          asiPercent: 52,
          strictSiiPercent: 45,
          coverage: 1,
        },
      },
      binauralAsiPercent: 64,
      binauralStrictSiiPercent: 58,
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

afterEach(() => cleanup())

describe('QVR-224-AC1a..c & AC2 & AC3: p02-unaided-results wall rendering and contract', () => {
  it('registers P02 next to P01 with locked metadata and passes contract checks', () => {
    const p02 = p02Screen()
    expect(p02.key).toBe('p02-unaided-results')
    expect(p02.name).toBe('Your Results')
    expect(p02.patientSafe).toBe(true)
    expect(p02.enabled).toBe(true)
    expect(p02.isTestScreen).toBe(false)
    expect(p02.sortOrder).toBe(20)
    expect(p02.appliesTo).toEqual(['testing', 'test_and_fit'])
    expect(p02.dataSource).toBeUndefined()
    expect(p02.ProviderTools).toBeUndefined()
    expect(isPresentable(p02, { includeTestScreens: false })).toBe(true)

    const prod = listPresentable(SCREEN_REGISTRY, { includeTestScreens: false })
    expect(prod.map((s) => s.key)).toEqual(['p01-before-testing', 'p02-unaided-results'])
  })

  it('renders same-day ready state with ASI score, per-ear severity, >=24px text, zero target/ASI/HearNumber (AC1a)', () => {
    const p02 = p02Screen()
    const input: ScreenInput = {
      data: { results: makeDto(), presentEarlierAudiogram: false },
      testSessionLabel: 'Test Session',
    }
    expect(p02.readiness(input)).toBe('ready')
    const vm = p02.buildViewModel(input)
    renderP02OnWall(vm)

    const root = screen.getByTestId('p02-unaided-results')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Your Results')
    expect(root.textContent).toContain('Your Speech Access Score')
    expect(root.textContent).toContain('64 / 100')
    expect(root.textContent).toContain('Left ear: Mild')
    expect(root.textContent).toContain('Right ear: Moderate')
    expect(root.textContent).toContain('Next steps with your provider')
    expect(screen.queryByTestId('p02-older-result-banner')).toBeNull()

    expect(root.textContent).not.toMatch(/\bASI\b/)
    expect(root.textContent).not.toContain('HearNumber')
    expect(root.textContent).not.toMatch(/target/i)
    expect(root.querySelectorAll('[class]')).toHaveLength(0)
    expect(
      root.querySelectorAll('a, button, input, select, textarea, [role="button"]'),
    ).toHaveLength(0)

    const textNodes = Array.from(root.querySelectorAll('p, li'))
    expect(textNodes.length).toBeGreaterThanOrEqual(5)
    for (const node of textNodes) {
      const px = Number.parseInt((node as HTMLElement).style.fontSize, 10)
      expect(px).toBeGreaterThanOrEqual(24)
    }
  })

  it('defaults earlier audiogram to not_ready and renders month-year-only banner when opted in (AC1b, BH224P-2)', () => {
    const p02 = p02Screen()
    const olderDto = makeDto({ measuredOnVisitDate: false, measuredDate: '2025-03-14' })

    const unopted: ScreenInput = {
      data: { results: olderDto, presentEarlierAudiogram: false },
      testSessionLabel: 'Test Session',
    }
    expect(p02.readiness(unopted)).toBe('not_ready')
    renderP02OnWall(p02.buildViewModel(unopted))
    const notReady = screen.getByTestId('p02-unaided-results-not-ready')
    expect(notReady.textContent).toContain('Your hearing test results are being prepared')
    expect(notReady.textContent).not.toMatch(/\d/)

    cleanup()

    const optedIn: ScreenInput = {
      data: { results: olderDto, presentEarlierAudiogram: true },
      testSessionLabel: 'Test Session',
    }
    expect(p02.readiness(optedIn)).toBe('ready')
    renderP02OnWall(p02.buildViewModel(optedIn))
    const banner = screen.getByTestId('p02-older-result-banner')
    expect(banner.textContent).toBe('Results from March 2025')
    expect(banner.textContent).not.toContain('14')

    expect(formatOlderResultBanner('2025-12-31')).toBe('Results from December 2025')
    expect(() => formatOlderResultBanner('not-a-date')).toThrow(RangeError)
  })

  it('keeps unlabeled ear on wall with exact FLO224P-2 copy alongside labeled ear (AC1c)', () => {
    const p02 = p02Screen()
    const dto = makeDto({
      perEarImpact: [
        { ear: 'left', severityLabel: null },
        { ear: 'right', severityLabel: 'Severe' },
      ],
    })
    const vm = p02.buildViewModel({
      data: { results: dto, presentEarlierAudiogram: false },
      testSessionLabel: 'Test Session',
    })
    renderP02OnWall(vm)

    const earCard = screen.getByTestId('p02-per-ear-impact')
    expect(earCard.textContent).toContain('Left ear: your provider will go over this with you')
    expect(earCard.textContent).toContain('Right ear: Severe')
  })

  it('switches label and score together when score kind is hear_number (AC2)', () => {
    const p02 = p02Screen()
    const hearNumberDto = makeDto({
      score: {
        kind: 'hear_number',
        value: 84,
        scaleMax: 100,
        wallLabel: 'Your HearNumber',
        formulaVersion: 'v1',
      },
    })
    const vm = p02.buildViewModel({
      data: { results: hearNumberDto, presentEarlierAudiogram: false },
      testSessionLabel: 'Test Session',
    })
    renderP02OnWall(vm)

    const card = screen.getByTestId('p02-score-card')
    expect(card.textContent).toContain('Your HearNumber')
    expect(card.textContent).toContain('84 / 100')
    expect(card.textContent).not.toContain('Your Speech Access Score')
  })

  it('renders NotReady with zero digits for missing, SPL-only, or malformed data (AC3)', () => {
    const p02 = p02Screen()
    const cases: unknown[] = [
      undefined,
      null,
      { invalid: true },
      {
        results: makeDto({ audiogramAvailable: false, score: null, perEarImpact: [] }),
        presentEarlierAudiogram: false,
      },
      {
        results: makeDto({
          audiogramAvailable: false,
          splWithheld: true,
          score: null,
          perEarImpact: [],
        }),
        presentEarlierAudiogram: false,
      },
    ]
    for (const data of cases) {
      cleanup()
      const input: ScreenInput = { data, testSessionLabel: 'Test Session' }
      expect(p02.readiness(input)).toBe('not_ready')
      const vm = p02.buildViewModel(input)
      expect(vm).toEqual({
        readiness: 'not_ready',
        score: null,
        perEarImpact: [],
        olderResultBanner: null,
        footer: 'Next steps with your provider',
      })
      renderP02OnWall(vm)
      const notReady = screen.getByTestId('p02-unaided-results-not-ready')
      expect(notReady.textContent).toContain('Your hearing test results are being prepared')
      expect(notReady.textContent).toContain('Next steps with your provider')
      expect(notReady.textContent).not.toMatch(/\d/)
    }

    // Invalid viewModel passed straight to Render falls back to NotReady safely
    cleanup()
    renderP02OnWall({ readiness: 'ready', score: null, extra: 'bad' })
    expect(screen.getByTestId('p02-unaided-results-not-ready')).toBeTruthy()
  })
})

describe('QVR-224-AC4: strict 5-key allowlist, nested strictness, and hold/removal wall exclusion (BH224P-1..3)', () => {
  it('outputs exact 5 allowlisted keys matching p02WallViewModelSchema and strips provider/hold fields', () => {
    const p02 = p02Screen()
    const states: ScreenInput[] = [
      { data: { results: makeDto(), presentEarlierAudiogram: false }, testSessionLabel: 'S1' },
      {
        data: {
          results: makeDto({ measuredOnVisitDate: false, measuredDate: '2025-03-14' }),
          presentEarlierAudiogram: true,
        },
        testSessionLabel: 'S2',
      },
      {
        data: {
          results: makeDto({
            perEarImpact: [
              { ear: 'left', severityLabel: null },
              { ear: 'right', severityLabel: 'Mild' },
            ],
          }),
          presentEarlierAudiogram: false,
        },
        testSessionLabel: 'S3',
      },
      { data: null, testSessionLabel: 'S4' },
    ]

    for (const input of states) {
      const vm = p02.buildViewModel(input)
      expect(Object.keys(vm).sort()).toEqual([
        'footer',
        'olderResultBanner',
        'perEarImpact',
        'readiness',
        'score',
      ])
      expect(p02WallViewModelSchema.safeParse(vm).success).toBe(true)

      const msgParsed = providerToWallMessageSchema.safeParse({
        v: 1,
        type: 'render',
        nonce: NONCE,
        seq: 1,
        screenKey: P02_UNAIDED_RESULTS_SCREEN_ID,
        viewModel: vm,
        label: LABEL,
      })
      expect(msgParsed.success).toBe(true)

      const serialized = JSON.stringify(vm)
      for (const forbidden of [
        'providerMeta',
        'pta4DbHl',
        'splWithheld',
        'asymmetryFlag',
        'measureSlug',
        'noahSource',
        'intakeChiefConcern',
        'hasLaterVisitTakenPlace',
        'medicalClearanceReceived',
        'referralHoldCleared',
        'referralRemovedReason',
        'Medical referral hold since',
        'Referral removed: entered in error',
        'Medical clearance received',
      ]) {
        expect(serialized).not.toContain(forbidden)
      }
    }

    // Rendered wall DOM also excludes every hold/removal marker and provider string (BH224P-3)
    renderP02OnWall(p02.buildViewModel(states[0]!))
    const wallRoot = screen.getByTestId('wall-root')
    for (const forbidden of [
      'medicalClearanceReceived',
      'referralHoldCleared',
      'referralRemovedReason',
      'Medical referral hold since',
      'Referral removed: entered in error',
      'Medical clearance received',
      'Asymmetry check not set up yet',
      'No intake concern recorded',
    ]) {
      expect(wallRoot.textContent).not.toContain(forbidden)
    }
  })

  it('rejects nested extra keys in perEarImpact and score and day-of-month banners (BH224P-1, BH224P-2)', () => {
    const p02 = p02Screen()
    const vm = p02.buildViewModel({
      data: { results: makeDto(), presentEarlierAudiogram: false },
      testSessionLabel: 'S1',
    })

    expect(
      p02WallViewModelSchema.safeParse({
        ...vm,
        perEarImpact: [{ ear: 'left', severityLabel: 'Mild', pta4DbHl: 32 }],
      }).success,
    ).toBe(false)

    expect(
      p02WallViewModelSchema.safeParse({
        ...vm,
        score: { ...(vm.score as Record<string, unknown>), target: 80 },
      }).success,
    ).toBe(false)

    expect(
      p02WallViewModelSchema.safeParse({
        ...vm,
        olderResultBanner: 'Results from March 14, 2025',
      }).success,
    ).toBe(false)
  })
})
