import { testApiBase } from '@/__tests__/test-utils'
import BullseyeSimulatorRoute from '@/routes/bullseye/simulator'
import { ApiClientProvider } from '@/providers/ApiClientProvider'
import { ShellSelector } from '@/shells/ShellSelector'
import type {
  ArrowSpeechIndexComputeResponse,
  ArrowSpeechIndexSimulateRequest,
  BullseyeComputeResponse,
  BullseyeSimulateRequest,
} from '@quiver/types'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('@/hooks/useSession', () => ({
  useSessionQuery: () => ({
    data: {
      principal: {
        id: 1,
        slug: 'user-1',
        email: 'a@b.com',
        firstName: 'A',
        lastName: 'B',
        orgId: 10,
        orgSlug: 'platform',
        orgType: 0,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: true,
        homeUserId: 1,
        homeOrgId: 10,
        homeOrgType: 0,
        homeIsAdmin: false,
      },
      impersonation: null,
    },
    isLoading: false,
    isError: false,
  }),
}))

vi.mock('@/hooks/useMyOrgs', () => ({
  useMyOrgsQuery: () => ({ data: { orgs: [] }, isLoading: false, isError: false }),
  useSetActiveOrgMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
}))

vi.mock('@/hooks/useFeatureAccess', () => ({
  useFeatureAccessQuery: () => ({
    data: { features: ['bullseye.simulator'] },
    isLoading: false,
    isError: false,
  }),
}))

type Deferred<T> = { promise: Promise<T>; resolve: (value: T) => void }
type DeferredPair = {
  bullseye: Map<number, Deferred<Response>>
  asi: Map<number, Deferred<Response>>
}
type BullseyeOpts = {
  highTotal: number
  rings?: number
  breakpoints?: number[]
  normalized250?: number
}

const FREQS = [250, 500, 1000, 1500, 2000, 3000, 4000, 6000, 8000]
const REIG_SWITCH = 'Calculate REIG from unaided and aided components'
const COMPONENT_ROWS = [
  'Unaided Input (dB SPL)',
  'Unaided Output (dB SPL)',
  'Aided Input (dB SPL)',
  'Aided Output (dB SPL)',
] as const
const mapFreqs = <T,>(v: T) => Object.fromEntries(FREQS.map((f) => [String(f), v]))
const emptyEar = () => ({ left: mapFreqs(null), right: mapFreqs(null) })

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  const promise = new Promise<T>((res) => void (resolve = res))
  return { promise, resolve }
}

function makeBullseyeResponse(opts: BullseyeOpts): BullseyeComputeResponse {
  const band = (name: string, minHz: number, maxHz: number, over: number, total: number) => ({
    name,
    minHz,
    maxHz,
    over,
    under: total - over,
    total,
    selectedError: 'under' as const,
  })
  const measKeys = [
    'audiogram',
    'targetRem',
    'actualRem',
    'reugGain',
    'reagGain',
    'reurSpl',
    'rearSpl',
  ]
  const measurements = Object.fromEntries(
    measKeys.map((k) => [k, emptyEar()]),
  ) as BullseyeComputeResponse['measurements']
  const perFrequency = Object.fromEntries(
    FREQS.map((f) => [
      String(f),
      {
        normalizedWeight: f === 250 ? (opts.normalized250 ?? 0.033) : 0.1,
        left: { diff: -2, absError: 2, wtError: 0.2, sign: 'under' as const },
        right: { diff: -1, absError: 1, wtError: 0.1, sign: 'under' as const },
      },
    ]),
  )
  return {
    inputLevelDbSpl: 65,
    targetRemUnit: 'gain',
    frequencies: FREQS,
    measurements,
    perFrequency,
    bands: {
      low: band('Low Frequency', 250, 750, 0, 1.0),
      mid: band('Medium Frequency', 1000, 2000, 0, 2.0),
      high: band('High Frequency', 3000, 8000, 1.0, opts.highTotal),
    },
    highlight: { bandId: 'high', sign: 'under', ring: 1, totalError: opts.highTotal },
    chart: { rings: opts.rings ?? 3, breakpoints: opts.breakpoints ?? [5, 10, 15] },
  }
}

