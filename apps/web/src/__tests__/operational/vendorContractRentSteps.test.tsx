import { LocationSummaryCard } from '@/components/operational/LocationSummaryCard'
import { OperatingUnitSummaryCard } from '@/components/operational/OperatingUnitSummaryCard'
import { OpsMetricStrip } from '@/components/operational/OpsMetricStrip'
import { PracticeSummaryCard } from '@/components/operational/PracticeSummaryCard'
import { VendorContractDetailSheet } from '@/components/operational/VendorContractDetailSheet'
import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  draftsFromContract,
  rentStepsForSubmit,
} from '@/components/operational/vendorContractRentStepDrafts'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { renderWithProviders, testApiBase } from '@/__tests__/test-utils'
import type { LocationResponse, VendorContractResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { setupServer } from 'msw/node'
import { toast } from 'sonner'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'

vi.mock('sonner', () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

const NOW = new Date('2026-06-15T12:00:00.000Z')

function contract(
  partial: Partial<VendorContractResponse> & Pick<VendorContractResponse, 'slug'>,
): VendorContractResponse {
  return {
    id: 1,
    orgId: 10,
    ownerOrgSlug: 'hub',
    ownerName: 'Hub',
    scope: 'practice',
    locationSlug: null,
    vendorSlug: partial.slug,
    vendorName: partial.slug,
    vendorDeactivated: false,
    contactName: null,
    contactTitle: null,
    contactDeactivated: false,
    contractType: 'rent',
    contractTypeUnknown: null,
    insuranceType: null,
    insuranceTypeUnknown: null,
    description: null,
    amountCents: '100000',
    billingFrequency: 'monthly',
    startDate: null,
    endDate: null,
    renewalDate: null,
    autoRenew: false,
    cancellationNoticeDays: null,
    accountNumber: null,
    contactSlug: null,
    portalUrl: null,
    status: null,
    notes: null,
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
    documentCount: 0,
    hasPendingDocument: false,
    deactivatedAt: null,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-01-01T00:00:00.000Z',
    steps: [],
    ...partial,
  }
}

let patches: Record<string, unknown>[] = []
let patchStatus = 200
let patchDetail = ''

const september = contract({
  id: 1,
  slug: 'september',
  steps: [{ slug: 's1', effectiveDate: '2026-09-01', amountCents: '110000', note: null }],
})
const january = contract({
  id: 2,
  slug: 'january',
  steps: [{ slug: 's2', effectiveDate: '2027-01-15', amountCents: '120000', note: null }],
})
const blank = contract({ id: 3, slug: 'blank' })

const server = setupServer(
  http.get(`${testApiBase}/auth/session`, () =>
    HttpResponse.json({
      principal: {
        id: 1,
        slug: 'u',
        email: 'u@example.com',
        firstName: 'T',
        lastName: 'U',
        orgId: 1,
        orgSlug: 'hub',
        orgType: 2,
        isAdmin: true,
        isProvider: false,
        cognitoSub: null,
        canAccessPhi: false,
        homeUserId: 1,
        homeOrgId: 1,
        homeOrgType: 2,
        homeIsAdmin: true,
        operationalScopeOrgCount: 1,
      },
      impersonation: null,
    }),
  ),
  http.get(`${testApiBase}/api/vendor-contracts`, () =>
    HttpResponse.json([january, blank, september]),
  ),
  http.get(`${testApiBase}/api/vendors`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/locations`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/operating-units`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/location-tags`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/contacts`, () => HttpResponse.json([])),
  http.get(`${testApiBase}/api/ops-scope/assignable-master-data`, () =>
    HttpResponse.json({
      ownerOrgSlug: 'hub',
      ownerName: 'Hub',
      vendors: [],
      contacts: [],
      canCreateInline: true,
    }),
  ),
  http.get(`${testApiBase}/api/org-profile/assignable-contacts`, () =>
    HttpResponse.json({ ownerOrgSlug: 'hub', ownerName: 'Hub', contacts: [] }),
  ),
  http.get(`${testApiBase}/api/documents`, () => HttpResponse.json([])),
  http.patch(`${testApiBase}/api/vendor-contracts/:slug`, async ({ request }) => {
    patches.push((await request.json()) as Record<string, unknown>)
    if (patchStatus !== 200) {
      return new HttpResponse(
        JSON.stringify({
          type: '/problems/bad-request',
          title: 'Invalid request',
          status: patchStatus,
          detail: patchDetail,
        }),
        { status: patchStatus, headers: { 'content-type': 'application/problem+json' } },
      )
    }
    return HttpResponse.json({ slug: 'saved' })
  }),
  http.get(`${testApiBase}/api/ops-scope/practices`, () =>
    HttpResponse.json({
      practices: [{ orgSlug: 'hub', name: 'Hub', orgType: 2 }],
      selfOrgId: 1,
      selfOrgSlug: 'hub',
      selfName: 'Hub',
      canOwnNetworkScope: false,
      operationalScopeOrgCount: 1,
    }),
  ),
)

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
afterEach(() => {
  server.resetHandlers()
  patches = []
  patchStatus = 200
  patchDetail = ''
  vi.mocked(toast.error).mockClear()
})
afterAll(() => server.close())

function dateCells(): string[] {
  return screen
    .getAllByRole('row')
    .slice(1)
    .map((row) => within(row).getAllByRole('cell')[6]?.textContent ?? '')
}

describe('VendorContractList next rent step', () => {
  it('QVR-200-AC20 sorts the plain date after Auto-renew and hides Owner in a practice context', async () => {
    const user = userEvent.setup()
    renderWithProviders(<VendorContractList now={NOW} />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })
    expect(
      await screen.findByRole('button', { name: 'Sort Next rent step ascending' }),
    ).toBeInTheDocument()
    const headers = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? '')
      .filter((label) => label.startsWith('Sort '))
      .map((label) => label.replace(/^Sort /, '').replace(/ (ascending|descending)$/, ''))
    expect(headers).toEqual([
      'Type',
      'Description',
      'Vendor',
      'End date',
      'Renewal date',
      'Auto-renew',
      'Next rent step',
      'Owner',
      'Scope',
      'Status',
      'Active',
      'Doc',
    ])
    expect(screen.getByText('Actions')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Sort Next rent step ascending' }))
    expect(dateCells()).toEqual(['2026-09-01', '2027-01-15', ''])
    await user.click(screen.getByRole('button', { name: 'Sort Next rent step descending' }))
    expect(dateCells()).toEqual(['2027-01-15', '2026-09-01', ''])
    expect(screen.queryByText('Due')).toBeNull()
    expect(screen.queryByText('Overdue')).toBeNull()
    await user.click(screen.getByRole('button', { name: 'Columns' }))
    expect(
      await screen.findByRole('menuitemcheckbox', { name: 'Next rent step' }),
    ).toBeInTheDocument()
  })

  it('QVR-200-AC15 shows the next step as the raw date', async () => {
    renderWithProviders(<VendorContractList now={NOW} />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })
    expect(await screen.findByRole('cell', { name: '2026-09-01' })).toBeInTheDocument()
    expect(screen.queryByText(/Due/)).toBeNull()
    expect(screen.queryByText(/Overdue/)).toBeNull()
  })

  it('QVR-200-AC20 hides Owner when the list is already inside a practice', async () => {
    renderWithProviders(<VendorContractList now={NOW} context={{ practiceSlug: 'hub' }} />, {
      initialEntries: ['/operational/contracts'],
      path: '/operational/contracts',
    })
    expect(
      await screen.findByRole('button', { name: 'Sort Next rent step ascending' }),
    ).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Sort Owner ascending' })).toBeNull()
  })
})

