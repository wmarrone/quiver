import { useCdrFeeMappingsQuery, usePutCdrFeeMappingMutation } from '@/hooks/useCdrFeeMappings'
import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import { formatUsdFromCents } from '@/lib/format'
import type { CdrFeeMappingRow, TpaFeeRoleKey } from '@quiver/types'
import { TPA_FEE_ROLES } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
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
import { ArrowDownIcon, ArrowUpIcon } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

const UNMAPPED = '__unmapped__'
const BULK_PLACEHOLDER = '__bulk__'

type SortKey = 'description' | 'lineCount' | 'avgAmountCents'
type SortDir = 'asc' | 'desc'

function feeRoleLabel(key: TpaFeeRoleKey | null): string {
  if (key == null) {
    return 'Unmapped'
  }
  return TPA_FEE_ROLES.find((r) => r.key === key)?.name ?? key
}

function compareRows(a: CdrFeeMappingRow, b: CdrFeeMappingRow, key: SortKey, dir: SortDir): number {
  const sign = dir === 'asc' ? 1 : -1
  if (key === 'description') {
    return sign * a.description.localeCompare(b.description, undefined, { sensitivity: 'base' })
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

export function FeeMappingAdmin() {
  const listQuery = useCdrFeeMappingsQuery()
  const putMutation = usePutCdrFeeMappingMutation()
  const [selected, setSelected] = useState<Set<string>>(() => new Set())
  const [bulkBusy, setBulkBusy] = useState(false)
  const [sortKey, setSortKey] = useState<SortKey>('description')
  const [sortDir, setSortDir] = useState<SortDir>('asc')

  const rows = useMemo(() => {
    const source = listQuery.data?.rows ?? []
    return [...source].sort((a, b) => compareRows(a, b, sortKey, sortDir))
  }, [listQuery.data?.rows, sortKey, sortDir])

  const allDescriptions = useMemo(() => rows.map((r) => r.description), [rows])
  const allSelected = allDescriptions.length > 0 && selected.size === allDescriptions.length
  const someSelected = selected.size > 0 && !allSelected

  function onSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'))
      return
    }
    setSortKey(key)
    setSortDir(key === 'description' ? 'asc' : 'desc')
  }

  function toggleOne(description: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(description)
      else next.delete(description)
      return next
    })
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(allDescriptions) : new Set())
  }

  async function applyBulkRole(feeRole: TpaFeeRoleKey | null) {
    const descriptions = [...selected]
    if (descriptions.length === 0) return
    setBulkBusy(true)
    try {
      const results = await Promise.allSettled(
        descriptions.map((description) => putMutation.mutateAsync({ description, feeRole })),
      )
      const failed = results.filter((r) => r.status === 'rejected').length
      const ok = results.length - failed
      if (failed === 0) {
        toast.success(`Updated role for ${ok} fee description${ok === 1 ? '' : 's'}`)
        setSelected(new Set())
      } else {
        toast.error(`Updated ${ok}, failed ${failed}`)
      }
    } finally {
      setBulkBusy(false)
    }
  }

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError || listQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load fee mappings.
      </p>
    )
  }

  const { mappedCount, totalCount } = listQuery.data
  const busy = putMutation.isPending || bulkBusy

  return (
    <Card>
      <CardHeader>
        <CardTitle>TPA fee mapping</CardTitle>
        <CardDescription>
          Map FEE line-item descriptions to TPA economic roles (fitting fee, testing fee, add-on, or
          ignore). Used by the VCP Planner to compute measured TPA fitting fees and add-on revenue
          from the separate fee invoice posted at fitting. Select multiple rows to map them
          together.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <MappingImpactPanel kind="fee" />
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant="secondary">
            {mappedCount} of {totalCount} mapped
          </Badge>
          {selected.size > 0 ? (
            <>
              <Badge variant="outline">{selected.size} selected</Badge>
              <Select
                value={BULK_PLACEHOLDER}
                disabled={busy}
                onValueChange={(value) => {
                  if (value === BULK_PLACEHOLDER) return
                  const feeRole = value === UNMAPPED ? null : (value as TpaFeeRoleKey)
                  void applyBulkRole(feeRole)
                }}
              >
                <SelectTrigger className="w-[220px]" aria-label="Apply role to selected">
                  <SelectValue placeholder="Apply role to selected…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={BULK_PLACEHOLDER} disabled>
                    Apply role to selected…
                  </SelectItem>
                  <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                  {TPA_FEE_ROLES.map((option) => (
                    <SelectItem key={option.key} value={option.key}>
                      {option.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => setSelected(new Set())}
              >
                Clear selection
              </Button>
            </>
          ) : null}
        </div>
        {rows.length === 0 ? (
          <p className="text-muted-foreground text-sm">
            No FEE line items found yet. Import billing line items (CSV) so fee descriptions appear
            here for mapping.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-10">
                  <Checkbox
                    checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                    onCheckedChange={(value) => toggleAll(value === true)}
                    aria-label="Select all fee descriptions"
                    disabled={busy}
                  />
                </TableHead>
                <SortableHead
                  label="Description"
                  sortKey="description"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={onSort}
                />
                <SortableHead
                  label="Lines"
                  sortKey="lineCount"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={onSort}
                  align="right"
                  className="text-right"
                />
                <SortableHead
                  label="Avg"
                  sortKey="avgAmountCents"
                  activeKey={sortKey}
                  dir={sortDir}
                  onSort={onSort}
                  align="right"
                  className="text-right"
                />
                <TableHead>Role</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow
                  key={row.description}
                  data-state={selected.has(row.description) ? 'selected' : undefined}
                >
                  <TableCell>
                    <Checkbox
                      checked={selected.has(row.description)}
                      onCheckedChange={(value) => toggleOne(row.description, value === true)}
                      aria-label={`Select ${row.description}`}
                      disabled={busy}
                    />
                  </TableCell>
                  <TableCell className="font-medium">{row.description}</TableCell>
                  <TableCell className="text-muted-foreground text-right tabular-nums">
                    {row.lineCount.toLocaleString()}
                  </TableCell>
                  <TableCell className="text-muted-foreground text-right tabular-nums">
                    {formatUsdFromCents(row.avgAmountCents, { maximumFractionDigits: 0 })}
                  </TableCell>
                  <TableCell>
                    <Select
                      value={row.feeRole ?? UNMAPPED}
                      disabled={busy}
                      onValueChange={(value) => {
                        const feeRole = value === UNMAPPED ? null : (value as TpaFeeRoleKey)
                        putMutation.mutate(
                          { description: row.description, feeRole },
                          {
                            onSuccess: () => {
                              toast.success(`Updated role for ${row.description}`)
                            },
                            onError: () =>
                              toast.error(`Failed to update role for ${row.description}`),
                          },
                        )
                      }}
                    >
                      <SelectTrigger
                        className="w-[180px]"
                        aria-label={`Role for ${row.description}`}
                      >
                        <SelectValue>{feeRoleLabel(row.feeRole)}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNMAPPED}>Unmapped</SelectItem>
                        {TPA_FEE_ROLES.map((option) => (
                          <SelectItem key={option.key} value={option.key}>
                            {option.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