function makeAsiResponse(unaidedPercent: number): ArrowSpeechIndexComputeResponse {
  const src = { left: mapFreqs('missing' as const), right: mapFreqs('missing' as const) }
  const ear = (percent: number) => ({ percent, strictSiiPercent: null, coverage: 1, bands: [] })
  const cond = (key: 'unaided' | 'aidedToTarget' | 'actualAided', label: string, pct: number) => ({
    key,
    label,
    available: true,
    dataNeededReason: null,
    perEar: { left: ear(11), right: ear(12) },
    binaural: { percent: pct, strictSiiPercent: null, coverage: 1 },
  })
  return {
    procedure: {
      standard: 'ANSI S3.5-1997 (R2007)',
      bandProcedure: 'one-third-octave',
      speechLevel: 'normal',
      frequenciesHz: FREQS,
      strictBandProcedure: 'octave',
      strictFrequenciesHz: [250, 500, 1000, 2000, 4000, 8000],
    },
    issues: [],
    canCompute: true,
    hasAudiogram: true,
    hasRemData: true,
    inputLevelDbSpl: 65,
    frequencies: FREQS,
    measurements: { audiogram: emptyEar(), targetRem: emptyEar(), actualRem: emptyEar() },
    measurementSources: { audiogram: src, targetRem: src, actualRem: src },
    conditions: {
      unaided: cond('unaided', 'Unaided', unaidedPercent),
      aidedToTarget: cond('aidedToTarget', 'Aided to target', 82),
      actualAided: cond('actualAided', 'Actual aided', 74),
    },
  }
}

const problemJson = (status: number, title: string, detail?: string): Response =>
  HttpResponse.json(
    { type: 'about:blank', title, detail, status },
    { status, headers: { 'content-type': 'application/problem+json' } },
  )

const LocationProbe = () => <span data-testid="location-pathname">{useLocation().pathname}</span>
const server = setupServer()
beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => server.resetHandlers())
afterAll(() => server.close())

function renderSimulator() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  })
  return render(
    <ApiClientProvider baseUrl={testApiBase}>
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/bullseye/simulator']}>
          <LocationProbe />
          <Routes>
            <Route element={<ShellSelector />}>
              <Route path="/bullseye/simulator" element={<BullseyeSimulatorRoute />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>
    </ApiClientProvider>,
  )
}

function getRowInputs(labelText: string): HTMLInputElement[] {
  const rows = Array.from(document.querySelectorAll('tbody tr')) as HTMLTableRowElement[]
  return rows
    .filter((tr) =>
      Array.from(tr.querySelectorAll('td')).some((td) => td.textContent?.trim() === labelText),
    )
    .flatMap((tr) => Array.from(within(tr).queryAllByRole('spinbutton')) as HTMLInputElement[])
}

const getPanelNodes = () => ({
  charts: screen.getByText('Bullseye').closest('[data-slot="card"]')?.parentElement ?? null,
  asi: screen.getByRole('heading', { name: 'Arrow Speech Index' }).closest('section'),
  calcs: screen.getByText('Band summaries').closest('[data-slot="card-content"]'),
})

function deferredHandler(firstPayload: () => unknown, store: Map<number, Deferred<Response>>) {
  let count = 0
  return () => {
    if (++count === 1) return HttpResponse.json(firstPayload() as never)
    const d = createDeferred<Response>()
    store.set(count, d)
    return d.promise
  }
}

async function renderWithDeferred(initialTotal: number, initialAsi: number): Promise<DeferredPair> {
  const pair: DeferredPair = { bullseye: new Map(), asi: new Map() }
  const bFirst = () => makeBullseyeResponse({ highTotal: initialTotal })
  const aFirst = () => makeAsiResponse(initialAsi)
  server.use(
    http.post(`${testApiBase}/api/bullseye/simulate`, deferredHandler(bFirst, pair.bullseye)),
    http.post(`${testApiBase}/api/arrow-speech-index/simulate`, deferredHandler(aFirst, pair.asi)),
  )
  renderSimulator()
  await screen.findByText(initialTotal.toFixed(1))
  expect((await screen.findAllByText(String(initialAsi))).length).toBeGreaterThan(0)
  return pair
}

const waitForPair = (d: DeferredPair, n: number) =>
  waitFor(() => expect(d.bullseye.has(n) && d.asi.has(n)).toBe(true))
