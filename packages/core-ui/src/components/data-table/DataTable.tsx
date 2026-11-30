'use client'

import './types.js'

import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type ColumnFiltersState,
  type OnChangeFn,
  type PaginationState,
  type SortingState,
  type VisibilityState,
} from '@tanstack/react-table'
import { DataTablePagination } from './DataTablePagination.js'
import { DataTableViewOptions } from './DataTableViewOptions.js'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'
import * as React from 'react'

export type DataTableProps<TData> = {
  data: TData[]
  columns: ColumnDef<TData, unknown>[]
  getRowId: (row: TData) => string
  accessibleName: string

  enableSorting?: boolean
  enablePagination?: boolean
  enableColumnVisibility?: boolean
  enableGlobalFilter?: boolean

  pageSize?: number
  pageSizeOptions?: number[]
  /** Override the numeric label in the page-size select (e.g. `-1` → `All`). */
  pageSizeLabels?: Record<number, string>
  pagination?: PaginationState
  onPaginationChange?: OnChangeFn<PaginationState>

  sorting?: SortingState
  onSortingChange?: OnChangeFn<SortingState>
  initialSorting?: SortingState

  columnFilters?: ColumnFiltersState
  onColumnFiltersChange?: OnChangeFn<ColumnFiltersState>

  columnVisibility?: VisibilityState
  onColumnVisibilityChange?: OnChangeFn<VisibilityState>
  initialColumnVisibility?: VisibilityState

  globalFilter?: string
  onGlobalFilterChange?: (value: string) => void
  showSearch?: boolean
  searchPlaceholder?: string

  /** Left-side filters and controls (after search). */
  toolbar?: React.ReactNode
  /** Right-side actions (e.g. Add), before column visibility. */
  toolbarEnd?: React.ReactNode
  emptyState?: React.ReactNode
  isLoading?: boolean
  /** Quiet refetch (page turn). Table stays visible; pager is aria-busy. */
  isFetching?: boolean
  loadingState?: React.ReactNode
  className?: string
  stickyHeader?: boolean
  /**
   * Stretch to the parent height and scroll rows inside the table card
   * (parent must establish a height, e.g. flex-1 min-h-0 in a viewport-sized column).
   */
  fillHeight?: boolean

  /**
   * Server-driven paging/sort/filter. `data` is the current page only.
   * Caller owns `pagination`, `sorting`, and `globalFilter`.
   */
  manualPagination?: boolean
  pageCount?: number
  rowCount?: number
  manualSorting?: boolean
  manualFiltering?: boolean
  /** Extra row under a data row (e.g. invoice line-item expand). Return null to skip. */
  renderSubRow?: (row: TData) => React.ReactNode
  /**
   * Click or Enter on a row. Clicks and keydowns that start on a button, link,
   * or other control are ignored. Omit it and rows stay as they are today.
   */
  onRowActivate?: (row: TData) => void
}

function isRowActivationIgnored(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return (
    target.closest(
      'button, a, input, textarea, select, [role="checkbox"], [role="menuitem"], [role="switch"]',
    ) != null
  )
}

