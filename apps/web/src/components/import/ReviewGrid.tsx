import type { ImportFieldConfig, RowActionChoice } from '@/components/import/types'
import type {
  ImportBatchResponse,
  ImportChangedField,
  ImportFieldIssue,
  ImportRowResult,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Input } from '@quiver/core-ui/components/ui/input'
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
import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  useReactTable,
} from '@tanstack/react-table'
import { useMemo } from 'react'

type ReviewRow = {
  rowIndex: number
  values: Record<string, string>
  result?: ImportRowResult
  actionChoice?: RowActionChoice
}

type ReviewGridProps = {
  fields: ImportFieldConfig[]
  rows: Record<string, string>[]
  dryRunResult: ImportBatchResponse | null
  actions: Record<number, RowActionChoice>
  onCellChange: (rowIndex: number, fieldKey: string, value: string) => void
  onActionChange: (rowIndex: number, choice: RowActionChoice) => void
  /** When set, hide this field column (e.g. locked equipment category). */
  hiddenFieldKeys?: string[]
  /** Results step: show values without editing action/cells. */
  readOnly?: boolean
}

function issuesForField(issues: ImportFieldIssue[] | undefined, field: string): string | null {
  if (issues == null) return null
  const msgs = issues.filter((i) => i.field === field).map((i) => i.message)
  return msgs.length > 0 ? msgs.join('; ') : null
}

function changedForField(
  changed: ImportChangedField[] | undefined,
  field: string,
): ImportChangedField | undefined {
  return changed?.find((c) => c.field === field)
}

function statusBadge(status: ImportRowResult['status'] | undefined) {
  if (status == null) return <Badge variant="outline">—</Badge>
  if (status === 'ok') return <Badge variant="success">OK</Badge>
  if (status === 'duplicate') return <Badge variant="warning">Duplicate</Badge>
  return <Badge variant="destructive">Error</Badge>
}

const columnHelper = createColumnHelper<ReviewRow>()