const resolvePair = (d: DeferredPair, n: number, bRes: Response, aRes: Response) => {
  d.bullseye.get(n)!.resolve(bRes)
  d.asi.get(n)!.resolve(aRes)
}
const resolvePairOk = (d: DeferredPair, n: number, b: BullseyeOpts, asi: number) =>
  resolvePair(
    d,
    n,
    HttpResponse.json(makeBullseyeResponse(b)),
    HttpResponse.json(makeAsiResponse(asi)),
  )

function assertRowStep(label: string, expectedStep: string | null, minCount = 18) {
  const inputs = getRowInputs(label)
  expect(inputs.length).toBeGreaterThanOrEqual(minCount)
  if (minCount === 18) expect(inputs).toHaveLength(18)
  for (const input of inputs) {
    if (expectedStep === null) expect(input).not.toHaveAttribute('step')
    else expect(input).toHaveAttribute('step', expectedStep)
  }
  return inputs
}

function assertNoMinMax(labels: readonly string[]) {
  for (const label of labels) {
    for (const input of getRowInputs(label)) {
      expect(input).not.toHaveAttribute('min')
      expect(input).not.toHaveAttribute('max')
    }
  }
}

function assertDirectModeSteps() {
  const audiogram = assertRowStep('Audiogram (dB HL)', '5')
  for (const sample of [audiogram[0]!, audiogram[9]!]) {
    const start = Number(sample.value)
    sample.stepUp()
    expect(Number(sample.value)).toBe(start + 5)
    sample.stepDown()
    expect(Number(sample.value)).toBe(start)
  }
  assertRowStep('Target Gain (dB)', null)
  assertRowStep('Actual REIG (dB)', null)
  assertRowStep('Frequency weight', '0.01', 9)
}

async function verifyInPlaceUpdate(
  d: DeferredPair,
  panels: ReturnType<typeof getPanelNodes>,
  n: number,
  b: BullseyeOpts,
  asi: number,
) {
  await waitForPair(d, n)
  expect(screen.getByText('Computing…')).toBeInTheDocument()
  expect(panels.charts!.isConnected && panels.asi!.isConnected && panels.calcs!.isConnected).toBe(
    true,
  )
  expect(getPanelNodes()).toEqual(panels)
  expect(panels.charts).toHaveClass('opacity-60')
  expect(panels.calcs).toHaveClass('opacity-60')
  expect(panels.asi!.querySelector('.opacity-60')).not.toBeNull()
  expect(screen.getByTestId('location-pathname')).toHaveTextContent('/bullseye/simulator')

  resolvePairOk(d, n, b, asi)
  await screen.findByText(b.highTotal.toFixed(1))
  expect((await screen.findAllByText(String(asi))).length).toBeGreaterThan(0)
  await waitFor(() => expect(screen.queryByText('Computing…')).not.toBeInTheDocument())
  expect(getPanelNodes()).toEqual(panels)
  expect(screen.getByTestId('location-pathname')).toHaveTextContent('/bullseye/simulator')
}

const clickSwitch = (name: string) => fireEvent.click(screen.getByRole('switch', { name }))

