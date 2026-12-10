import { testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import { buildOpsSignals } from '@/components/operational/opsSignals'
import {
  createEquipmentTestServer,
  expectedUtcShortDate,
  getCalibrationCell,
  getOrderedItemNames,
  getRowByItemName,
  locationsFixture,
  makeEquipment,
  PINNED_NOW,
  practiceSessionResult,
  renderEquipmentView,
} from '@/components/operational/__tests__/equipmentTestFixtures'
import type { EquipmentResponse } from '@quiver/types'
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { http, HttpResponse } from 'msw'
import type { ReactNode } from 'react'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

const { mockSessionQuery, mockActiveOrgName } = vi.hoisted(() => ({
  mockSessionQuery: vi.fn(),
  mockActiveOrgName: vi.fn(() => 'Practice Org'),
}))

vi.mock('@/hooks/useSession', () => ({ useSessionQuery: () => mockSessionQuery() }))
vi.mock('@/hooks/useActiveOrgName', () => ({ useActiveOrgName: () => mockActiveOrgName() }))

const server = createEquipmentTestServer()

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

describe('EquipmentManagementView Calibration due column', () => {
  it('places Calibration due after Type and before Owner, formats UTC short date, and supports column toggle (QVR-292-AC1)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'eq-1',
            make: 'GSI',
            model: 'Pello',
            calibrationDueDate: '2026-06-25',
          }),
        ]),
      ),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)

    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('GSI Pello')).toBeInTheDocument())

    expect(
      within(table)
        .getAllByRole('columnheader')
        .map((th) => th.textContent?.trim()),
    ).toEqual(['Item', 'Type', 'Calibration due', 'Owner', 'Locations', 'Status', 'Actions'])
    expect(getCalibrationCell(getRowByItemName(table, 'GSI Pello'))).toHaveTextContent(
      expectedUtcShortDate('2026-06-25'),
    )

    await user.click(screen.getByRole('button', { name: /Columns/i }))
    const calMenuItem = await screen.findByRole('menuitemcheckbox', { name: 'Calibration due' })
    expect(calMenuItem).toHaveAttribute('aria-checked', 'true')
    await user.click(calMenuItem)
    await waitFor(() =>
      expect(
        within(table).queryByRole('columnheader', { name: /Calibration due/i }),
      ).not.toBeInTheDocument(),
    )
  })

  it('omits Calibration due on business page and all embedded equipment views (QVR-292-AC2)', async () => {
    const user = userEvent.setup()
    const rows = [
      makeEquipment({
        id: 1,
        slug: 'eq-a',
        category: 'audiology',
        calibrationDueDate: '2026-06-25',
      }),
      makeEquipment({
        id: 2,
        slug: 'eq-b',
        category: 'business',
        equipmentType: 'copier',
        make: 'Canon',
        model: 'IR-1',
      }),
    ]
    server.use(
      http.get(`${testApiBase}/api/equipment`, ({ request }) => {
        const cat = new URL(request.url).searchParams.get('category')
        return HttpResponse.json(cat == null ? rows : rows.filter((r) => r.category === cat))
      }),
    )

    const cases: Array<{ label: string; ui: ReactNode; expectedItem: string }> = [
      {
        label: 'business standalone',
        ui: <EquipmentManagementView category="business" />,
        expectedItem: 'Canon IR-1',
      },
      {
        label: 'embedded practice',
        ui: <EquipmentManagementView context={{ practiceSlug: 'hub' }} embedded />,
        expectedItem: 'Interacoustics AD629',
      },
      {
        label: 'embedded location',
        ui: (
          <EquipmentManagementView
            context={{ practiceSlug: 'hub', locationSlug: 'hub-main' }}
            embedded
          />
        ),
        expectedItem: 'Interacoustics AD629',
      },
      {
        label: 'embedded operating unit',
        ui: <EquipmentManagementView context={{ operatingUnitSlug: 'midwest' }} embedded />,
        expectedItem: 'Interacoustics AD629',
      },
      {
        label: 'defensive embedded audiology',
        ui: (
          <EquipmentManagementView
            category="audiology"
            context={{ locationSlug: 'hub-main' }}
            embedded
          />
        ),
        expectedItem: 'Interacoustics AD629',
      },
    ]

    for (const c of cases) {
      const { unmount } = renderEquipmentView(c.ui)
      await waitFor(() => expect(screen.getByText(c.expectedItem)).toBeInTheDocument())
      expect(
        screen.queryByRole('columnheader', { name: /Calibration due/i }),
        c.label,
      ).not.toBeInTheDocument()
      expect(
        screen.queryByRole('button', { name: 'Sort Calibration due ascending' }),
        c.label,
      ).not.toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: /Columns/i }))
      expect(
        screen.queryByRole('menuitemcheckbox', { name: 'Calibration due' }),
        c.label,
      ).not.toBeInTheDocument()
      await user.keyboard('{Escape}')
      unmount()
    }
  })

  it('sorts chronologically on raw ISO date in both directions with nulls last and keeps Item asc default (QVR-292-AC3)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'a',
            make: 'Alpha',
            model: '',
            calibrationDueDate: '2026-12-05',
          }),
          makeEquipment({ id: 2, slug: 'b', make: 'Bravo', model: '', calibrationDueDate: null }),
          makeEquipment({
            id: 3,
            slug: 'c',
            make: 'Charlie',
            model: '',
            calibrationDueDate: '2026-05-01',
          }),
          makeEquipment({
            id: 4,
            slug: 'd',
            make: 'Delta',
            model: '',
            calibrationDueDate: '2027-01-10',
          }),
          makeEquipment({
            id: 5,
            slug: 'e',
            make: 'Echo',
            model: '',
            calibrationDueDate: '2026-06-25',
          }),
          makeEquipment({
            id: 6,
            slug: 'f',
            make: 'Foxtrot',
            model: '',
            calibrationDueDate: '2026-06-25',
          }),
        ]),
      ),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('Alpha')).toBeInTheDocument())

    expect(getOrderedItemNames(table)).toEqual([
      'Alpha',
      'Bravo',
      'Charlie',
      'Delta',
      'Echo',
      'Foxtrot',
    ])

    await user.click(screen.getByRole('button', { name: 'Sort Calibration due ascending' }))
    expect(getOrderedItemNames(table)).toEqual([
      'Charlie',
      'Echo',
      'Foxtrot',
      'Alpha',
      'Delta',
      'Bravo',
    ])

    await user.click(screen.getByRole('button', { name: 'Sort Calibration due descending' }))
    expect(getOrderedItemNames(table)).toEqual([
      'Delta',
      'Alpha',
      'Echo',
      'Foxtrot',
      'Charlie',
      'Bravo',
    ])
  })

  it('shows dates without icons or tooltips on deactivated rows when Load deactivated is enabled (QVR-292-AC9)', async () => {
    const user = userEvent.setup()
    const active = [
      makeEquipment({
        id: 1,
        slug: 'act',
        make: 'Active Unit',
        model: '',
        calibrationDueDate: '2026-06-20',
      }),
    ]
    const deactivated = [
      makeEquipment({
        id: 2,
        slug: 'd-over',
        make: 'Retired Overdue',
        model: '',
        calibrationDueDate: '2026-06-01',
        deactivatedAt: '2026-05-01T00:00:00.000Z',
      }),
      makeEquipment({
        id: 3,
        slug: 'd-soon',
        make: 'Retired Soon',
        model: '',
        calibrationDueDate: '2026-06-20',
        deactivatedAt: '2026-05-01T00:00:00.000Z',
      }),
    ]
    server.use(
      http.get(`${testApiBase}/api/equipment`, ({ request }) => {
        const inc = new URL(request.url).searchParams.get('includeDeactivated') === 'true'
        return HttpResponse.json(inc ? [...active, ...deactivated] : active)
      }),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    await screen.findByText('Active Unit')

    await user.click(screen.getByRole('switch', { name: 'Load deactivated' }))
    await screen.findByText('Retired Overdue')
    const table = screen.getByRole('table', { name: 'Audiology equipment' })
    expect(within(table).getByText('Retired Soon')).toBeInTheDocument()

    for (const [name, iso] of [
      ['Retired Overdue', '2026-06-01'],
      ['Retired Soon', '2026-06-20'],
    ] as const) {
      const row = getRowByItemName(table, name)
      const cell = getCalibrationCell(row)
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell.querySelector('svg')).toBeNull()
      expect(within(cell).queryByRole('button')).toBeNull()
      expect(within(row).getByRole('button', { name: 'Edit' })).toBeDisabled()
      expect(within(row).getByRole('button', { name: 'Deactivate' })).toBeDisabled()
    }
  })

  it('matches buildOpsSignals KPI counts with rendered icon counts over one fixture with filters cleared and Load deactivated off (QVR-292-AC10)', async () => {
    const activeAudiology: EquipmentResponse[] = [
      makeEquipment({
        id: 1,
        slug: 'a1',
        make: 'Eq-1',
        model: '',
        calibrationDueDate: '2026-06-10',
      }),
      makeEquipment({
        id: 2,
        slug: 'a2',
        make: 'Eq-2',
        model: '',
        calibrationDueDate: '2026-06-14',
      }),
      makeEquipment({
        id: 3,
        slug: 'a3',
        make: 'Eq-3',
        model: '',
        calibrationDueDate: '2026-06-15',
      }),
      makeEquipment({
        id: 4,
        slug: 'a4',
        make: 'Eq-4',
        model: '',
        calibrationDueDate: '2026-06-16',
      }),
      makeEquipment({
        id: 5,
        slug: 'a5',
        make: 'Eq-5',
        model: '',
        calibrationDueDate: '2026-07-15',
      }),
      makeEquipment({
        id: 6,
        slug: 'a6',
        make: 'Eq-6',
        model: '',
        calibrationDueDate: '2026-07-16',
      }),
      makeEquipment({ id: 7, slug: 'a7', make: 'Eq-7', model: '', calibrationDueDate: null }),
    ]
    const allEquipment: EquipmentResponse[] = [
      ...activeAudiology,
      makeEquipment({
        id: 8,
        slug: 'a8',
        make: 'Eq-Deact',
        model: '',
        calibrationDueDate: '2026-06-10',
        deactivatedAt: '2026-05-01T00:00:00.000Z',
      }),
      makeEquipment({
        id: 9,
        slug: 'b1',
        category: 'business',
        equipmentType: 'copier',
        make: 'Biz-1',
        model: '',
      }),
    ]

    const signals = buildOpsSignals(
      { locations: locationsFixture, contracts: [], licenses: [], equipment: allEquipment },
      {},
      PINNED_NOW,
    )
    server.use(http.get(`${testApiBase}/api/equipment`, () => HttpResponse.json(activeAudiology)))

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('Eq-1')).toBeInTheDocument())

    const calCells = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => getCalibrationCell(row))
    const renderedOverdue = calCells.filter(
      (cell) => cell.querySelector('svg.text-destructive') != null,
    ).length
    const renderedDueSoon = calCells.filter(
      (cell) => cell.querySelector('svg.text-warning') != null,
    ).length

    expect(renderedOverdue).toBe(2)
    expect(renderedDueSoon).toBe(3)
    expect(renderedOverdue).toBe(signals.equipmentReadiness.calibrationOverdue)
    expect(renderedDueSoon).toBe(signals.equipmentReadiness.calibrationDue30)
  })

  it('preserves OU/tag filters, row actions, Add/Edit forms, and Deactivate dialog (QVR-292-AC11)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'eq-mw',
            make: 'Midwest Meter',
            model: 'M1',
            calibrationDueDate: '2026-06-20',
            locationSlugs: ['hub-main'],
          }),
          makeEquipment({
            id: 2,
            slug: 'eq-so',
            make: 'South Meter',
            model: 'S1',
            calibrationDueDate: '2026-09-01',
            locationSlugs: ['hub-east'],
          }),
        ]),
      ),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('Midwest Meter M1')).toBeInTheDocument())
    expect(within(table).getByText('South Meter S1')).toBeInTheDocument()

    await user.click(screen.getAllByRole('combobox')[0]!)
    await user.click(await screen.findByRole('option', { name: 'Midwest Region' }))
    await waitFor(() => expect(within(table).queryByText('South Meter S1')).not.toBeInTheDocument())

    const row = getRowByItemName(table, 'Midwest Meter M1')
    expect(within(row).getByRole('button', { name: 'Docs' })).toBeEnabled()
    expect(within(row).getByRole('button', { name: 'Credentials' })).toBeEnabled()

    await user.click(within(row).getByRole('button', { name: 'Edit' }))
    expect(await screen.findByRole('heading', { name: /Edit equipment/i })).toBeInTheDocument()
    expect(screen.getByDisplayValue('Midwest Meter')).toBeInTheDocument()
    await user.keyboard('{Escape}')

    await user.click(within(row).getByRole('button', { name: 'Deactivate' }))
    expect(await screen.findByText('Deactivate Midwest Meter M1?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))

    await user.click(screen.getByRole('button', { name: 'Add equipment' }))
    expect(await screen.findByRole('heading', { name: /Add equipment/i })).toBeInTheDocument()
  })
})
