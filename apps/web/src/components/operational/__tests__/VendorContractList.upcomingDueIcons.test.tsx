import { testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { VendorContractList } from '@/components/operational/VendorContractList'
import {
  expectedUtcShortDate,
  makeEquipment,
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

describe('VendorContractList Upcoming due date icons, accessibility, and embedded tabs', () => {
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
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            id: 1,
            slug: 'c-m3',
            vendorName: 'SecretVendorM3',
            description: 'SecretDescM3',
            endDate: '2026-06-22',
            cancellationNoticeDays: 10,
          }),
          makeContract({
            id: 2,
            slug: 'c-m1',
            vendorName: 'V-M1',
            endDate: '2026-06-24',
            cancellationNoticeDays: 10,
          }),
          makeContract({
            id: 3,
            slug: 'c-0',
            vendorName: 'V-D0',
            endDate: '2026-06-25',
            cancellationNoticeDays: 10,
          }),
          makeContract({
            id: 4,
            slug: 'c-1',
            vendorName: 'V-D1',
            endDate: '2026-06-26',
            cancellationNoticeDays: 10,
          }),
          makeContract({
            id: 5,
            slug: 'c-10',
            vendorName: 'V-D10',
            endDate: '2026-07-05',
            cancellationNoticeDays: 10,
          }),
          makeContract({ id: 6, slug: 'c-30', vendorName: 'V-D30', endDate: '2026-07-15' }),
          makeContract({ id: 7, slug: 'c-31', vendorName: 'V-D31', endDate: '2026-07-16' }),
          makeContract({ id: 8, slug: 'c-null', vendorName: 'V-Null', endDate: null }),
        ]),
      ),
    )

    const { unmount } = renderAtRoute(<VendorContractList />)
    const table = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(table).getByText('SecretVendorM3')).toBeInTheDocument())

    const copyChecks: ReadonlyArray<readonly [string, string, 'danger' | 'warning']> = [
      ['SecretVendorM3', 'Notice deadline: overdue by 3 days', 'danger'],
      ['V-M1', 'Notice deadline: overdue by 1 day', 'danger'],
      ['V-D0', 'Notice deadline: due today', 'warning'],
      ['V-D1', 'Notice deadline: due in 1 day', 'warning'],
      ['V-D10', 'Notice deadline: due in 10 days', 'warning'],
      ['V-D30', 'End date: due in 30 days', 'warning'],
    ]

    for (const [vendor, expectedText, tone] of copyChecks) {
      const cell = getCellInColumn(table, getRowByText(table, vendor), 'Upcoming due date')
      expect(cell).toHaveTextContent(expectedText)
      expect(cell).not.toHaveTextContent('SecretVendorM3')
      expect(cell).not.toHaveTextContent('SecretDescM3')
      const svg = cell.querySelector('svg')!
      expect(svg).toHaveAttribute('aria-hidden', 'true')
      expect(svg).toHaveClass(tone === 'danger' ? 'text-destructive' : 'text-warning')
      expect(svg.innerHTML).toBe(tone === 'danger' ? dangerShape : warningShape)
    }
    expect(dangerShape).not.toBe(warningShape)

    const d31Cell = getCellInColumn(table, getRowByText(table, 'V-D31'), 'Upcoming due date')
    expect(d31Cell).toHaveTextContent(expectedUtcShortDate('2026-07-16'))
    expect(d31Cell).toHaveTextContent('End date')
    expect(d31Cell.querySelector('svg')).toBeNull()
    expect(within(d31Cell).queryByRole('button')).toBeNull()

    const nullCell = getCellInColumn(table, getRowByText(table, 'V-Null'), 'Upcoming due date')
    expect(nullCell).toHaveTextContent('—')
    expect(nullCell.querySelector('svg')).toBeNull()
    await user.hover(nullCell)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()

    const m3Btn = within(
      getCellInColumn(table, getRowByText(table, 'SecretVendorM3'), 'Upcoming due date'),
    ).getByRole('button', { name: 'Notice deadline: overdue by 3 days' })
    await user.hover(m3Btn)
    expect(await screen.findByRole('tooltip')).toHaveTextContent(
      'Notice deadline: overdue by 3 days',
    )
    await user.unhover(m3Btn)

    const d0Btn = within(
      getCellInColumn(table, getRowByText(table, 'V-D0'), 'Upcoming due date'),
    ).getByRole('button', { name: 'Notice deadline: due today' })
    act(() => {
      d0Btn.focus()
    })
    expect(d0Btn).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Notice deadline: due today')
    unmount()

    vi.setSystemTime(new Date('2026-06-15T23:59:59.999Z'))
    const { unmount: unmountBefore } = renderAtRoute(<VendorContractList />)
    const beforeTable = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(beforeTable).getByText('V-D0')).toBeInTheDocument())
    const beforeCell = getCellInColumn(
      beforeTable,
      getRowByText(beforeTable, 'V-D0'),
      'Upcoming due date',
    )
    expect(beforeCell.querySelector('svg')).toHaveClass('text-warning')
    expect(beforeCell).toHaveTextContent('Notice deadline: due today')
    unmountBefore()

    vi.setSystemTime(new Date('2026-06-16T00:00:00.000Z'))
    renderAtRoute(<VendorContractList />)
    const afterTable = await screen.findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(afterTable).getByText('V-D0')).toBeInTheDocument())
    const afterCell = getCellInColumn(
      afterTable,
      getRowByText(afterTable, 'V-D0'),
      'Upcoming due date',
    )
    expect(afterCell.querySelector('svg')).toHaveClass('text-destructive')
    expect(afterCell).toHaveTextContent('Notice deadline: overdue by 1 day')
  })

  it('renders Upcoming due date with Owner hidden in embedded practice, location, and operating-unit tabs (QVR-295-AC8)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/vendor-contracts`, () =>
        HttpResponse.json([
          makeContract({
            id: 1,
            slug: 'c-loc',
            scope: 'location',
            locationSlug: 'hub-main',
            vendorName: 'HubMainVendor',
            endDate: '2026-06-20',
          }),
          makeContract({
            id: 2,
            slug: 'c-other',
            ownerOrgSlug: 'other',
            ownerName: 'Other Practice',
            scope: 'practice',
            vendorName: 'OtherVendor',
            endDate: '2026-06-18',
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
    const practiceSection = document.getElementById('section-contracts')!
    await user.click(within(practiceSection).getByRole('button', { name: /Expand Contracts/i }))
    const practiceTable = await within(practiceSection).findByRole('table', { name: 'Contracts' })
    await waitFor(() =>
      expect(within(practiceTable).getByText('HubMainVendor')).toBeInTheDocument(),
    )
    expect(getHeaderLabels(practiceTable)).not.toContain('Owner')
    expect(getHeaderLabels(practiceTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(practiceTable).indexOf('Auto-renew') + 1,
    )
    expect(within(practiceTable).queryByText('OtherVendor')).not.toBeInTheDocument()
    unmountPractice()

    const { unmount: unmountLocation } = renderAtRoute(<LocationDetailRoute />, {
      initialEntry: '/operational/locations/hub-main',
      path: '/operational/locations/:slug',
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Hub Main' })).toBeInTheDocument(),
    )
    const locationSection = document.getElementById('section-contracts')!
    await user.click(within(locationSection).getByRole('button', { name: /Expand Contracts/i }))
    const locationTable = await within(locationSection).findByRole('table', { name: 'Contracts' })
    await waitFor(() =>
      expect(within(locationTable).getByText('HubMainVendor')).toBeInTheDocument(),
    )
    expect(getHeaderLabels(locationTable)).not.toContain('Owner')
    expect(getHeaderLabels(locationTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(locationTable).indexOf('Auto-renew') + 1,
    )
    unmountLocation()

    renderAtRoute(<OperatingUnitDetailRoute />, {
      initialEntry: '/operational/operating-units/midwest',
      path: '/operational/operating-units/:slug',
    })
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Midwest Region' })).toBeInTheDocument(),
    )
    const ouSection = document.getElementById('section-contracts')!
    await user.click(within(ouSection).getByRole('button', { name: /Expand Contracts/i }))
    const ouTable = await within(ouSection).findByRole('table', { name: 'Contracts' })
    await waitFor(() => expect(within(ouTable).getByText('HubMainVendor')).toBeInTheDocument())
    expect(getHeaderLabels(ouTable)).not.toContain('Owner')
    expect(getHeaderLabels(ouTable).indexOf('Upcoming due date')).toBe(
      getHeaderLabels(ouTable).indexOf('Auto-renew') + 1,
    )
  })
})

describe('OpsDueDateCell calibration parity without editing QVR-292 tests (QVR-295-AC12)', () => {
  it('omits whitespace-nowrap on the calibration icon wrapper and keeps date-styled dash for unreadable calibration dates', async () => {
    server.use(
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'eq-active',
            make: 'CalActive',
            model: '',
            calibrationDueDate: '2026-06-20',
          }),
          makeEquipment({
            id: 2,
            slug: 'eq-unreadable',
            make: 'CalUnreadable',
            model: '',
            calibrationDueDate: 'not-a-date',
          }),
          makeEquipment({
            id: 3,
            slug: 'eq-blank',
            make: 'CalBlank',
            model: '',
            calibrationDueDate: null,
          }),
        ]),
      ),
    )

    renderAtRoute(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('CalActive')).toBeInTheDocument())

    const activeCell = getCellInColumn(table, getRowByText(table, 'CalActive'), 'Calibration due')
    const activeWrapper = activeCell.firstElementChild
    expect(activeWrapper).toHaveClass(
      'inline-flex',
      'items-center',
      'gap-1.5',
      'text-sm',
      'tabular-nums',
    )
    expect(activeWrapper).not.toHaveClass('whitespace-nowrap')

    const unreadableCell = getCellInColumn(
      table,
      getRowByText(table, 'CalUnreadable'),
      'Calibration due',
    )
    const unreadableSpan = unreadableCell.firstElementChild
    expect(unreadableSpan).toHaveTextContent('—')
    expect(unreadableSpan).toHaveClass('text-sm', 'tabular-nums')
    expect(unreadableSpan).not.toHaveClass('text-muted-foreground')
    expect(unreadableCell.querySelector('svg')).toBeNull()

    const blankCell = getCellInColumn(table, getRowByText(table, 'CalBlank'), 'Calibration due')
    expect(blankCell.firstElementChild).toHaveClass('text-muted-foreground', 'text-sm')
  })
})