describe('Bullseye Simulator behavior (QVR-293)', () => {
  beforeEach(() => {
    const ok = (body: Record<string, unknown>) => () => HttpResponse.json(body)
    server.use(
      http.get(`${testApiBase}/api/ops-scope/practices`, ok({ practices: [] })),
      http.get(`${testApiBase}/api/me/assistant-grant`, ok({ active: false, expiresAt: null })),
      http.get(
        `${testApiBase}/api/bullseye/defaults`,
        ok({ chart: { rings: 3, breakpoints: [5, 10, 15] } }),
      ),
    )
  })

  it('QVR-293-AC1: keeps charts, ASI, and calculations panels mounted across all recompute triggers', async () => {
    const d = await renderWithDeferred(11.1, 41)
    const panels = getPanelNodes()

    fireEvent.change(getRowInputs('Audiogram (dB HL)')[0]!, { target: { value: '20' } })
    await verifyInPlaceUpdate(d, panels, 2, { highTotal: 22.2 }, 52)

    fireEvent.change(getRowInputs('Frequency weight')[0]!, { target: { value: '4.5' } })
    await verifyInPlaceUpdate(d, panels, 3, { highTotal: 33.3, normalized250: 0.045 }, 53)
    expect(screen.getByText('0.045')).toBeInTheDocument()

    clickSwitch(REIG_SWITCH)
    await verifyInPlaceUpdate(d, panels, 4, { highTotal: 44.4 }, 54)

    fireEvent.click(screen.getByRole('button', { name: /Configure/i }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change((within(dialog).getAllByRole('spinbutton') as HTMLInputElement[])[1]!, {
      target: { value: '4' },
    })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }))
    const nextCfg = { highTotal: 55.5, rings: 3, breakpoints: [4, 10, 15] }
    await verifyInPlaceUpdate(d, panels, 5, nextCfg, 55)
    expect(screen.getByText(/3 rings · breakpoints 4, 10, 15 dB/i)).toBeInTheDocument()
  })

  it('QVR-293-AC2: preserves focus, input node identity, scroll position, and sibling values', async () => {
    const d = await renderWithDeferred(12.5, 45)
    const { charts, asi } = getPanelNodes()
    const [editedInput, siblingInput] = getRowInputs('Audiogram (dB HL)')
    const targetInput = getRowInputs('Target Gain (dB)')[0]!
    const [siblingBefore, targetBefore] = [siblingInput!.value, targetInput.value]
    document.documentElement.scrollTop = 240

    editedInput!.focus()
    fireEvent.change(editedInput!, { target: { value: '35' } })
    await screen.findByText('Computing…')
    expect(charts!.isConnected && asi!.isConnected && editedInput!.isConnected).toBe(true)
    expect(document.activeElement).toBe(editedInput)
    expect([editedInput!.value, siblingInput!.value, targetInput.value]).toEqual([
      '35',
      siblingBefore,
      targetBefore,
    ])
    expect(document.documentElement.scrollTop).toBe(240)

    resolvePairOk(d, 2, { highTotal: 18.5 }, 49)
    await screen.findByText('18.5')
    await waitFor(() => expect(screen.queryByText('Computing…')).not.toBeInTheDocument())
    expect(editedInput!.isConnected && document.activeElement === editedInput).toBe(true)
    expect([siblingInput!.value, targetInput.value]).toEqual([siblingBefore, targetBefore])
    expect(document.documentElement.scrollTop).toBe(240)
  })

  it('QVR-293-AC3 (out-of-order): ignores slower stale success and stale error responses', async () => {
    const d = await renderWithDeferred(10.1, 40)
    const input = getRowInputs('Audiogram (dB HL)')[0]!
    const fireTwo = async (v1: string, n1: number, v2: string, n2: number) => {
      fireEvent.change(input, { target: { value: v1 } })
      await waitForPair(d, n1)
      fireEvent.change(input, { target: { value: v2 } })
      await waitForPair(d, n2)
    }

    await fireTwo('25', 2, '30', 3)
    resolvePairOk(d, 3, { highTotal: 30.3 }, 63)
    await screen.findByText('30.3')
    expect((await screen.findAllByText('63')).length).toBeGreaterThan(0)
    resolvePairOk(d, 2, { highTotal: 20.2 }, 22)
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('30.3')).toBeInTheDocument()
    expect(screen.queryByText('20.2')).not.toBeInTheDocument()
    expect(screen.getAllByText('63').length).toBeGreaterThan(0)
    expect(screen.queryByText('22')).not.toBeInTheDocument()

    await fireTwo('35', 4, '40', 5)
    resolvePairOk(d, 5, { highTotal: 50.5 }, 75)
    await screen.findByText('50.5')
    expect((await screen.findAllByText('75')).length).toBeGreaterThan(0)
    resolvePair(d, 4, problemJson(500, 'Stale error'), problemJson(500, 'Stale ASI error'))
    await new Promise((r) => setTimeout(r, 20))
    expect(screen.getByText('50.5')).toBeInTheDocument()
    expect(screen.getAllByText('75').length).toBeGreaterThan(0)
    expect(screen.queryByText('Unable to compute Arrow Speech Index')).not.toBeInTheDocument()
  })

  it('QVR-293-AC3 (failure): clears Bullseye panels and shows ASI error alert on latest failure', async () => {
    const d = await renderWithDeferred(50.5, 75)
    fireEvent.change(getRowInputs('Audiogram (dB HL)')[0]!, { target: { value: '45' } })
    await waitForPair(d, 2)
    expect(screen.getByText('50.5')).toBeInTheDocument()
    expect(screen.getAllByText('75').length).toBeGreaterThan(0)

    resolvePair(
      d,
      2,
      problemJson(422, 'Unable to simulate bullseye', 'Missing.'),
      problemJson(500, 'ASI failed', 'Simulated ASI error detail.'),
    )
    await waitFor(() => expect(screen.queryByText('Band summaries')).not.toBeInTheDocument())
    expect(screen.queryByText('50.5')).not.toBeInTheDocument()
    expect(
      screen.getByText('Enter REIG measurements to explore fitting accuracy.'),
    ).toBeInTheDocument()
    expect(screen.getByText('Unable to compute Arrow Speech Index')).toBeInTheDocument()
    expect(screen.getByText('Simulated ASI error detail.')).toBeInTheDocument()
    expect(screen.queryByText('75')).not.toBeInTheDocument()
  })

  it('QVR-293-AC4 & QVR-293-AC5: steps Audiogram (dB HL) by 5 in both layouts and preserves other rows', async () => {
    await renderWithDeferred(14.0, 50)
    assertDirectModeSteps()
    clickSwitch('Show separate Right and Left tables')
    assertDirectModeSteps()

    clickSwitch(REIG_SWITCH)
    assertRowStep('Audiogram (dB HL)', '5')
    for (const label of ['Target Gain (dB)', ...COMPONENT_ROWS]) assertRowStep(label, null)
    assertRowStep('Frequency weight', '0.01', 9)
  })

  it('QVR-293-AC6 & QVR-293-AC7: keeps typed values and empty=null with no min/max clamping', async () => {
    const bullseyeBodies: BullseyeSimulateRequest[] = []
    const asiBodies: ArrowSpeechIndexSimulateRequest[] = []
    server.use(
      http.post(`${testApiBase}/api/bullseye/simulate`, async ({ request }) => {
        bullseyeBodies.push((await request.json()) as BullseyeSimulateRequest)
        return HttpResponse.json(makeBullseyeResponse({ highTotal: 15.0 }))
      }),
      http.post(`${testApiBase}/api/arrow-speech-index/simulate`, async ({ request }) => {
        asiBodies.push((await request.json()) as ArrowSpeechIndexSimulateRequest)
        return HttpResponse.json(makeAsiResponse(55))
      }),
    )
    renderSimulator()
    await screen.findByText('15.0')

    assertNoMinMax(['Audiogram (dB HL)', 'Target Gain (dB)', 'Actual REIG (dB)'])
    const [right250, right500, right1000] = getRowInputs('Audiogram (dB HL)')
    fireEvent.change(right250!, { target: { value: '23' } })
    fireEvent.change(right500!, { target: { value: '-10' } })
    fireEvent.change(right1000!, { target: { value: '135' } })
    expect([right250!.value, right500!.value, right1000!.value]).toEqual(['23', '-10', '135'])

    await waitFor(() => expect(bullseyeBodies.length >= 2 && asiBodies.length >= 2).toBe(true))
    for (const body of [bullseyeBodies.at(-1)!, asiBodies.at(-1)!]) {
      expect(body.measurements.audiogram.right['250']).toBe(23)
      expect(body.measurements.audiogram.right['500']).toBe(-10)
      expect(body.measurements.audiogram.right['1000']).toBe(135)
    }

    const beforeClear = bullseyeBodies.length
    fireEvent.change(right250!, { target: { value: '' } })
    expect(right250!.value).toBe('')
    await waitFor(() =>
      expect(bullseyeBodies.length > beforeClear && asiBodies.length > beforeClear).toBe(true),
    )
    expect(bullseyeBodies.at(-1)!.measurements.audiogram.right['250']).toBeNull()
    expect(asiBodies.at(-1)!.measurements.audiogram.right['250']).toBeNull()

    clickSwitch(REIG_SWITCH)
    assertNoMinMax(COMPONENT_ROWS)

    fireEvent.click(screen.getByRole('button', { name: /Configure/i }))
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByLabelText(/Rings/i)).toHaveAttribute('min', '1')
    expect(within(dialog).getByLabelText(/Rings/i)).toHaveAttribute('max', '10')
  })
})
