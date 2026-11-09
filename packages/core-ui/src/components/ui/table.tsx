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

/**
 * Sticky columns match normal cell chrome; a thicker edge border (Excel-style)
 * marks the freeze line. Body cells use card + row hover so they don't look like
 * a separate "row header" block.
 */
function stickyClass(sticky: TableSticky | undefined, variant: 'head' | 'cell'): string {
  if (sticky !== 'left' && sticky !== 'right') return ''
  const edge =
    sticky === 'left'
      ? 'sticky left-0 border-r-2 border-border'
      : 'sticky right-0 border-l-2 border-border'
  if (variant === 'head') {
    // Above sticky body cells when both horizontal + header stickiness apply.
    return cn(edge, 'bg-background z-40')
  }
  // A frozen cell sits over the columns that scroll beneath it, so every state must be opaque.
  // `bg-muted/50` is translucent and let those columns show through on row hover. Mix the same
  // half-strength muted tint onto the card colour instead.
  return cn(
    edge,
    'bg-card z-30 group-hover/row:bg-[color-mix(in_oklab,var(--muted)_50%,var(--card))] group-data-[state=selected]/row:bg-muted',
  )
}

type TableProps = React.ComponentProps<'table'> & {
  /** When set, the inner scroller uses overflow-auto with this max-height (CSS length). */
  maxHeight?: string
  /**
   * Fill the parent height and scroll the table body inside (parent must be a sized
   * flex/grid child with min-h-0). Prefer this over page scroll for dense DataTables.
   */
  fillHeight?: boolean
  /** Extra classes on the outer card container. */
  containerClassName?: string
  /**
   * Accessible name for the table. Rendered as an sr-only caption and used as the
   * scroll region's aria-label when horizontal/vertical overflow is detected.
   */
  accessibleName?: string
}

function Table({
  className,
  maxHeight,
  fillHeight = false,
  containerClassName,
  accessibleName,
  children,
  ...props
}: TableProps) {
  const scrollRef = React.useRef<HTMLDivElement>(null)
  const [overflows, setOverflows] = React.useState(false)

  React.useEffect(() => {
    const el = scrollRef.current
    if (el == null) return

    const check = () => {
      setOverflows(el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1)
    }

    check()
    const ro = new ResizeObserver(check)
    ro.observe(el)
    const table = el.querySelector('table')
    if (table != null) ro.observe(table)
    return () => ro.disconnect()
  }, [])

  const regionLabel =
    accessibleName != null && accessibleName.length > 0
      ? `${accessibleName} (scrollable)`
      : 'Scrollable table'

  const scrollY = fillHeight || maxHeight != null

  return (
    <div
      data-slot="table-container"
      className={cn(
        'bg-card border-border relative w-full rounded-lg border shadow-sm',
        fillHeight && 'flex h-full min-h-0 flex-col',
        containerClassName,
      )}
    >
      <div
        ref={scrollRef}
        className={cn(
          'rounded-lg',
          /* Thin, always-styled bars so wide tables are discoverable (macOS overlay scrollbars stay subtle). */
          '[&::-webkit-scrollbar-thumb]:bg-border [scrollbar-width:thin] [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar]:h-2 [&::-webkit-scrollbar]:w-2',
          fillHeight && 'min-h-0 flex-1',
          scrollY ? 'overflow-auto' : 'overflow-x-auto',
        )}
        style={!fillHeight && maxHeight != null ? { maxHeight } : undefined}
        {...(overflows
          ? {
              role: 'region' as const,
              tabIndex: 0,
              'aria-label': regionLabel,
            }
          : {})}
      >
        <table
          data-slot="table"
          className={cn('w-full caption-bottom text-sm', className)}
          {...props}
        >
          {accessibleName != null && accessibleName.length > 0 ? (
            <TableCaption className="sr-only">{accessibleName}</TableCaption>
          ) : null}
          {children}
        </table>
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
        'group/row hover:bg-muted/50 has-aria-expanded:bg-muted/50 data-[state=selected]:bg-muted border-b transition-colors',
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

function TableHead({
  className,
  size = 'default',
  align,
  edge,
  sticky,
  scope = 'col',
  ...props
}: TableHeadProps) {
  return (
    <th
      data-slot="table-head"
      scope={scope}
      className={cn(
        'text-foreground whitespace-nowrap align-middle font-medium [&:has([role=checkbox])]:pr-0',
        size === 'compact' ? 'h-8 px-1.5 text-xs' : 'h-10 px-2 text-left',
        alignClass(align),
        edgeClass(edge),
        stickyClass(sticky, 'head'),
        className,
      )}
      {...props}
    />
  )
}

/** Group band cell for two-tier headers (uppercase section label spanning N columns). */
function TableGroupHead({ className, scope = 'colgroup', ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      data-slot="table-group-head"
      scope={scope}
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
        stickyClass(sticky, 'cell'),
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
