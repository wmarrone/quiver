'use client'

import type { Column } from '@tanstack/react-table'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@quiver/core-ui/components/ui/popover'
import { cn } from '@quiver/core-ui/lib/utils'
import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ListFilterIcon, XIcon } from 'lucide-react'

type DataTableColumnHeaderProps<TData, TValue> = {
  column: Column<TData, TValue>
  title: string
  className?: string
}

export function DataTableColumnHeader<TData, TValue>({
  column,
  title,
  className,
}: DataTableColumnHeaderProps<TData, TValue>) {
  const canSort = column.getCanSort()
  const canFilter = column.columnDef.meta?.enableColumnFilter === true
  const sorted = column.getIsSorted()
  const filterValue = (column.getFilterValue() as string | undefined) ?? ''
  const hasFilter = filterValue.trim().length > 0

  if (!canSort && !canFilter) {
    return <div className={cn(className)}>{title}</div>
  }

  return (
    <div className={cn('flex items-center gap-1', className)}>
      {canSort ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="-ml-2 h-8 gap-1 px-2 font-medium data-[state=open]:bg-accent"
          onClick={() => column.toggleSorting(sorted === 'asc')}
          aria-label={
            sorted === 'asc'
              ? `Sort ${title} descending`
              : sorted === 'desc'
                ? `Clear ${title} sort`
                : `Sort ${title} ascending`
          }
        >
          <span aria-hidden>{title}</span>
          {sorted === 'asc' ? (
            <ArrowUpIcon className="size-3.5" aria-hidden />
          ) : sorted === 'desc' ? (
            <ArrowDownIcon className="size-3.5" aria-hidden />
          ) : (
            <ArrowUpDownIcon className="text-muted-foreground size-3.5" aria-hidden />
          )}
        </Button>
      ) : (
        <span className="px-1 font-medium">{title}</span>
      )}

      {canFilter ? (
        <Popover>
          <PopoverTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className={cn('size-7', hasFilter && 'text-foreground')}
              aria-label={`Filter ${title}`}
            >
              <ListFilterIcon className={cn('size-3.5', !hasFilter && 'text-muted-foreground')} />
            </Button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-56">
            <div className="flex flex-col gap-2">
              <Label htmlFor={`filter-${column.id}`} className="text-xs">
                Filter {title}
              </Label>
              <div className="flex gap-1">
                <Input
                  id={`filter-${column.id}`}
                  value={filterValue}
                  placeholder={`Search ${title.toLowerCase()}…`}
                  onChange={(e) => column.setFilterValue(e.target.value)}
                  className="h-8"
                />
                {hasFilter ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="size-8 shrink-0"
                    aria-label="Clear filter"
                    onClick={() => column.setFilterValue(undefined)}
                  >
                    <XIcon className="size-3.5" />
                  </Button>
                ) : null}
              </div>
            </div>
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  )
}