const BEFORE = new Date('2026-12-15T12:00:00.000Z')
const AFTER = new Date('2027-06-15T12:00:00.000Z')

function rentContract(partial: Partial<VendorContractResponse> = {}): VendorContractResponse {
  return contract({
    slug: 'lease',
    vendorSlug: 'lease-co',
    vendorName: 'Lease Co',
    ownerOrgSlug: 'hub',
    amountCents: '100000',
    billingFrequency: 'monthly',
    renewalDate: '2027-09-01',
    autoRenew: true,
    steps: [
      { slug: 'jan27', effectiveDate: '2027-01-01', amountCents: '120000', note: null },
      { slug: 'jan28', effectiveDate: '2028-01-01', amountCents: '130000', note: null },
    ],
    ...partial,
  })
}

describe('VendorContract rent facts', () => {
  it('QVR-200-AC1 shows base and current rent on the sheet and the form', async () => {
    const lease = rentContract()
    const before = renderWithProviders(
      <VendorContractDetailSheet
        contract={lease}
        open
        onOpenChange={() => {}}
        onEdit={() => {}}
        now={BEFORE}
      />,
    )
    expect(await screen.findByText('Base rent')).toBeInTheDocument()
    expect(screen.getByText('Current rent')).toBeInTheDocument()
    expect(screen.getAllByText('$1,000.00').length).toBeGreaterThan(0)
    expect(screen.getByText(/base rent/)).toBeInTheDocument()
    expect(screen.getByText('2027-09-01')).toBeInTheDocument()
    expect(screen.getByText('Yes')).toBeInTheDocument()
    before.unmount()
    const after = renderWithProviders(
      <VendorContractDetailSheet
        contract={lease}
        open
        onOpenChange={() => {}}
        onEdit={() => {}}
        now={AFTER}
      />,
    )
    expect(screen.getAllByText(/\$1,200\.00/).length).toBeGreaterThan(0)
    expect(screen.getByText(/since 2027-01-01/)).toBeInTheDocument()
    expect(screen.queryByText('$2,200.00')).toBeNull()
    after.unmount()
    renderWithProviders(
      <VendorContractDetailSheet
        contract={rentContract({ steps: [] })}
        open
        onOpenChange={() => {}}
        onEdit={() => {}}
        now={AFTER}
      />,
    )
    expect(await screen.findByText('Amount')).toBeInTheDocument()
    expect(screen.queryByText('Current rent')).toBeNull()
  })

  it('QVR-200-AC1 labels the form amount Base rent and shows current rent', async () => {
    renderWithProviders(
      <VendorContractForm open onOpenChange={() => {}} contract={rentContract()} now={BEFORE} />,
    )
    expect(await screen.findByText('Base rent')).toBeInTheDocument()
    expect(screen.getByText(/Current rent/)).toBeInTheDocument()
    expect(screen.getByText(/base rent/)).toBeInTheDocument()
    expect(screen.getByDisplayValue('2027-09-01')).toBeInTheDocument()
  })

  it('QVR-200-AC1 shows the January step as current rent after it starts', () => {
    renderWithProviders(
      <VendorContractForm open onOpenChange={() => {}} contract={rentContract()} now={AFTER} />,
    )
    expect(screen.getByText(/Current rent/)).toBeInTheDocument()
    expect(screen.getByText(/\$1,200\.00/)).toBeInTheDocument()
    expect(screen.getByText(/since 2027-01-01/)).toBeInTheDocument()
    expect(screen.queryByText('$2,200.00')).toBeNull()
  })

  it('QVR-200 form save sends the effective date it loaded', () => {
    const loaded = draftsFromContract(rentContract())
    expect(rentStepsForSubmit(loaded.steps, loaded.loaded)).toEqual({
      ok: true,
      steps: [
        expect.objectContaining({ slug: 'jan27', effectiveDate: '2027-01-01' }),
        expect.objectContaining({ slug: 'jan28', effectiveDate: '2028-01-01' }),
      ],
    })
  })

  it('QVR-200-AC21 keeps the editor and the steps when the type or frequency changes', async () => {
    const user = userEvent.setup()
    renderWithProviders(
      <VendorContractForm open onOpenChange={() => {}} contract={rentContract()} now={BEFORE} />,
    )
    await user.click(await screen.findByRole('combobox', { name: 'Contract type' }))
    await user.click(await screen.findByRole('option', { name: 'Utilities' }))
    expect(
      screen.getByText("Remove the rent steps before changing this contract's type"),
    ).toBeInTheDocument()
    expect(screen.getByText('Rent steps')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toHaveLength(1))
    expect(patches[0]).toMatchObject({
      contractType: 'utilities',
      steps: [
        expect.objectContaining({ slug: 'jan27', effectiveDate: '2027-01-01' }),
        expect.objectContaining({ slug: 'jan28' }),
      ],
    })

    await user.click(screen.getByRole('combobox', { name: 'Contract type' }))
    await user.click(await screen.findByRole('option', { name: 'Rent / Lease' }))
    await user.click(screen.getByRole('combobox', { name: 'Billing frequency' }))
    await user.click(await screen.findByRole('option', { name: 'Annual' }))
    expect(
      screen.getByText(
        "Remove the rent steps before changing this contract's billing frequency or amount",
      ),
    ).toBeInTheDocument()
    expect(screen.getByText('Rent steps')).toBeInTheDocument()

    await user.click(screen.getAllByRole('button', { name: 'Remove' })[0]!)
    await user.click(screen.getAllByRole('button', { name: 'Remove' })[0]!)
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(patches).toHaveLength(2))
    expect(patches[1]).toMatchObject({ steps: [] })
  })

  it('QVR-200 shows an API detail only for a 400', async () => {
    const user = userEvent.setup()
    patchStatus = 400
    patchDetail = 'Two active rent steps cannot share an effective date.'
    renderWithProviders(
      <VendorContractForm open onOpenChange={() => {}} contract={rentContract()} now={BEFORE} />,
    )
    await user.click(await screen.findByRole('button', { name: 'Save changes' }))
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Two active rent steps cannot share an effective date.',
      ),
    )
    patchStatus = 403
    patchDetail =
      'Full access to the target practice is required to create or update operational records there'
    vi.mocked(toast.error).mockClear()
    await user.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Could not update contract.'))
  })
})

