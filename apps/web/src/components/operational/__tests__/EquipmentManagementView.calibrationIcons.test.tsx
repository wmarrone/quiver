import { testApiBase } from '@/__tests__/test-utils'
import { EquipmentManagementView } from '@/components/operational/EquipmentManagementView'
import {
  createEquipmentTestServer,
  expectedUtcShortDate,
  getCalibrationCell,
  getRowByItemName,
  makeEquipment,
  PINNED_NOW,
  practiceSessionResult,
  renderEquipmentView,
} from '@/components/operational/__tests__/equipmentTestFixtures'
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

describe('EquipmentManagementView Calibration due icons and accessibility', () => {
  it('renders warning icons for 0..30 days, danger icons for <0, and no icons for null or >30 days (QVR-292-AC4, AC5, AC7, AC8)', async () => {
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
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'm5',
            make: 'Row-M5',
            model: '',
            calibrationDueDate: '2026-06-10',
          }),
          makeEquipment({
            id: 2,
            slug: 'm1',
            make: 'Row-M1',
            model: '',
            calibrationDueDate: '2026-06-14',
          }),
          makeEquipment({
            id: 3,
            slug: 'd0',
            make: 'Row-D0',
            model: '',
            calibrationDueDate: '2026-06-15',
          }),
          makeEquipment({
            id: 4,
            slug: 'd1',
            make: 'Row-D1',
            model: '',
            calibrationDueDate: '2026-06-16',
          }),
          makeEquipment({
            id: 5,
            slug: 'd30',
            make: 'Row-D30',
            model: '',
            calibrationDueDate: '2026-07-15',
          }),
          makeEquipment({
            id: 6,
            slug: 'd31',
            make: 'Row-D31',
            model: '',
            calibrationDueDate: '2026-07-16',
          }),
          makeEquipment({
            id: 7,
            slug: 'd90',
            make: 'Row-D90',
            model: '',
            calibrationDueDate: '2026-09-13',
          }),
          makeEquipment({
            id: 8,
            slug: 'null',
            make: 'Row-Null',
            model: '',
            calibrationDueDate: null,
          }),
        ]),
      ),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('Row-M5')).toBeInTheDocument())

    for (const [name, iso] of [
      ['Row-M5', '2026-06-10'],
      ['Row-M1', '2026-06-14'],
    ] as const) {
      const cell = getCalibrationCell(getRowByItemName(table, name))
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      const svg = cell.querySelector('svg')
      expect(svg).toHaveClass('text-destructive')
      expect(svg).not.toHaveClass('text-warning')
      expect(svg!.innerHTML).toBe(dangerShape)
    }

    for (const [name, iso] of [
      ['Row-D0', '2026-06-15'],
      ['Row-D1', '2026-06-16'],
      ['Row-D30', '2026-07-15'],
    ] as const) {
      const cell = getCalibrationCell(getRowByItemName(table, name))
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      const svg = cell.querySelector('svg')
      expect(svg).toHaveClass('text-warning')
      expect(svg).not.toHaveClass('text-destructive')
      expect(svg!.innerHTML).toBe(warningShape)
    }

    for (const [name, iso] of [
      ['Row-D31', '2026-07-16'],
      ['Row-D90', '2026-09-13'],
    ] as const) {
      const cell = getCalibrationCell(getRowByItemName(table, name))
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell.querySelector('svg')).toBeNull()
      expect(within(cell).queryByRole('button')).toBeNull()
    }

    const nullCell = getCalibrationCell(getRowByItemName(table, 'Row-Null'))
    expect(nullCell).toHaveTextContent('—')
    expect(nullCell.querySelector('svg')).toBeNull()
    expect(within(nullCell).queryByRole('button')).toBeNull()
    await user.hover(nullCell)
    expect(screen.queryByRole('tooltip')).not.toBeInTheDocument()
  })

  it('exposes in-cell accessible text without focusing, opens tooltips on hover and keyboard focus, and uses distinct shapes (QVR-292-AC6)', async () => {
    const user = userEvent.setup()
    server.use(
      http.get(`${testApiBase}/api/equipment`, () =>
        HttpResponse.json([
          makeEquipment({
            id: 1,
            slug: 'm5',
            make: 'Over-5',
            model: '',
            calibrationDueDate: '2026-06-10',
          }),
          makeEquipment({
            id: 2,
            slug: 'm1',
            make: 'Over-1',
            model: '',
            calibrationDueDate: '2026-06-14',
          }),
          makeEquipment({
            id: 3,
            slug: 'd0',
            make: 'Due-0',
            model: '',
            calibrationDueDate: '2026-06-15',
          }),
          makeEquipment({
            id: 4,
            slug: 'd1',
            make: 'Due-1',
            model: '',
            calibrationDueDate: '2026-06-16',
          }),
          makeEquipment({
            id: 5,
            slug: 'd10',
            make: 'Due-10',
            model: '',
            calibrationDueDate: '2026-06-25',
          }),
        ]),
      ),
    )

    renderEquipmentView(<EquipmentManagementView category="audiology" />)
    const table = await screen.findByRole('table', { name: 'Audiology equipment' })
    await waitFor(() => expect(within(table).getByText('Over-5')).toBeInTheDocument())

    const expectations = [
      ['Over-5', '2026-06-10', 'Calibration overdue by 5 days'],
      ['Over-1', '2026-06-14', 'Calibration overdue by 1 day'],
      ['Due-0', '2026-06-15', 'Calibration due today'],
      ['Due-1', '2026-06-16', 'Calibration due in 1 day'],
      ['Due-10', '2026-06-25', 'Calibration due in 10 days'],
    ] as const

    for (const [name, iso, expectedText] of expectations) {
      const cell = getCalibrationCell(getRowByItemName(table, name))
      expect(cell).toHaveTextContent(expectedUtcShortDate(iso))
      expect(cell).toHaveTextContent(expectedText)
      expect(cell.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
      expect(within(cell).getByRole('button', { name: expectedText })).toBeInTheDocument()
    }

    const overCell = getCalibrationCell(getRowByItemName(table, 'Over-5'))
    const due10Cell = getCalibrationCell(getRowByItemName(table, 'Due-10'))
    const due0Cell = getCalibrationCell(getRowByItemName(table, 'Due-0'))
    expect(overCell.querySelector('svg')!.innerHTML).not.toBe(
      due10Cell.querySelector('svg')!.innerHTML,
    )

    const overBtn = within(overCell).getByRole('button', { name: 'Calibration overdue by 5 days' })
    await user.hover(overBtn)
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Calibration overdue by 5 days')
    await user.unhover(overBtn)

    const due0Btn = within(due0Cell).getByRole('button', { name: 'Calibration due today' })
    act(() => {
      due0Btn.focus()
    })
    expect(due0Btn).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Calibration due today')

    const due1Row = getRowByItemName(table, 'Due-1')
    const lastActionBeforeDue10 = within(due1Row).getByRole('button', { name: 'Deactivate' })
    act(() => {
      lastActionBeforeDue10.focus()
    })
    await user.tab()
    const due10Btn = within(due10Cell).getByRole('button', { name: 'Calibration due in 10 days' })
    expect(due10Btn).toHaveFocus()
    expect(await screen.findByRole('tooltip')).toHaveTextContent('Calibration due in 10 days')
  })
})
