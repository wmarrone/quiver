import { testApiBase } from '@/__tests__/test-utils'
import { OpsLicenseList } from '@/components/operational/OpsLicenseList'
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
  makeLicense,
  renderAtRoute,
} from '@/components/operational/__tests__/upcomingDueTestFixtures'
import LocationDetailRoute from '@/routes/operational/locations/[slug]'
import OperatingUnitDetailRoute from '@/routes/operational/operating-units/[slug]'
import PracticeDetailRoute from '@/routes/operational/practices/[slug]'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { AlertCircleIcon, TriangleAlertIcon } from 'lucide-react'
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

function orderedLicenseNumbers(table: HTMLElement): string[] {
  return within(table)
    .getAllByRole('row')
    .slice(1)
    .map((r) => getCellInColumn(table, r, 'Number').textContent ?? '')
}

describe('OpsLicenseList Upcoming due date column', () => {
  it('shows Upcoming due date in R16 order, formats UTC short date, keeps Expiration raw, and toggles in Columns menu (QVR-295-AC1)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            id: 1,
            slug: 'l-1',
            licenseNumber: 'LIC-001',
            expirationDate: '2026-06-25',
          }),
        ]),
      ),
    )

    renderAtRoute(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('LIC-001')).toBeInTheDocument())

    expect(getHeaderLabels(table)).toEqual([
      'Type',
      'Issuing authority',
      'Number',
      'Expiration',
      'Upcoming due date',
      'Owner',
      'Scope',
      'Status',
      'Active',
      'Actions',
    ])

    const row = getRowByText(table, 'LIC-001')
    expect(getCellInColumn(table, row, 'Expiration')).toHaveTextContent('2026-06-25')
    const dueCell = getCellInColumn(table, row, 'Upcoming due date')
    expect(dueCell).toHaveTextContent(expectedUtcShortDate('2026-06-25'))
    expect(dueCell).toHaveTextContent('Expires')

    await user.click(screen.getByRole('button', { name: 'Columns' }))
    const item = await screen.findByRole('menuitemcheckbox', { name: 'Upcoming due date' })
    expect(item).toHaveAttribute('aria-checked', 'true')
    await user.click(item)
    await waitFor(() => expect(getHeaderLabels(table)).not.toContain('Upcoming due date'))
  })

  it('uses expiration over earlier renewal, falls back to renewal when expiration is blank, and renders dash when blank (QVR-295-AC3)', async () => {
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            id: 1,
            slug: 'l-both',
            licenseNumber: 'LIC-BOTH',
            expirationDate: '2026-09-01',
            renewalDate: '2026-07-01',
          }),
          makeLicense({
            id: 2,
            slug: 'l-exp',
            licenseNumber: 'LIC-EXP',
            expirationDate: '2026-07-01',
            renewalDate: null,
          }),
          makeLicense({
            id: 3,
            slug: 'l-ren',
            licenseNumber: 'LIC-REN',
            expirationDate: null,
            renewalDate: '2026-07-01',
          }),
          makeLicense({
            id: 4,
            slug: 'l-none',
            licenseNumber: 'LIC-NONE',
            expirationDate: null,
            renewalDate: null,
          }),
        ]),
      ),
    )

    renderAtRoute(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('LIC-BOTH')).toBeInTheDocument())

    const bothCell = getCellInColumn(table, getRowByText(table, 'LIC-BOTH'), 'Upcoming due date')
    expect(bothCell).toHaveTextContent(expectedUtcShortDate('2026-09-01'))
    expect(bothCell).toHaveTextContent('Expires')
    expect(bothCell).not.toHaveTextContent('Renewal')

    const expCell = getCellInColumn(table, getRowByText(table, 'LIC-EXP'), 'Upcoming due date')
    expect(expCell).toHaveTextContent(expectedUtcShortDate('2026-07-01'))
    expect(expCell).toHaveTextContent('Expires')

    const renCell = getCellInColumn(table, getRowByText(table, 'LIC-REN'), 'Upcoming due date')
    expect(renCell).toHaveTextContent(expectedUtcShortDate('2026-07-01'))
    expect(renCell).toHaveTextContent('Renewal')

    const noneCell = getCellInColumn(table, getRowByText(table, 'LIC-NONE'), 'Upcoming due date')
    expect(noneCell).toHaveTextContent('—')
    expect(noneCell.querySelector('svg')).toBeNull()
    expect(within(noneCell).queryByRole('button')).toBeNull()
  })

  it('sorts chronologically across short-date traps with blank and unreadable dates last both ways and preserves default sort (QVR-295-AC4)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            id: 1,
            slug: 'l-1',
            licenseNumber: 'L-2027-01',
            expirationDate: '2027-01-10',
          }),
          makeLicense({
            id: 2,
            slug: 'l-2',
            licenseNumber: 'L-2026-12',
            expirationDate: '2026-12-05',
          }),
          makeLicense({
            id: 3,
            slug: 'l-3',
            licenseNumber: 'L-2026-05',
            expirationDate: '2026-05-01',
          }),
          makeLicense({
            id: 4,
            slug: 'l-4',
            licenseNumber: 'L-2026-06',
            expirationDate: '2026-06-25',
          }),
          makeLicense({ id: 5, slug: 'l-5', licenseNumber: 'L-BLANK', expirationDate: null }),
          makeLicense({
            id: 6,
            slug: 'l-6',
            licenseNumber: 'L-UNREADABLE',
            expirationDate: 'not-a-date',
          }),
        ]),
      ),
    )

    renderAtRoute(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('L-2027-01')).toBeInTheDocument())

    expect(screen.getByRole('button', { name: 'Sort Expiration descending' })).toBeInTheDocument()
    const badCell = getCellInColumn(table, getRowByText(table, 'L-UNREADABLE'), 'Upcoming due date')
    expect(badCell).toHaveTextContent('—')
    expect(badCell.querySelector('svg')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Sort Upcoming due date ascending' }))
    const asc = orderedLicenseNumbers(table)
    expect(asc.slice(0, 4)).toEqual(['L-2026-05', 'L-2026-06', 'L-2026-12', 'L-2027-01'])
    expect(new Set(asc.slice(4))).toEqual(new Set(['L-BLANK', 'L-UNREADABLE']))

    await user.click(screen.getByRole('button', { name: 'Sort Upcoming due date descending' }))
    const desc = orderedLicenseNumbers(table)
    expect(desc.slice(0, 4)).toEqual(['L-2027-01', 'L-2026-12', 'L-2026-06', 'L-2026-05'])
    expect(new Set(desc.slice(4))).toEqual(new Set(['L-BLANK', 'L-UNREADABLE']))
  })

  it('shows boundary icons (-1, 0, 1, 30, 31, null), accessible text, hover/focus tooltips, and UTC midnight flip (QVR-295-AC5, AC6)', async () => {
    const user = userEvent.setup()
    const { container: refContainer, unmount: unmountRef } = render(
      <>
        <AlertCircleIcon data-testid="ref-danger" />
        <TriangleAlertIcon data-testid="ref-warning" />
      </>,
    )
    const dangerShape = refContainer.querySelector('[data-testid="ref-danger"]')!.innerHTML
    const warningShape = refContainer.querySelector('[data-testid="ref-warning"]')!.innerHTML
    unmountRef()

    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            id: 1,
            slug: 'l-m3',
            licenseNumber: 'SECRET-LIC-999',
            issuingAuthority: 'SecretBoard',
            expirationDate: '2026-06-12',
          }),
          makeLicense({ id: 2, slug: 'l-m1', licenseNumber: 'L-M1', expirationDate: '2026-06-14' }),
          makeLicense({ id: 3, slug: 'l-0', licenseNumber: 'L-D0', expirationDate: '2026-06-15' }),
          makeLicense({ id: 4, slug: 'l-1', licenseNumber: 'L-D1', expirationDate: '2026-06-16' }),
          makeLicense({
            id: 5,
            slug: 'l-10',
            licenseNumber: 'L-D10',
            expirationDate: '2026-06-25',
          }),
          makeLicense({
            id: 6,
            slug: 'l-30',
            licenseNumber: 'L-D30',
            expirationDate: '2026-07-15',
          }),
          makeLicense({
            id: 7,
            slug: 'l-31',
            licenseNumber: 'L-D31',
            expirationDate: '2026-07-16',
          }),
          makeLicense({ id: 8, slug: 'l-null', licenseNumber: 'L-NULL', expirationDate: null }),
        ]),
      ),
    )

    const { unmount } = renderAtRoute(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('SECRET-LIC-999')).toBeInTheDocument())

    const copyChecks: ReadonlyArray<readonly [string, string, 'danger' | 'warning']> = [
      ['SECRET-LIC-999', 'Expires: overdue by 3 days', 'danger'],
      ['L-M1', 'Expires: overdue by 1 day', 'danger'],
      ['L-D0', 'Expires: due today', 'warning'],
      ['L-D1', 'Expires: due in 1 day', 'warning'],
      ['L-D10', 'Expires: due in 10 days', 'warning'],
      ['L-D30', 'Expires: due in 30 days', 'warning'],
    ]

    for (const [num, expectedText, tone] of copyChecks) {
      const cell = getCellInColumn(table, getRowByText(table, num), 'Upcoming due date')
      expect(cell).toHaveTextContent(expectedText)
      expect(cell).not.toHaveTextContent('SECRET-LIC-999')
      expect(cell).not.toHaveTextContent('SecretBoard')
      const svg = cell.querySelector('svg')!
      expect(svg).toHaveAttribute('aria-hidden', 'true')
      expect(svg).toHaveClass(tone === 'danger' ? 'text-destructive' : 'text-warning')
      expect(svg.innerHTML).toBe(tone === 'danger' ? dangerShape : warningShape)
    }

    const d31Cell = getCellInColumn(table, getRowByText(table, 'L-D31'), 'Upcoming due date')
    expect(d31Cell).toHaveTextContent(expectedUtcShortDate('2026-07-16'))
    expect(d31Cell).toHaveTextContent('Expires')
    expect(d31Cell.querySelector('svg')).toBeNull()
    expect(within(d31Cell).queryByRole('button')).toBeNull()

    const m3Btn = within(
      getCellInColumn(table, getRowByText(table, 'SECRET-LIC-999'), 'Upcoming due date'),
    ).getByRole('button', { name: 'Expires: overdue by 3 days' })
    await user.hover(m3Btn)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Expires: overdue by 3 days')
    await user.unhover(m3Btn)

    const d0Btn = within(
      getCellInColumn(table, getRowByText(table, 'L-D0'), 'Upcoming due date'),
    ).getByRole('button', { name: 'Expires: due today' })
    act(() => {
      d0Btn.focus()
    })
    expect(d0Btn).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Expires: due today')
    unmount()

    vi.setSystemTime(new Date('2026-06-15T23:59:59.999Z'))
    const { unmount: unmountBefore } = renderAtRoute(<OpsLicenseList />)
    const beforeTable = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(beforeTable).getByText('L-D0')).toBeInTheDocument())
    expect(
      getCellInColumn(
        beforeTable,
        getRowByText(beforeTable, 'L-D0'),
        'Upcoming due date',
      ).querySelector('svg'),
    ).toHaveClass('text-warning')
    unmountBefore()

    vi.setSystemTime(new Date('2026-06-16T00:00:00.000Z'))
    renderAtRoute(<OpsLicenseList />)
    const afterTable = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(afterTable).getByText('L-D0')).toBeInTheDocument())
    expect(
      getCellInColumn(
        afterTable,
        getRowByText(afterTable, 'L-D0'),
        'Upcoming due date',
      ).querySelector('svg'),
    ).toHaveClass('text-destructive')
  })

  it('shows date and label with no icon or tooltip on deactivated licenses (QVR-295-AC7)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, ({ request }) => {
        const includeDeactivated = new URL(request.url).searchParams.get('includeDeactivated')
        const active = [
          makeLicense({
            id: 1,
            slug: 'l-act',
            licenseNumber: 'L-ACT',
            expirationDate: '2026-06-20',
          }),
        ]
        if (includeDeactivated === 'true') {
          return HttpResponse.json([
            ...active,
            makeLicense({
              id: 2,
              slug: 'l-deact-over',
              licenseNumber: 'L-DEACT-OVER',
              expirationDate: '2026-06-01',
              deactivatedAt: '2026-05-01T00:00:00.000Z',
            }),
            makeLicense({
              id: 3,
              slug: 'l-deact-soon',
              licenseNumber: 'L-DEACT-SOON',
              expirationDate: '2026-06-20',
              deactivatedAt: '2026-05-01T00:00:00.000Z',
            }),
          ])
        }
        return HttpResponse.json(active)
      }),
    )

    renderAtRoute(<OpsLicenseList />)
    const table = await screen.findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(table).getByText('L-ACT')).toBeInTheDocument())

    await user.click(screen.getByRole('switch', { name: 'Load deactivated' }))
    await waitFor(() => expect(screen.getByText('L-DEACT-OVER')).toBeInTheDocument())
    const updatedTable = screen.getByRole('table', { name: 'Licenses' })

    for (const [num, iso] of [
      ['L-DEACT-OVER', '2026-06-01'],
      ['L-DEACT-SOON', '2026-06-20'],
    ] as const) {
      const cell = getCellInColumn(
        updatedTable,
        getRowByText(updatedTable, num),
        'Upcoming due date',
      )
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell).toHaveTextContent('Expires')
      expect(cell.querySelector('svg')).toBeNull()
      expect(within(cell).queryByRole('button')).toBeNull()
      await user.hover(cell)
      expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
    }
  })

  it('renders Upcoming due date with Owner hidden in embedded practice, location, and operating-unit tabs (QVR-295-AC8)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/ops-licenses`, () =>
        HttpResponse.json([
          makeLicense({
            id: 1,
            slug: 'l-loc',
            scope: 'location',
            locationSlug: 'hub-main',
            licenseNumber: 'HUB-LIC-1',
            expirationDate: '2026-06-20',
          }),
          makeLicense({
            id: 2,
            slug: 'l-other',
            ownerOrgSlug: 'other',
            ownerName: 'Other Practice',
            scope: 'practice',
            licenseNumber: 'OTHER-LIC-1',
            expirationDate: '2026-06-18',
          }),
        ]),
      ),
    )

    const { unmount: unmountPractice } = renderAtRoute(<PracticeDetailRoute />, {
      initialEntry: '/operational/practices/hub',
      path: '/operational/practices/:slug',
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Practice' })).toBeInTheDocument(),
    )
    const practiceSection = document.getElementById('section-licenses')!
    await user.click(within(practiceSection).getByRole('button', { name: /Expand Licenses/i }))
    const practiceTable = await within(practiceSection).findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(practiceTable).getByText('HUB-LIC-1')).toBeInTheDocument())
    expect(getHeaderLabels(practiceTable)).not.toContain('Owner')
    expect(getHeaderLabels(practiceTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(practiceTable).indexOf('Expiration') + 1,
    )
    expect(within(practiceTable).queryByText('OTHER-LIC-1')).not.toBeInTheDocument()
    unmountPractice()

    const { unmount: unmountLocation } = renderAtRoute(<LocationDetailRoute />, {
      initialEntry: '/operational/locations/hub-main',
      path: '/operational/locations/:slug',
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Main' })).toBeInTheDocument(),
    )
    const locationSection = document.getElementById('section-licenses')!
    await user.click(within(locationSection).getByRole('button', { name: /Expand Licenses/i }))
    const locationTable = await within(locationSection).findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(locationTable).getByText('HUB-LIC-1')).toBeInTheDocument())
    expect(getHeaderLabels(locationTable)).not.toContain('Owner')
    expect(getHeaderLabels(locationTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(locationTable).indexOf('Expiration') + 1,
    )
    unmountLocation()

    renderAtRoute(<OperatingUnitDetailRoute />, {
      initialEntry: '/operational/operating-units/midwest',
      path: '/operational/operating-units/:slug',
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Midwest Region' })).toBeInTheDocument(),
    )
    const ouSection = document.getElementById('section-licenses')!
    await user.click(within(ouSection).getByRole('button', { name: /Expand Licenses/i }))
    const ouTable = await within(ouSection).findByRole('table', { name: 'Licenses' })
    await waitFor(() => expect(within(ouTable).getByText('HUB-LIC-1')).toBeInTheDocument())
    expect(getHeaderLabels(ouTable)).not.toContain('Owner')
    expect(getHeaderLabels(ouTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(ouTable).indexOf('Expiration') + 1,
    )
  })
})
