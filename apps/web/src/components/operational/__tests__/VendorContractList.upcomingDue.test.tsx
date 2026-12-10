import { testApiBase } from '@/__tests__/test-utils'
import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  expectedUtcShortDate,
  PINNED_NOW,
  practiceSessionResult,
} from '@/components/operational/__tests__/equipmentTestFixtures'
import {
  createUpcomingDueTestServer,
  getCellInColumn,
  getHeaderLabels,
  getRowByText,
  makeContract,
  renderAtRoute,
} from '@/components/operational/__tests__/upcomingDueTestFixtures'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(() => 'Practice Org'),
}))

vi.mock('@/hooks/useSession', () => ({ useSessionQuery: () => mockSessionQuery() }))
vi.mock('@/hooks/useActiveOrgName', () => ({ useActiveOrgName: () => mockActiveOrgName() }))

const server = createUpcomingDueTestServer()

beforeAll(() => server.listen({ onUnhandledRequest: 'error' }))
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(PINNED_NOW)
  mockSessionQuery.mockReturnValue(practiceSessionResult)
})
afterEach(() => {
  vi.useRealTimers()
  server.resetHandlers()
})
afterAll(() => server.close())

function orderedVendors(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => getCellInColumn(table, r, 'Vendor').textContent ?? '')
}

