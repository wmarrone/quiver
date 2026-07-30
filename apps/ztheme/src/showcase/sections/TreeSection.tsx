import * as React from 'react'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Table,
  TableCell,
  TableGroupHead,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { groupEdge, groupSpans } from '@quiver/core-ui/lib/tableGroups'
import { Tree, TreeItem, TreeItemActions } from '@quiver/core-ui/components/ui/tree'
import {
  FileIcon,
  FolderIcon,
  FolderOpenIcon,
  MapPinIcon,
  MoreHorizontalIcon,
  PencilIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react'
import { DemoGrid, SubTitle } from './ButtonsSection'

function folderIcon(expanded: boolean) {
  return expanded ? <FolderOpenIcon /> : <FolderIcon />
}

const METRIC_COLS =
  'grid w-[min(100%,18rem)] shrink-0 grid-cols-[4.5rem_5.5rem_5rem] items-center gap-x-2'
const ACTIONS_WIDTH = 'w-[4.5rem] shrink-0 justify-end gap-0.5'

type RowMetrics = {
  patients: number
  revenue: string
  status: 'Active' | 'Pending' | 'Inactive'
}

function statusVariant(status: RowMetrics['status']) {
  if (status === 'Active') return 'success' as const
  if (status === 'Pending') return 'warning' as const
  return 'secondary' as const
}

function ColumnHeader() {
  return (
    <div
      className="text-muted-foreground flex items-center gap-1.5 px-2 text-[11px] font-medium uppercase tracking-wide"
      aria-hidden
    >
      <span className="inline-flex size-4 shrink-0" />
      <span className="inline-flex size-4 shrink-0" />
      <span className="min-w-0 flex-1 truncate">Name</span>
      <div className={METRIC_COLS}>
        <span className="text-right">Patients</span>
        <span className="text-right">Revenue</span>
        <span className="text-right">Status</span>
      </div>
      <span className={ACTIONS_WIDTH} />
    </div>
  )
}

function DataRow({
  name,
  subtitle,
  metrics,
  emphasize = false,
}: {
  name: string
  subtitle?: string
  metrics: RowMetrics
  emphasize?: boolean
}) {
  const valueClass = emphasize
    ? 'text-foreground text-right text-sm font-semibold tabular-nums tracking-tight'
    : 'text-foreground/90 text-right text-sm font-semibold tabular-nums tracking-tight'

  return (
    <div className="flex min-w-0 flex-1 items-center gap-2">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate font-medium">{name}</span>
        {subtitle != null ? (
          <span className="text-muted-foreground truncate text-xs font-normal">{subtitle}</span>
        ) : null}
      </span>
      <div className={METRIC_COLS}>
        <span className={valueClass}>{metrics.patients.toLocaleString()}</span>
        <span className={valueClass}>{metrics.revenue}</span>
        <span className="flex justify-end">
          <Badge variant={statusVariant(metrics.status)} className="text-[10px]">
            {metrics.status}
          </Badge>
        </span>
      </div>
    </div>
  )
}

/** Must be invoked as `{rowActions(...)}` so TreeItemActions is a direct TreeItem child. */
function rowActions({
  onEdit,
  onDelete,
  onAdd,
}: {
  onEdit: () => void
  onDelete: () => void
  onAdd?: () => void
}) {
  return (
    <TreeItemActions className={ACTIONS_WIDTH}>
      {onAdd != null ? (
        <Button type="button" variant="ghost" size="icon-xs" aria-label="Add" onClick={onAdd}>
          <PlusIcon />
        </Button>
      ) : null}
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit" onClick={onEdit}>
        <PencilIcon />
      </Button>
      <Button type="button" variant="ghost" size="icon-xs" aria-label="Delete" onClick={onDelete}>
        <Trash2Icon />
      </Button>
    </TreeItemActions>
  )
}

function BasicTreeExample() {
  const [selectedId, setSelectedId] = React.useState<string | null>('clinics')
  const [expandedIds, setExpandedIds] = React.useState<string[]>(['org', 'clinics'])
  const expanded = new Set(expandedIds)

  return (
    <div className="flex flex-col gap-3">
      <DemoGrid label="Basic tree">
        <div className="col-span-full max-w-md rounded-lg border p-2">
          <Tree
            selectedId={selectedId}
            onSelectedIdChange={setSelectedId}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
            aria-label="Organization structure"
          >
            <TreeItem id="org" label="Arrow Audiology" icon={folderIcon(expanded.has('org'))}>
              <TreeItemActions>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Org actions">
                  <MoreHorizontalIcon />
                </Button>
              </TreeItemActions>
              <TreeItem id="clinics" label="Clinics" icon={folderIcon(expanded.has('clinics'))}>
                <TreeItem id="springfield" label="Springfield" icon={<FileIcon />} isLeaf />
                <TreeItem id="columbia" label="Columbia" icon={<FileIcon />} isLeaf />
              </TreeItem>
              <TreeItem id="admin" label="Admin" icon={folderIcon(expanded.has('admin'))}>
                <TreeItem id="billing" label="Billing" icon={<FileIcon />} isLeaf />
                <TreeItem id="users" label="Users" icon={<FileIcon />} isLeaf />
              </TreeItem>
            </TreeItem>
          </Tree>
        </div>
      </DemoGrid>
      <p className="text-muted-foreground text-sm">
        Selected: <span className="text-foreground font-medium">{selectedId ?? 'none'}</span>
        {' · '}
        Expanded:{' '}
        <span className="text-foreground font-medium">{expandedIds.join(', ') || 'none'}</span>
      </p>
    </div>
  )
}

function DataGridTreeExample() {
  const [selectedId, setSelectedId] = React.useState<string | null>('springfield')
  const [expandedIds, setExpandedIds] = React.useState<string[]>(['midwest', 'springfield'])
  const [lastAction, setLastAction] = React.useState<string | null>(null)
  const expanded = new Set(expandedIds)

  const act = (action: string, id: string) => {
    setLastAction(`${action}: ${id}`)
  }

  return (
    <div className="flex flex-col gap-3">
      <SubTitle>Tree data grid</SubTitle>
      <p className="text-muted-foreground text-sm">
        Metrics live in the row label; actions use a direct{' '}
        <code className="text-xs">TreeItemActions</code> child so they stay on the same row. Indent
        only shifts the name column — same pattern as the VCP plan structure tree.
      </p>
      <div className="overflow-x-auto rounded-lg border p-2">
        <div className="min-w-xl">
          <ColumnHeader />
          <Tree
            selectedId={selectedId}
            onSelectedIdChange={setSelectedId}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
            aria-label="Clinic performance"
            className="mt-1"
          >
            <TreeItem
              id="midwest"
              label={
                <DataRow
                  name="Midwest Region"
                  subtitle="Region"
                  metrics={{ patients: 1842, revenue: '$1.24M', status: 'Active' }}
                />
              }
              icon={folderIcon(expanded.has('midwest'))}
            >
              {rowActions({
                onAdd: () => act('add', 'midwest'),
                onEdit: () => act('edit', 'midwest'),
                onDelete: () => act('delete', 'midwest'),
              })}
              <TreeItem
                id="springfield"
                label={
                  <DataRow
                    name="Springfield"
                    subtitle="Clinic"
                    metrics={{ patients: 968, revenue: '$642k', status: 'Active' }}
                    emphasize
                  />
                }
                icon={<MapPinIcon />}
              >
                {rowActions({
                  onAdd: () => act('add', 'springfield'),
                  onEdit: () => act('edit', 'springfield'),
                  onDelete: () => act('delete', 'springfield'),
                })}
                <TreeItem
                  id="dr-chen"
                  label={
                    <DataRow
                      name="Dr. Chen"
                      subtitle="Provider"
                      metrics={{ patients: 412, revenue: '$278k', status: 'Active' }}
                      emphasize
                    />
                  }
                  icon={<FileIcon />}
                  isLeaf
                >
                  {rowActions({
                    onEdit: () => act('edit', 'dr-chen'),
                    onDelete: () => act('delete', 'dr-chen'),
                  })}
                </TreeItem>
                <TreeItem
                  id="dr-patel"
                  label={
                    <DataRow
                      name="Dr. Patel"
                      subtitle="Provider"
                      metrics={{ patients: 556, revenue: '$364k', status: 'Pending' }}
                      emphasize
                    />
                  }
                  icon={<FileIcon />}
                  isLeaf
                >
                  {rowActions({
                    onEdit: () => act('edit', 'dr-patel'),
                    onDelete: () => act('delete', 'dr-patel'),
                  })}
                </TreeItem>
              </TreeItem>
              <TreeItem
                id="columbia"
                label={
                  <DataRow
                    name="Columbia"
                    subtitle="Clinic"
                    metrics={{ patients: 874, revenue: '$598k', status: 'Inactive' }}
                    emphasize
                  />
                }
                icon={<MapPinIcon />}
                isLeaf
              >
                {rowActions({
                  onEdit: () => act('edit', 'columbia'),
                  onDelete: () => act('delete', 'columbia'),
                })}
              </TreeItem>
            </TreeItem>
          </Tree>
        </div>
      </div>
      <p className="text-muted-foreground text-sm">
        Selected: <span className="text-foreground font-medium">{selectedId ?? 'none'}</span>
        {lastAction != null ? (
          <>
            {' · '}
            Last action: <span className="text-foreground font-medium">{lastAction}</span>
          </>
        ) : null}
      </p>
    </div>
  )
}

type BreakoutCol = {
  key: 'patients' | 'revenue' | 'status'
  label: string
  group: 'Volume' | 'Status'
  align?: 'left' | 'right'
}

const breakoutCols: BreakoutCol[] = [
  { key: 'patients', label: 'Patients', group: 'Volume', align: 'right' },
  { key: 'revenue', label: 'Revenue', group: 'Volume', align: 'right' },
  { key: 'status', label: 'Status', group: 'Status', align: 'right' },
]

const breakoutSpans = groupSpans(breakoutCols, (c) => c.group)

function TreegridExample() {
  const [selectedId, setSelectedId] = React.useState<string | null>('springfield')
  const [expandedIds, setExpandedIds] = React.useState<string[]>(['midwest', 'springfield'])
  const expanded = new Set(expandedIds)

  const metricCells = (metrics: RowMetrics, emphasize = false) => {
    const valueClass = emphasize
      ? 'text-foreground font-semibold tabular-nums'
      : 'text-foreground/90 font-semibold tabular-nums'
    return breakoutCols.map((col, i) => {
      const edge = groupEdge(breakoutCols, i, (c) => c.group)
      if (col.key === 'status') {
        return (
          <TableCell key={col.key} align="right" edge={edge} size="compact">
            <Badge variant={statusVariant(metrics.status)} className="text-[10px]">
              {metrics.status}
            </Badge>
          </TableCell>
        )
      }
      return (
        <TableCell key={col.key} align="right" edge={edge} size="compact" className={valueClass}>
          {col.key === 'patients' ? metrics.patients.toLocaleString() : metrics.revenue}
        </TableCell>
      )
    })
  }

  const nameLabel = (name: string, subtitle: string) => (
    <span className="flex min-w-0 flex-col">
      <span className="truncate font-medium">{name}</span>
      <span className="text-muted-foreground truncate text-xs font-normal">{subtitle}</span>
    </span>
  )

  return (
    <div className="flex flex-col gap-3">
      <SubTitle>Treegrid table</SubTitle>
      <p className="text-muted-foreground text-sm">
        <code className="text-xs">Tree variant=&quot;table&quot;</code> renders a{' '}
        <code className="text-xs">tbody</code> inside a grouped{' '}
        <code className="text-xs">role=&quot;treegrid&quot;</code> table — same header language as
        Scenario inputs.
      </p>
      <Table role="treegrid" aria-label="Clinic performance treegrid" className="min-w-max">
        <TableHeader sticky>
          <TableRow className="hover:bg-transparent">
            <TableHead rowSpan={2} sticky="left" size="compact" className="align-bottom">
              Name
            </TableHead>
            {breakoutSpans.map((g) => (
              <TableGroupHead key={g.group} colSpan={g.span}>
                {g.group}
              </TableGroupHead>
            ))}
            <TableHead rowSpan={2} sticky="right" size="compact" className="align-bottom">
              Actions
            </TableHead>
          </TableRow>
          <TableRow className="hover:bg-transparent">
            {breakoutCols.map((col, i) => (
              <TableHead
                key={col.key}
                size="compact"
                align={col.align}
                edge={groupEdge(breakoutCols, i, (c) => c.group)}
              >
                {col.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <Tree
          variant="table"
          selectedId={selectedId}
          onSelectedIdChange={setSelectedId}
          expandedIds={expandedIds}
          onExpandedIdsChange={setExpandedIds}
        >
          <TreeItem
            id="midwest"
            label={nameLabel('Midwest Region', 'Region')}
            icon={folderIcon(expanded.has('midwest'))}
            cells={metricCells({ patients: 1842, revenue: '$1.24M', status: 'Active' })}
          >
            <TreeItemActions>
              <Button type="button" variant="ghost" size="icon-xs" aria-label="Add">
                <PlusIcon />
              </Button>
            </TreeItemActions>
            <TreeItem
              id="springfield"
              label={nameLabel('Springfield', 'Clinic')}
              icon={<MapPinIcon />}
              cells={metricCells({ patients: 968, revenue: '$642k', status: 'Active' }, true)}
            >
              <TreeItemActions>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit">
                  <PencilIcon />
                </Button>
              </TreeItemActions>
              <TreeItem
                id="dr-chen"
                label={nameLabel('Dr. Chen', 'Provider')}
                icon={<FileIcon />}
                isLeaf
                cells={metricCells({ patients: 412, revenue: '$278k', status: 'Active' }, true)}
              >
                <TreeItemActions>
                  <Button type="button" variant="ghost" size="icon-xs" aria-label="Delete">
                    <Trash2Icon />
                  </Button>
                </TreeItemActions>
              </TreeItem>
            </TreeItem>
            <TreeItem
              id="columbia"
              label={nameLabel('Columbia', 'Clinic')}
              icon={<MapPinIcon />}
              isLeaf
              cells={metricCells({ patients: 874, revenue: '$598k', status: 'Inactive' }, true)}
            >
              <TreeItemActions>
                <Button type="button" variant="ghost" size="icon-xs" aria-label="Edit Columbia">
                  <PencilIcon />
                </Button>
              </TreeItemActions>
            </TreeItem>
          </TreeItem>
        </Tree>
      </Table>
      <p className="text-muted-foreground text-sm">
        Selected: <span className="text-foreground font-medium">{selectedId ?? 'none'}</span>
      </p>
    </div>
  )
}

export function TreeSection() {
  return (
    <div className="flex flex-col gap-8">
      <BasicTreeExample />
      <DataGridTreeExample />
      <TreegridExample />
    </div>
  )
}
