import type { TableSticky } from '@quiver/core-ui/components/ui/table'

declare module '@tanstack/react-table' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface ColumnMeta<TData, TValue> {
    /** Display label for column visibility menu (falls back to column id). */
    label?: string
    /** Sticky column edge (uses core-ui TableHead/TableCell sticky). */
    sticky?: TableSticky
    /** Show a text filter control in the column header. */
    enableColumnFilter?: boolean
  }
}

export {}