export function ReviewGrid({
  fields,
  rows,
  dryRunResult,
  actions,
  onCellChange,
  onActionChange,
  hiddenFieldKeys = [],
  readOnly = false,
}: ReviewGridProps) {
  const hidden = useMemo(() => new Set(hiddenFieldKeys), [hiddenFieldKeys])
  const visibleFields = useMemo(
    () => fields.filter((f) => !hidden.has(f.key)),
    [fields, hidden],
  )

  const resultByIndex = useMemo(() => {
    const map = new Map<number, ImportRowResult>()
    for (const r of dryRunResult?.rows ?? []) {
      map.set(r.rowIndex, r)
    }
    return map
  }, [dryRunResult])

  const data = useMemo<ReviewRow[]>(
    () =>
      rows.map((values, rowIndex) => ({
        rowIndex,
        values,
        result: resultByIndex.get(rowIndex),
        actionChoice: actions[rowIndex],
      })),
    [rows, resultByIndex, actions],
  )

  const columns = useMemo(() => {
    const cols = [
      columnHelper.display({
        id: 'row',
        header: '#',
        cell: (ctx) => (
          <span className="text-muted-foreground tabular-nums">{ctx.row.original.rowIndex + 1}</span>
        ),
      }),
      columnHelper.display({
        id: 'status',
        header: 'Status',
        cell: (ctx) => statusBadge(ctx.row.original.result?.status),
      }),
      columnHelper.display({
        id: 'action',
        header: 'Action',
        cell: (ctx) => {
          const row = ctx.row.original
          const status = row.result?.status
          const choice = row.actionChoice
          const candidates = row.result?.duplicateCandidates ?? []
          const committed = row.result?.action
          if (readOnly) {
            const targetSlug = choice?.targetSlug ?? row.result?.slug
            const fromCandidate =
              targetSlug != null
                ? candidates.find((c) => c.slug === targetSlug)?.name
                : undefined
            const fromRowName =
              typeof row.values.name === 'string' && row.values.name.trim().length > 0
                ? row.values.name.trim()
                : undefined
            const updateSuffix =
              committed === 'update' || choice?.action === 'update'
                ? ` → ${fromCandidate ?? fromRowName ?? '—'}`
                : ''
            return (
              <span className="text-muted-foreground text-xs">
                {committed ?? choice?.action ?? '—'}
                {updateSuffix}
              </span>
            )
          }
          const showAction = status === 'duplicate' || status === 'ok' || status === 'error'
          if (!showAction) return null

          const actionValue =
            choice?.action ?? (status === 'ok' ? 'create' : status === 'error' ? 'skip' : '')

          return (
            <div className="flex min-w-40 flex-col gap-1">
              <Select
                value={actionValue || undefined}
                onValueChange={(v) => {
                  const action = v as RowActionChoice['action']
                  onActionChange(row.rowIndex, {
                    action,
                    targetSlug:
                      action === 'update'
                        ? (choice?.targetSlug ?? candidates[0]?.slug)
                        : undefined,
                  })
                }}
              >
                <SelectTrigger className="h-8 w-full">
                  <SelectValue placeholder="Choose…" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="create">Create</SelectItem>
                  <SelectItem value="skip">Skip</SelectItem>
                  {status === 'duplicate' || candidates.length > 0 ? (
                    <SelectItem value="update">Update</SelectItem>
                  ) : null}
                </SelectContent>
              </Select>
              {choice?.action === 'update' || (actionValue === 'update' && candidates.length > 0) ? (
                <Select
                  value={choice?.targetSlug ?? candidates[0]?.slug}
                  onValueChange={(slug) =>
                    onActionChange(row.rowIndex, { action: 'update', targetSlug: slug })
                  }
                >
                  <SelectTrigger className="h-8 w-full">
                    <SelectValue placeholder="Target" />
                  </SelectTrigger>
                  <SelectContent>
                    {candidates.map((c) => (
                      <SelectItem key={c.slug} value={c.slug}>
                        {c.name} ({c.reason})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : null}
            </div>
          )
        },
      }),
      ...visibleFields.map((field) =>
        columnHelper.display({
          id: field.key,
          header: () => (
            <span title={field.help}>
              {field.label}
              {field.required ? ' *' : ''}
            </span>
          ),
          cell: (ctx) => {
            const row = ctx.row.original
            const value = row.values[field.key] ?? ''
            const issue = issuesForField(row.result?.issues, field.key)
            const changed = changedForField(row.result?.changedFields, field.key)
            return (
              <div className="flex min-w-32 flex-col gap-1">
                <Input
                  className={`h-8 font-mono text-xs ${issue != null ? 'border-destructive bg-destructive/5' : ''}`}
                  value={value}
                  title={issue ?? undefined}
                  aria-invalid={issue != null}
                  readOnly={readOnly}
                  onChange={(e) => onCellChange(row.rowIndex, field.key, e.target.value)}
                />
                {changed != null ? (
                  <Badge variant="info" className="max-w-40 truncate" title={`Was: ${changed.original}`}>
                    was: {changed.original || '∅'}
                  </Badge>
                ) : null}
                {issue != null ? (
                  <span className="text-destructive text-xs" title={issue}>
                    {issue}
                  </span>
                ) : null}
              </div>
            )
          },
        }),
      ),
      columnHelper.display({
        id: 'issues',
        header: 'Issues',
        cell: (ctx) => {
          const issues = ctx.row.original.result?.issues ?? []
          if (issues.length === 0) return null
          return (
            <ul className="text-destructive max-w-56 list-disc pl-4 text-xs">
              {issues.map((i, idx) => (
                <li key={`${i.field}-${idx}`}>
                  {i.field}: {i.message}
                </li>
              ))}
            </ul>
          )
        },
      }),
    ]
    return cols
  }, [visibleFields, onCellChange, onActionChange, readOnly])

  const table = useReactTable({
    data,
    columns,
    getCoreRowModel: getCoreRowModel(),
  })

  return (
    <div className="overflow-x-auto rounded-md border">
      <Table>
        <TableHeader>
          {table.getHeaderGroups().map((hg) => (
            <TableRow key={hg.id}>
              {hg.headers.map((h) => (
                <TableHead key={h.id} className="whitespace-nowrap">
                  {h.isPlaceholder ? null : flexRender(h.column.columnDef.header, h.getContext())}
                </TableHead>
              ))}
            </TableRow>
          ))}
        </TableHeader>
        <TableBody>
          {table.getRowModel().rows.map((row) => {
            const status = row.original.result?.status
            return (
              <TableRow
                key={row.id}
                className={
                  status === 'error'
                    ? 'bg-destructive/5'
                    : status === 'duplicate'
                      ? 'bg-warning-tint/40'
                      : undefined
                }
              >
                {row.getVisibleCells().map((cell) => (
                  <TableCell key={cell.id} className="align-top">
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                ))}
              </TableRow>
            )
          })}
        </TableBody>
      </Table>
    </div>
  )
}