describe('operational spend surfaces', () => {
  it('QVR-200-AC19 renders the stepped run-rate on every summary', () => {
    const stepped = rentContract({
      slug: 'stepped',
      steps: [{ slug: 'dec', effectiveDate: '2026-12-15', amountCents: '120000', note: null }],
    })
    const plain = rentContract({ slug: 'plain', steps: [] })
    const signals = buildOpsSignals(
      { locations: [], contracts: [stepped, plain], licenses: [], equipment: [] },
      {},
      NOW,
    )
    expect(signals.annualSpendCents).toBe(2519671)
    const location = {
      slug: 'site',
      name: 'Site',
      ownerOrgSlug: 'hub',
      ownerName: 'Hub',
      city: null,
      state: null,
      operationalStatus: null,
      tenure: null,
      squareFootage: null,
      treatmentRoomCount: null,
    } as LocationResponse
    renderWithProviders(
      <>
        <OpsMetricStrip signals={signals} />
        <PracticeSummaryCard name="Hub" orgSlug="hub" signals={signals} states={[]} />
        <OperatingUnitSummaryCard
          name="Unit"
          slug="unit"
          ownerName="Hub"
          ownerOrgSlug="hub"
          code={null}
          signals={signals}
        />
        <LocationSummaryCard location={location} signals={signals} />
      </>,
    )
    expect(screen.getAllByText('$25k')).toHaveLength(4)
    expect(screen.queryByText('$24k')).toBeNull()
  })
})