export function DataTable<TData>({
  data,
  columns,
  getRowId,
  accessibleName,
  enableSorting = true,
  enablePagination = true,
  enableColumnVisibility = true,
  enableGlobalFilter = true,
  pageSize = 25,
  pageSizeOptions = [10, 25, 50],
  pageSizeLabels,
  pagination: controlledPagination,
  onPaginationChange,
  sorting: controlledSorting,
  onSortingChange,
  initialSorting = [],
  columnFilters: controlledColumnFilters,
  onColumnFiltersChange,
  columnVisibility: controlledVisibility,
  onColumnVisibilityChange,
  initialColumnVisibility,
  globalFilter: controlledGlobalFilter,
  onGlobalFilterChange,
  showSearch = true,
  searchPlaceholder = 'Search…',
  toolbar,
  toolbarEnd,
  emptyState,
  isLoading = false,
  isFetching = false,
  loadingState,
  className,
  stickyHeader = true,
  fillHeight = false,
  manualPagination = false,
  pageCount,
  rowCount,
  manualSorting = false,
  manualFiltering = false,
  renderSubRow,
  onRowActivate,
}: DataTableProps<TData>) {
  const [internalSorting, setInternalSorting] = React.useState<SortingState>(initialSorting)
  const [internalColumnFilters, setInternalColumnFilters] = React.useState<ColumnFiltersState>([])
  const [internalVisibility, setInternalVisibility] = React.useState<VisibilityState>(
    initialColumnVisibility ?? {},
  )
  const [internalPagination, setInternalPagination] = React.useState<PaginationState>({
    pageIndex: 0,
    pageSize,
  })
  const [internalGlobalFilter, setInternalGlobalFilter] = React.useState('')

  const sorting = controlledSorting ?? internalSorting
  const setSorting = onSortingChange ?? setInternalSorting
  const columnFilters = controlledColumnFilters ?? internalColumnFilters
  const setColumnFilters = onColumnFiltersChange ?? setInternalColumnFilters
  const columnVisibility = controlledVisibility ?? internalVisibility
  const setColumnVisibility = onColumnVisibilityChange ?? setInternalVisibility
  const pagination = controlledPagination ?? internalPagination
  const setPagination = onPaginationChange ?? setInternalPagination
  const globalFilter = controlledGlobalFilter ?? internalGlobalFilter
  const setGlobalFilter = onGlobalFilterChange ?? setInternalGlobalFilter

  // Keep page size prop in sync when uncontrolled.
  React.useEffect(() => {
    if (controlledPagination != null) return
    setInternalPagination((prev) =>
      prev.pageSize === pageSize ? prev : { ...prev, pageSize, pageIndex: 0 },
    )
  }, [pageSize, controlledPagination])

  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => getRowId(row),
    state: {
      sorting,
      columnFilters,
      columnVisibility,
      pagination,
      globalFilter: enableGlobalFilter ? globalFilter : undefined,
    },
    onSortingChange: enableSorting ? setSorting : undefined,
    onColumnFiltersChange: setColumnFilters,
    onColumnVisibilityChange: setColumnVisibility,
    onPaginationChange: enablePagination ? setPagination : undefined,
    onGlobalFilterChange: enableGlobalFilter
      ? (updater) => {
          const next = typeof updater === 'function' ? updater(globalFilter) : updater
          setGlobalFilter(next)
        }
      : undefined,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: enableSorting && !manualSorting ? getSortedRowModel() : undefined,
    getFilteredRowModel: manualFiltering ? undefined : getFilteredRowModel(),
    getPaginationRowModel:
      enablePagination && !manualPagination ? getPaginationRowModel() : undefined,
    manualPagination,
    // Server pages already own pageIndex. Resetting on every `data` swap
    // sends the parent back to page 1 and the table never leaves page 1.
    autoResetPageIndex: !manualPagination,
    pageCount: manualPagination ? (pageCount ?? -1) : undefined,
    rowCount: manualPagination ? rowCount : undefined,
    manualSorting,
    manualFiltering,
    enableSorting,
    enableGlobalFilter,
    globalFilterFn: 'includesString',
  })

  const colCount = table.getVisibleLeafColumns().length

  if (isLoading) {
    return (
      <div className={cn('flex flex-col gap-4', className)}>
        {loadingState ?? (
          <div className="space-y-3">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-64 w-full" />
          </div>
        )}
      </div>
    )
  }

  const chrome =
    toolbar != null ||
    toolbarEnd != null ||
    (enableGlobalFilter && showSearch) ||
    enableColumnVisibility ? (
      <div className="flex shrink-0 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex min-w-0 flex-1 flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          {enableGlobalFilter && showSearch ? (
            <Input
              value={globalFilter}
              onChange={(e) => setGlobalFilter(e.target.value)}
              placeholder={searchPlaceholder}
              className="h-9 w-full sm:max-w-xs"
              aria-label={`Search ${accessibleName}`}
            />
          ) : null}
          {toolbar}
        </div>
        {toolbarEnd != null || enableColumnVisibility ? (
          <div className="flex flex-wrap items-end gap-2">
            {toolbarEnd}
            {enableColumnVisibility ? <DataTableViewOptions table={table} /> : null}
          </div>
        ) : null}
      </div>
    ) : null

  return (
    <div
      className={cn(
        'flex w-full min-w-0 flex-col gap-4',
        fillHeight && 'h-full min-h-0',
        className,
      )}
    >
      {chrome}

      {/*
        w-max min-w-full: grow with column content so overflow-x scrolls inside the table
        card instead of compressing every column to fit the viewport.
      */}
      <div className={cn(fillHeight && 'min-h-0 flex-1')}>
        <Table
          accessibleName={accessibleName}
          className="w-max min-w-full"
          containerClassName="min-w-0"
          fillHeight={fillHeight}
          aria-busy={isFetching || undefined}
        >
          <TableHeader sticky={stickyHeader}>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header) => {
                  const sticky = header.column.columnDef.meta?.sticky
                  return (
                    <TableHead
                      key={header.id}
                      colSpan={header.colSpan}
                      sticky={sticky}
                      className={header.column.getCanSort() ? 'select-none' : undefined}
                    >
                      {header.isPlaceholder
                        ? null
                        : flexRender(header.column.columnDef.header, header.getContext())}
                    </TableHead>
                  )
                })}
              </TableRow>
            ))}
          </TableHeader>
          <TableBody>
            {table.getRowModel().rows.length > 0 ? (
              table.getRowModel().rows.map((row) => {
                const sub = renderSubRow?.(row.original)
                return (
                  <React.Fragment key={row.id}>
                    <TableRow
                      tabIndex={onRowActivate != null ? 0 : undefined}
                      className={onRowActivate != null ? 'cursor-pointer' : undefined}
                      onClick={
                        onRowActivate != null
                          ? (event) => {
                              if (isRowActivationIgnored(event.target)) return
                              onRowActivate(row.original)
                            }
                          : undefined
                      }
                      onKeyDown={
                        onRowActivate != null
                          ? (event) => {
                              if (event.key !== 'Enter' || isRowActivationIgnored(event.target)) {
                                return
                              }
                              event.preventDefault()
                              onRowActivate(row.original)
                            }
                          : undefined
                      }
                    >
                      {row.getVisibleCells().map((cell) => {
                        const sticky = cell.column.columnDef.meta?.sticky
                        return (
                          <TableCell key={cell.id} sticky={sticky}>
                            {flexRender(cell.column.columnDef.cell, cell.getContext())}
                          </TableCell>
                        )
                      })}
                    </TableRow>
                    {sub != null ? (
                      <TableRow className="bg-muted/30 hover:bg-muted/30">
                        <TableCell colSpan={Math.max(colCount, 1)} className="p-0">
                          {sub}
                        </TableCell>
                      </TableRow>
                    ) : null}
                  </React.Fragment>
                )
              })
            ) : (
              <TableRow>
                <TableCell colSpan={Math.max(colCount, 1)} className="h-24 whitespace-normal">
                  {emptyState ?? (
                    <div className="text-muted-foreground text-center text-sm">No results.</div>
                  )}
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>

      {enablePagination ? (
        <div className="shrink-0">
          <DataTablePagination
            table={table}
            pageSizeOptions={pageSizeOptions}
            pageSizeLabels={pageSizeLabels}
            isFetching={isFetching}
          />
        </div>
      ) : null}
    </div>
  )
}
