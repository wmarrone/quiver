import { DataTable } from '../DataTable'
import { DataTableColumnHeader } from '../DataTableColumnHeader'
import type { ColumnDef } from '@tanstack/react-table'
import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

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

  it('server mode: pager shows total and pages when parent owns paging', async () => {
    const user = userEvent.setup()
    const onPaginationChange = vi.fn()
    const page: Row[] = [{ id: '1', name: 'Alpha Clinic', city: 'Austin' }]
    render(
      <DataTable
        data={page}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enableColumnVisibility={false}
        showSearch={false}
        manualPagination
        pageCount={3}
        rowCount={51}
        pagination={{ pageIndex: 0, pageSize: 25 }}
        onPaginationChange={onPaginationChange}
        pageSizeOptions={[25, 50, 100]}
      />,
    )

    expect(screen.getByText(/51 rows/)).toBeInTheDocument()
    expect(screen.getByText(/Page 1 of 3/)).toBeInTheDocument()
    expect(screen.getByText('Alpha Clinic')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Go to next page' }))
    expect(onPaginationChange).toHaveBeenCalled()
  })

  it('labels a page-size option All when pageSizeLabels is set', () => {
    render(
      <DataTable
        data={[{ id: '1', name: 'Alpha Clinic', city: 'Austin' }]}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enableColumnVisibility={false}
        showSearch={false}
        manualPagination
        pageCount={1}
        rowCount={51}
        pagination={{ pageIndex: 0, pageSize: -1 }}
        pageSizeOptions={[25, 50, -1]}
        pageSizeLabels={{ [-1]: 'All' }}
      />,
    )

    expect(screen.getByLabelText('Rows per page')).toHaveTextContent('All')
  })

  it('server mode: arriving page data does not reset the parent to page 1', () => {
    const onPaginationChange = vi.fn()
    const { rerender } = render(
      <DataTable
        data={[{ id: '1', name: 'Page one', city: 'Austin' }]}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enableColumnVisibility={false}
        showSearch={false}
        manualPagination
        pageCount={2}
        rowCount={26}
        pagination={{ pageIndex: 1, pageSize: 25 }}
        onPaginationChange={onPaginationChange}
      />,
    )

    rerender(
      <DataTable
        data={[{ id: '26', name: 'Page two', city: 'Dallas' }]}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enableColumnVisibility={false}
        showSearch={false}
        manualPagination
        pageCount={2}
        rowCount={26}
        pagination={{ pageIndex: 1, pageSize: 25 }}
        onPaginationChange={onPaginationChange}
      />,
    )

    expect(screen.getByText('Page two')).toBeInTheDocument()
    expect(screen.getByText(/Page 2 of 2/)).toBeInTheDocument()
    expect(onPaginationChange).not.toHaveBeenCalled()
  })

  it('server mode: pager survives an empty page when total is non-zero', () => {
    render(
      <DataTable
        data={[]}
        columns={columns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enableColumnVisibility={false}
        showSearch={false}
        manualPagination
        pageCount={3}
        rowCount={51}
        pagination={{ pageIndex: 2, pageSize: 25 }}
        emptyState={<div>No results on this page</div>}
      />,
    )

    expect(screen.getByText('No results on this page')).toBeInTheDocument()
    expect(screen.getByText(/51 rows/)).toBeInTheDocument()
    expect(screen.getByText(/Page 3 of 3/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Go to first page' })).toBeEnabled()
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

  it('activates a row on click and Enter, and ignores controls inside the row', async () => {
    const user = userEvent.setup()
    const onRowActivate = vi.fn()
    const onAction = vi.fn()
    const actionColumns: ColumnDef<Row>[] = [
      ...columns,
      {
        id: 'actions',
        cell: ({ row }) => (
          <button type="button" onClick={onAction}>
            Edit {row.original.name}
          </button>
        ),
      },
    ]
    render(
      <DataTable
        data={rows}
        columns={actionColumns}
        getRowId={(r) => r.id}
        accessibleName="Clinics"
        enablePagination={false}
        enableColumnVisibility={false}
        showSearch={false}
        onRowActivate={onRowActivate}
      />,
    )

    await user.click(screen.getByText('Alpha Clinic'))
    expect(onRowActivate).toHaveBeenCalledWith(rows[0])

    await user.click(screen.getByRole('button', { name: 'Edit Alpha Clinic' }))
    expect(onAction).toHaveBeenCalledTimes(1)
    expect(onRowActivate).toHaveBeenCalledTimes(1)

    onRowActivate.mockClear()
    screen.getByRole('row', { name: /Beta Hearing/ }).focus()
    await user.keyboard('{Enter}')
    expect(onRowActivate).toHaveBeenCalledWith(rows[1])

    onRowActivate.mockClear()
    screen.getByRole('button', { name: 'Edit Beta Hearing' }).focus()
    await user.keyboard('{Enter}')
    expect(onRowActivate).not.toHaveBeenCalled()
  })

  it('leaves rows unchanged when row activation is omitted', () => {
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
    expect(screen.getByRole('row', { name: /Alpha Clinic/ })).not.toHaveAttribute('tabindex')
  })
})
