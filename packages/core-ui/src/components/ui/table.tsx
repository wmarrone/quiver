import * as React from 'react'

import { cn } from '@quiver/core-ui/lib/utils'

export type TableEdge = 'start' | 'end' | 'both' | 'none'
export type TableAlign = 'left' | 'center' | 'right'
export type TableCellSize = 'default' | 'compact'
export type TableSticky = 'left' | 'right'

function edgeClass(edge?: TableEdge): string {
  if (edge == null || edge === 'none') return ''
  return cn(
    'border-border',
    (edge === 'start' || edge === 'both') && 'border-l',
    (edge === 'end' || edge === 'both') && 'border-r',
  )
}

function alignClass(align?: TableAlign): string {
  if (align === 'center') return 'text-center'
  if (align === 'right') return 'text-right'
  if (align === 'left') return 'text-left'
  return ''
}

function stickyClass(sticky?: TableSticky): string {
  if (sticky === 'left') return 'bg-background sticky left-0 z-30 border-r'
  if (sticky === 'right') return 'bg-background sticky right-0 z-30 border-l'
  return ''
}

type TableProps = React.ComponentProps<'table'> & {
  /** When set, the inner scroller uses overflow-auto with this max-height (CSS length). */
  maxHeight?: string
  /** Extra classes on the outer card container. */
  containerClassName?: string
}

function Table({ className, maxHeight, containerClassName, ...props }: TableProps) {
  return (
    <div
      data-slot="table-container"
      className={cn(
        'bg-card border-border relative w-full rounded-lg border shadow-sm',
        containerClassName,
      )}
    >
      <div
        className={cn('rounded-lg', maxHeight != null ? 'overflow-auto' : 'overflow-x-auto')}
        style={maxHeight != null ? { maxHeight } : undefined}
      >
        <table
          data-slot="table"
          className={cn('w-full caption-bottom text-sm', className)}
          {...props}
        />
      </div>
    </div>
  )
}

type TableHeaderProps = React.ComponentProps<'thead'> & {
  /** Pin thead to the top of the scroll container. */
  sticky?: boolean
}

function TableHeader({ className, sticky, ...props }: TableHeaderProps) {
  return (
    <thead
      data-slot="table-header"
      className={cn('[&_tr]:border-b', sticky && 'bg-background sticky top-0 z-20', className)}
      {...props}
    />
  )
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return (
    <tbody
      data-slot="table-body"
      className={cn('[&_tr:last-child]:border-0', className)}
      {...props}
    />
  )
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      data-slot="table-footer"
      className={cn('bg-muted/50 border-t font-medium [&>tr]:last:border-b-0', className)}
      {...props}
    />
  )
}

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      data-slot="table-row"
      className={cn(
        'hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors',
        className,
      )}
      {...props}
    />
  )
}

type TableHeadProps = React.ComponentProps<'th'> & {
  size?: TableCellSize
  align?: TableAlign
  edge?: TableEdge
  sticky?: TableSticky
}

function TableHead({ className, size = 'default', align, edge, sticky, ...props }: TableHeadProps) {
  return (
    <th
      data-slot="table-head"
      className={cn(
        'text-foreground whitespace-nowrap align-middle font-medium [&:has([role=checkbox])]:pr-0',
        size === 'compact' ? 'h-8 px-1.5 text-xs' : 'h-10 px-2 text-left',
        alignClass(align),
        edgeClass(edge),
        stickyClass(sticky),
        className,
      )}
      {...props}
    />
  )
}

/** Group band cell for two-tier headers (uppercase section label spanning N columns). */
function TableGroupHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-group-head"
      className={cn(
        'text-muted-foreground border-border h-7 whitespace-nowrap border-b-0 border-l border-r px-2 text-center align-middle text-[10px] font-semibold uppercase tracking-wide',
        className,
      )}
      {...props}
    />
  )
}

type TableCellProps = React.ComponentProps<'td'> & {
  size?: TableCellSize
  align?: TableAlign
  edge?: TableEdge
  sticky?: TableSticky
}

function TableCell({ className, size = 'default', align, edge, sticky, ...props }: TableCellProps) {
  return (
    <td
      data-slot="table-cell"
      className={cn(
        'whitespace-nowrap align-middle [&:has([role=checkbox])]:pr-0',
        size === 'compact' ? 'p-1.5 text-xs' : 'p-2',
        alignClass(align),
        edgeClass(edge),
        stickyClass(sticky),
        className,
      )}
      {...props}
    />
  )
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return (
    <caption
      data-slot="table-caption"
      className={cn('text-muted-foreground mt-4 text-sm', className)}
      {...props}
    />
  )
}

export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableHead,
  TableGroupHead,
  TableRow,
  TableCell,
  TableCaption,
}