describe('VendorContractList Upcoming due date column', () => {
  it('shows Upcoming due date in R16 order, formats UTC short date, keeps raw dates, and toggles in Columns menu (QVR-295-AC1)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            id: 1,
            slug: 'c-1',
            vendorName: 'Alpha Lease Co',
            endDate: '2026-06-25',
            renewalDate: '2026-07-05',
          }),
        ]),
      ),
    )

    renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('Alpha Lease Co')).toBeInTheDocument())

    expect(getHeaderLabels(table)).toEqual([
      'Type',
      'Description',
      'Vendor',
      'End date',
      'Renewal date',
      'Auto-renew',
      'Upcoming due date',
      'Owner',
      'Scope',
      'Status',
      'Active',
      'Doc',
      'Actions',
    ])

    const row = getRowByText(table, 'Alpha Lease Co')
    expect(getCellInColumn(table, row, 'End date')).toHaveTextContent('2026-06-25')
    expect(getCellInColumn(table, row, 'Renewal date')).toHaveTextContent('2026-07-05')
    const dueCell = getCellInColumn(table, row, 'Upcoming due date')
    expect(dueCell).toHaveTextContent(expectedUtcShortDate('2026-06-25'))
    expect(dueCell).toHaveTextContent('End date')

    await user.click(screen.getByRole('button', { name: 'Columns' }))
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Upcoming due date' })
    expect(item).toHaveAttribute('aria-checked', 'true')
    await user.click(item)
    await waitFor(() => expect(getHeaderLabels(table)).not.toContain('Upcoming due date'))
  })

  it('derives contract date and label across R3 rules, ties, 0 notice days, auto-renew neutrality, stale renewal, and expired status (QVR-295-AC2)', async () => {
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            id: 1,
            slug: 'c-notice',
            vendorName: 'V-Notice',
            endDate: '2026-08-01',
            cancellationNoticeDays: 60,
            renewalDate: '2026-07-01',
          }),
          makeContract({
            id: 2,
            slug: 'c-renewal',
            vendorName: 'V-Renewal',
            endDate: '2026-10-01',
            cancellationNoticeDays: 30,
            renewalDate: '2026-07-01',
          }),
          makeContract({ id: 3, slug: 'c-end', vendorName: 'V-End', endDate: '2026-07-01' }),
          makeContract({
            id: 4,
            slug: 'c-ren-after-end',
            vendorName: 'V-RenAfterEnd',
            endDate: '2026-07-01',
            renewalDate: '2026-09-01',
          }),
          makeContract({
            id: 5,
            slug: 'c-zero-notice',
            vendorName: 'V-ZeroNotice',
            endDate: '2026-07-01',
            cancellationNoticeDays: 0,
          }),
          makeContract({
            id: 6,
            slug: 'c-no-end-ren',
            vendorName: 'V-NoEndRen',
            endDate: null,
            cancellationNoticeDays: 30,
            renewalDate: '2026-07-10',
          }),
          makeContract({
            id: 7,
            slug: 'c-no-end-blank',
            vendorName: 'V-NoEndBlank',
            endDate: null,
            cancellationNoticeDays: 30,
            renewalDate: null,
          }),
          makeContract({
            id: 8,
            slug: 'c-tie-nr',
            vendorName: 'V-TieNR',
            endDate: '2026-08-01',
            cancellationNoticeDays: 31,
            renewalDate: '2026-07-01',
          }),
          makeContract({
            id: 9,
            slug: 'c-tie-re',
            vendorName: 'V-TieRE',
            endDate: '2026-07-01',
            renewalDate: '2026-07-01',
          }),
          makeContract({
            id: 10,
            slug: 'c-auto-true',
            vendorName: 'V-AutoTrue',
            endDate: '2026-08-15',
            autoRenew: true,
          }),
          makeContract({
            id: 11,
            slug: 'c-auto-false',
            vendorName: 'V-AutoFalse',
            endDate: '2026-08-15',
            autoRenew: false,
          }),
          makeContract({
            id: 12,
            slug: 'c-stale-ren',
            vendorName: 'V-StaleRen',
            endDate: '2026-12-01',
            renewalDate: '2026-06-01',
          }),
          makeContract({
            id: 13,
            slug: 'c-expired-future',
            vendorName: 'V-ExpiredFuture',
            endDate: '2026-09-01',
            status: 'expired',
          }),
        ]),
      ),
    )

    renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('V-Notice')).toBeInTheDocument())

    const expectedRows: ReadonlyArray<readonly [string, string, string]> = [
      ['V-Notice', '2026-06-02', 'Notice deadline'],
      ['V-Renewal', '2026-07-01', 'Renewal'],
      ['V-End', '2026-07-01', 'End date'],
      ['V-RenAfterEnd', '2026-07-01', 'End date'],
      ['V-ZeroNotice', '2026-07-01', 'End date'],
      ['V-NoEndRen', '2026-07-10', 'Renewal'],
      ['V-TieNR', '2026-07-01', 'Notice deadline'],
      ['V-TieRE', '2026-07-01', 'Renewal'],
      ['V-AutoTrue', '2026-08-15', 'End date'],
      ['V-AutoFalse', '2026-08-15', 'End date'],
    ]

    for (const [vendor, iso, label] of expectedRows) {
      const cell = getCellInColumn(table, getRowByText(table, vendor), 'Upcoming due date')
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell).toHaveTextContent(label)
    }

    expect(
      getCellInColumn(table, getRowByText(table, 'V-ZeroNotice'), 'Upcoming due date'),
    ).not.toHaveTextContent('Notice deadline')

    const blankCell = getCellInColumn(
      table,
      getRowByText(table, 'V-NoEndBlank'),
      'Upcoming due date',
    )
    expect(blankCell).toHaveTextContent('—')
    expect(blankCell.querySelector('svg')).toBeNull()
    expect(within(blankCell).queryByRole('button')).toBeNull()

    const staleCell = getCellInColumn(table, getRowByText(table, 'V-StaleRen'), 'Upcoming due date')
    expect(staleCell).toHaveTextContent(expectedUtcShortDate('2026-06-01'))
    expect(staleCell).toHaveTextContent('Renewal')
    expect(staleCell.querySelector('svg')).toHaveClass('text-destructive')

    const expiredCell = getCellInColumn(
      table,
      getRowByText(table, 'V-ExpiredFuture'),
      'Upcoming due date',
    )
    expect(expiredCell).toHaveTextContent(expectedUtcShortDate('2026-09-01'))
    expect(expiredCell.querySelector('svg')).toBeNull()
  })

  it('sorts chronologically across short-date traps with blank and unreadable dates last both ways and keeps default sort (QVR-295-AC4)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            id: 1,
            slug: 'c-jan27',
            ownerName: 'Alpha',
            vendorName: 'V-2027-01',
            endDate: '2027-01-10',
          }),
          makeContract({
            id: 2,
            slug: 'c-dec26',
            ownerName: 'Beta',
            contractType: 'hvac',
            vendorName: 'V-2026-12',
            endDate: '2026-12-05',
          }),
          makeContract({
            id: 3,
            slug: 'c-may26',
            ownerName: 'Gamma',
            vendorName: 'V-2026-05',
            endDate: '2026-05-01',
          }),
          makeContract({
            id: 4,
            slug: 'c-jun26',
            ownerName: 'Delta',
            vendorName: 'V-2026-06',
            endDate: '2026-06-25',
          }),
          makeContract({
            id: 5,
            slug: 'c-blank',
            ownerName: 'Epsilon',
            vendorName: 'V-Blank',
            endDate: null,
          }),
          makeContract({
            id: 6,
            slug: 'c-bad',
            ownerName: 'Zeta',
            vendorName: 'V-Unreadable',
            endDate: 'not-a-date',
          }),
        ]),
      ),
    )

    renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('V-2027-01')).toBeInTheDocument())

    expect(orderedVendors(table)).toEqual([
      'V-2027-01',
      'V-2026-12',
      'V-2026-06',
      'V-Blank',
      'V-2026-05',
      'V-Unreadable',
    ])

    const badCell = getCellInColumn(table, getRowByText(table, 'V-Unreadable'), 'Upcoming due date')
    expect(badCell).toHaveTextContent('—')
    expect(badCell.querySelector('svg')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Sort Upcoming due date ascending' }))
    const asc = orderedVendors(table)
    expect(asc.slice(0, 4)).toEqual(['V-2026-05', 'V-2026-06', 'V-2026-12', 'V-2027-01'])
    expect(new Set(asc.slice(4))).toEqual(new Set(['V-Blank', 'V-Unreadable']))

    await user.click(screen.getByRole('button', { name: 'Sort Upcoming due date descending' }))
    const desc = orderedVendors(table)
    expect(desc.slice(0, 4)).toEqual(['V-2027-01', 'V-2026-12', 'V-2026-06', 'V-2026-05'])
    expect(new Set(desc.slice(4))).toEqual(new Set(['V-Blank', 'V-Unreadable']))
  })

  it('shows date and label with no icon or tooltip on deactivated contracts when Load deactivated is toggled (QVR-295-AC7)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, ({ request }) => {
        const includeDeactivated = new URL(request.url).searchParams.get('includeDeactivated')
        const active = [
          makeContract({ id: 1, slug: 'c-act', vendorName: 'V-Active', endDate: '2026-06-20' }),
        ]
        if (includeDeactivated === 'true') {
          return HttpResponse.json([
            ...active,
            makeContract({
              id: 2,
              slug: 'c-deact-over',
              vendorName: 'V-DeactOver',
              endDate: '2026-06-01',
              deactivatedAt: '2026-05-01T00:00:00.000Z',
            }),
            makeContract({
              id: 3,
              slug: 'c-deact-soon',
              vendorName: 'V-DeactSoon',
              endDate: '2026-06-20',
              deactivatedAt: '2026-05-01T00:00:00.000Z',
            }),
          ])
        }
        return HttpResponse.json(active)
      }),
    )

    renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('V-Active')).toBeInTheDocument())

    await user.click(screen.getByRole('switch', { name: 'Load deactivated' }))
    await waitFor(() => expect(screen.getByText('V-DeactOver')).toBeInTheDocument())
    const updatedTable = screen.getByRole('table', { name: 'Contracts' })

    for (const [vendor, iso] of [
      ['V-DeactOver', '2026-06-01'],
      ['V-DeactSoon', '2026-06-20'],
    ] as const) {
      const cell = getCellInColumn(
        updatedTable,
        getRowByText(updatedTable, vendor),
        'Upcoming due date',
      )
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell).toHaveTextContent('End date')
      expect(cell.querySelector('svg')).toBeNull()
      expect(within(cell).queryByRole('button')).toBeNull()
      await user.hover(cell)
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    }
  })

  it('keeps row activation, icon-button isolation, row actions, and 10-day critical attention panel intact (QVR-295-AC9)', async () => {
    const user = userEvent.setup()
    const tenDayContract = makeContract({
      id: 1,
      slug: 'c-10d',
      vendorName: 'TenDay Vendor',
      endDate: '2026-06-25',
    })
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () => HttpResponse.json([tenDayContract])),
    )

    const { unmount } = renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('TenDay Vendor')).toBeInTheDocument())

    const row = getRowByText(table, 'TenDay Vendor')
    const dueCell = getCellInColumn(table, row, 'Upcoming due date')
    expect(dueCell.querySelector('svg')).toHaveClass('text-warning')

    await user.click(within(dueCell).getByRole('button', { name: 'End date: due in 10 days' }))
    expect(screen.queryByRole('dialog', { name: 'Rent / Lease' })).not.toBeInTheDocument()

    await user.click(within(row).getByText('TenDay Vendor'))
    expect(await screen.findByRole('dialog', { name: 'Rent / Lease' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(row).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('dialog', { name: 'Edit contract' })).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(row).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByRole('alertdialog')).toBeInTheDocument()
    unmount()

    const signals = buildOpsSignals(
      { locations: [], contracts: [tenDayContract], licenses: [], equipment: [] },
      {},
      PINNED_NOW,
    )
    const { container } = render(<OpsAttentionPanel items={signals.attention} variant="full" />)
    expect(container.querySelector('li svg')).toHaveClass('text-destructive')
  })
})
