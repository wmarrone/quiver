'use client'

import type { Table } from '@tanstack/react-table'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ChevronsLeftIcon,
  ChevronsRightIcon,
} from 'lucide-react'

type DataTablePaginationProps<TData> = {
  table: Table<TData>
  pageSizeOptions?: number[]
  pageSizeLabels?: Record<number, string>
  isFetching?: boolean
}

export function DataTablePagination<TData>({
  table,
  pageSizeOptions = [10, 25, 50],
  pageSizeLabels,
  isFetching = false,
}: DataTablePaginationProps<TData>) {
  const pageCount = table.getPageCount()
  const options = table.options
  const total =
    options.manualPagination === true
      ? (options.rowCount ?? 0)
      : table.getFilteredRowModel().rows.length
  if (total === 0) return null

  const pageIndex = table.getState().pagination.pageIndex
  const pageSize = table.getState().pagination.pageSize
  const pagerDisabled = isFetching

  return (
    <div
      className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between"
      aria-busy={isFetching || undefined}
    >
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {total} row{total === 1 ? '' : 's'}
        {pageCount > 1 ? ` · Page ${pageIndex + 1} of ${pageCount}` : null}
      </p>
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex items-center gap-2">
          <Label htmlFor="data-table-page-size" className="text-sm font-medium whitespace-nowrap">
            Rows per page
          </Label>
          <Select
            value={`${pageSize}`}
            onValueChange={(value) => {
              const nextSize = Number(value)
              // setPageSize clamps to ≥1, which would drop a labeled All sentinel.
              table.setPagination({ pageIndex: 0, pageSize: nextSize })
            }}
            disabled={pagerDisabled}
          >
            <SelectTrigger size="sm" className="w-24" id="data-table-page-size">
              <SelectValue placeholder={pageSizeLabels?.[pageSize] ?? pageSize} />
            </SelectTrigger>
            <SelectContent side="top">
              <SelectGroup>
                {pageSizeOptions.map((size) => (
                  <SelectItem key={size} value={`${size}`}>
                    {pageSizeLabels?.[size] ?? size}
                  </SelectItem>
                ))}
              </SelectGroup>
            </SelectContent>
          </Select>
        </div>
        {pageCount > 1 ? (
          <div className="flex items-center gap-1">
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="hidden size-8 lg:flex"
              onClick={() => table.setPageIndex(0)}
              disabled={pagerDisabled || !table.getCanPreviousPage()}
            >
              <span className="sr-only">Go to first page</span>
              <ChevronsLeftIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              onClick={() => table.previousPage()}
              disabled={pagerDisabled || !table.getCanPreviousPage()}
            >
              <span className="sr-only">Go to previous page</span>
              <ChevronLeftIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-8"
              onClick={() => table.nextPage()}
              disabled={pagerDisabled || !table.getCanNextPage()}
            >
              <span className="sr-only">Go to next page</span>
              <ChevronRightIcon className="size-4" />
            </Button>
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="hidden size-8 lg:flex"
              onClick={() => table.setPageIndex(pageCount - 1)}
              disabled={pagerDisabled || !table.getCanNextPage()}
            >
              <span className="sr-only">Go to last page</span>
              <ChevronsRightIcon className="size-4" />
            </Button>
          </div>
        ) : null}
      </div>
    </div>
  )
}
