import { formatUsdFromCents } from '@/lib/format'
import type { AdjustmentTypeRole, CdrAdjustmentTypeMappingRow } from '@quiver/types'
import { ADJUSTMENT_TYPE_ROLES, isAdjustmentTypeRole } from '@quiver/types'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { cn } from '@quiver/core-ui/lib/utils'
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react'
import { useMemo, useState } from 'react'

const OTHER = '__other__'

type SortKey = 'adjustmentType' | 'rowCount' | 'totalAmountCents'
type SortDir = 'asc' | 'desc'

function roleLabel(role: AdjustmentTypeRole | null): string {
  if (role == null) return 'Other'
  return ADJUSTMENT_TYPE_ROLES.find((item) => item.key === role)?.name ?? role
}

function typeLabel(adjustmentType: string): string {
  return adjustmentType.length > 0 ? adjustmentType : 'No type'
}

function compareRows(
  a: CdrAdjustmentTypeMappingRow,
  b: CdrAdjustmentTypeMappingRow,
  key: SortKey,
  dir: SortDir,
): number {
  const sign = dir === 'asc' ? 1 : -1
  if (key === 'adjustmentType') {
    return sign * typeLabel(a.adjustmentType).localeCompare(typeLabel(b.adjustmentType))
  }
  return sign * (a[key] - b[key])
}

function SortableHead({
  label,
  sortKey,
  activeKey,
  dir,
  onSort,
  className,
  align = 'left',
}: {
  label: string
  sortKey: SortKey
  activeKey: SortKey
  dir: SortDir
  onSort: (key: SortKey) => void
  className?: string
  align?: 'left' | 'right'
}) {
  const active = activeKey === sortKey
  return (
    <TableHead className={className}>
      <button
        type="button"
        className={cn(
          'hover:text-foreground inline-flex items-center gap-1 font-medium',
          align === 'right' && 'w-full justify-end',
          active ? 'text-foreground' : 'text-muted-foreground',
        )}
        onClick={() => onSort(sortKey)}
        aria-label={`Sort by ${label}${active ? `, currently ${dir === 'asc' ? 'ascending' : 'descending'}` : ''}`}
      >
        {label}
        {active ? (
          dir === 'asc' ? (
            <ArrowUpIcon className="size-3.5 shrink-0" aria-hidden />
          ) : (
            <ArrowDownIcon className="size-3.5 shrink-0" aria-hidden />
          )
        ) : null}
      </button>
    </TableHead>
  )
}

export function AdjustmentTypeMappingTable({
  rows,
  pending,
  onRole,
  onClear,
}: {
  rows: readonly CdrAdjustmentTypeMappingRow[]
  pending: boolean
  onRole: (adjustmentType: string, role: AdjustmentTypeRole) => void
  onClear: (slug: string) => void
}) {
  const [sortKey, setSortKey] = useState<SortKey>('adjustmentType')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
  const sorted = useMemo(
    () => [...rows].sort((a, b) => compareRows(a, b, sortKey, sortDir)),
    [rows, sortKey, sortDir],
  )

  function onSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((dir) => (dir === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(key)
    setSortDir(key === 'adjustmentType' ? 'asc' : 'desc')
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <SortableHead
            label="Type"
            sortKey="adjustmentType"
            activeKey={sortKey}
            dir={sortDir}
            onSort={onSort}
          />
          <SortableHead
            label="Rows"
            sortKey="rowCount"
            activeKey={sortKey}
            dir={sortDir}
            onSort={onSort}
            align="right"
            className="text-right"
          />
          <SortableHead
            label="Amount"
            sortKey="totalAmountCents"
            activeKey={sortKey}
            dir={sortDir}
            onSort={onSort}
            align="right"
            className="text-right"
          />
          <TableHead>Example</TableHead>
          <TableHead>Role</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {sorted.map((row) => {
          const label = typeLabel(row.adjustmentType)
          return (
            <TableRow key={row.adjustmentType || '(no type)'}>
              <TableCell className="font-medium">{label}</TableCell>
              <TableCell className="text-muted-foreground text-right tabular-nums">
                {row.rowCount.toLocaleString()}
              </TableCell>
              <TableCell className="text-muted-foreground text-right tabular-nums">
                {formatUsdFromCents(row.totalAmountCents)}
              </TableCell>
              <TableCell className="text-muted-foreground max-w-md">{row.example ?? ''}</TableCell>
              <TableCell>
                {row.adjustmentType.length === 0 ? (
                  'Other'
                ) : (
                  <Select
                    value={row.role ?? OTHER}
                    disabled={pending}
                    onValueChange={(value) => {
                      if (value === OTHER) {
                        if (row.slug != null) onClear(row.slug)
                        return
                      }
                      if (isAdjustmentTypeRole(value)) onRole(row.adjustmentType, value)
                    }}
                  >
                    <SelectTrigger className="w-[200px]" aria-label={`Role for ${label}`}>
                      <SelectValue>{roleLabel(row.role)}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={OTHER}>Other</SelectItem>
                      {ADJUSTMENT_TYPE_ROLES.map((role) => (
                        <SelectItem key={role.key} value={role.key}>
                          {role.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
