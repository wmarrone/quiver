import { DataTable } from '../DataTable'
import { DataTableColumnHeader } from '../DataTableColumnHeader'
import type { ColumnDef } from '@tanstack/react-table'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

type Row = { id: string; name: string; city: string }

const rows: Row[] = [
  { id: '1', name: 'Alpha Clinic', city: 'Austin' },
  { id: '2', name: 'Beta Hearing', city: 'Dallas' },
  { id: '3', name: 'Gamma Audio', city: 'Austin' },
]

const columns: ColumnDef<Row>[] = [
  {
    id: 'name',
    accessorKey: 'name',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
    cell: ({ row }) => row.original.name,
    meta: { label: 'Name', enableColumnFilter: true },
  },
  {
    id: 'city',
    accessorKey: 'city',
    header: ({ column }) => <DataTableColumnHeader column={column} title="City" />,
    cell: ({ row }) => row.original.city,
    meta: { label: 'City' },
  },
]

describe('DataTable', () => {
  it('renders rows and accessible name', () => {
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        showSearch={false}
      />,
    )
    expect(screen.getByText('Clinics')).toBeInTheDocument()
    expect(screen.getByText('Alpha Clinic')).toBeInTheDocument()
    expect(screen.getByText('Beta Hearing')).toBeInTheDocument()
  })

  it('sorts by column header click', async () => {
    const user = userEvent.setup()
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        showSearch={false}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Sort Name ascending' }))

    const table = screen.getByRole('table')
    const bodyRows = within(table).getAllByRole('row').slice(1)
    expect(bodyRows[0]).toHaveTextContent('Alpha Clinic')
    expect(bodyRows[2]).toHaveTextContent('Gamma Audio')

    await user.click(screen.getByRole('button', { name: 'Sort Name descending' }))
    const descRows = within(table).getAllByRole('row').slice(1)
    expect(descRows[0]).toHaveTextContent('Gamma Audio')
  })

  it('filters with global search', async () => {
    const user = userEvent.setup()
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        searchPlaceholder="Search clinics"
      />,
    )

    await user.type(screen.getByPlaceholderText('Search clinics'), 'Austin')
    expect(screen.getByText('Alpha Clinic')).toBeInTheDocument()
    expect(screen.getByText('Gamma Audio')).toBeInTheDocument()
    expect(screen.queryByText('Beta Hearing')).not.toBeInTheDocument()
  })

  it('filters a single column via header filter', async () => {
    const user = userEvent.setup()
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        showSearch={false}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Filter Name' }))
    const input = await screen.findByPlaceholderText(/search name/i)
    await user.type(input, 'Beta')
    expect(screen.getByText('Beta Hearing')).toBeInTheDocument()
    expect(screen.queryByText('Alpha Clinic')).not.toBeInTheDocument()
  })

  it('paginates rows', async () => {
    const user = userEvent.setup()
    const many = Array.from({ length: 30 }, (_, i) => ({
      id: String(i),
      name: `Clinic ${String(i).padStart(2, '0')}`,
      city: 'Austin',
    }))
    render(
      <DataTable
        data={many}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        pageSize={10}
        enableColumnVisibility={false}
        showSearch={false}
      />,
    )

    expect(screen.getByText('Clinic 00')).toBeInTheDocument()
    expect(screen.queryByText('Clinic 10')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to next page' }))
    expect(screen.getByText('Clinic 10')).toBeInTheDocument()
    expect(screen.queryByText('Clinic 00')).not.toBeInTheDocument()
  })

  it('shows empty state when no rows match', () => {
    render(
      <DataTable
        data={[]}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        showSearch={false}
        emptyState={<div>Nothing here</div>}
      />,
    )
    expect(screen.getByText('Nothing here')).toBeInTheDocument()
  })

  it('toggles column visibility', async () => {
    const user = userEvent.setup()
    render(
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        showSearch={false}
      />,
    )

    expect(screen.getAllByText('Austin').length).toBeGreaterThan(0)
    expect(screen.getByText('Dallas')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: /columns/i }))
    const cityToggle = await screen.findByRole('menuitemcheckbox', { name: /city/i })
    await user.click(cityToggle)
    expect(screen.queryByText('Dallas')).not.toBeInTheDocument()
  })
})
