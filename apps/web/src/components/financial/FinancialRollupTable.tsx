import { useEffect, useMemo, useState, type ReactNode } from 'react'
import type { FinancialRollupNode, FinancialRollupNodeKind } from '@quiver/types'
import { definitionById } from '@quiver/definitions'
import {
  Table,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { Tree, TreeItem } from '@quiver/core-ui/components/ui/tree'
import { Filter, Folder, FolderOpen, MapPin } from 'lucide-react'
import { Link } from 'react-router-dom'
import { formatUsdFromCents } from '@/lib/format'
import { netDeliveredCents } from '@/lib/financial/netDelivered'

const NET_DELIVERED_HELP = definitionById('financial.net-delivered').plainLanguage

function kindSubtitle(kind: FinancialRollupNodeKind): string | undefined {
  switch (kind) {
    case 'root':
      return 'Total'
    case 'network':
      return 'Network'
    case 'practice':
      return 'Practice'
    case 'operating_unit':
      return 'Operating unit'
    case 'location':
      return 'Location'
    case 'unattributed':
      return 'Unattributed'
    default:
      return undefined
  }
}

function rowIcon(kind: FinancialRollupNodeKind, open: boolean): ReactNode {
  if (kind === 'location' || kind === 'unattributed') return <MapPin />
  return open ? <FolderOpen /> : <Folder />
}

function buildTreeRows(rows: FinancialRollupNode[]): {
  roots: FinancialRollupNode[]
  childrenByParent: Map<string, FinancialRollupNode[]>
} {
  const childrenByParent = new Map<string, FinancialRollupNode[]>()
  const roots: FinancialRollupNode[] = []
  for (const row of rows) {
    if (row.parentId == null) {
      roots.push(row)
      continue
    }
    const list = childrenByParent.get(row.parentId) ?? []
    list.push(row)
    childrenByParent.set(row.parentId, list)
  }
  for (const list of childrenByParent.values()) {
    list.sort((a, b) => a.name.localeCompare(b.name))
  }
  roots.sort((a, b) => a.name.localeCompare(b.name))
  return { roots, childrenByParent }
}

function MoneyCells({ row, emphasize }: { row: FinancialRollupNode; emphasize: boolean }) {
  const valueClass = emphasize
    ? 'text-foreground text-sm font-semibold tabular-nums tracking-tight'
    : 'text-foreground/90 text-sm font-semibold tabular-nums tracking-tight'
  return (
    <>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(row.invoicedCents)}
      </TableCell>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(row.deliveredCents)}
      </TableCell>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(netDeliveredCents(row.deliveredCents, row.adjustmentCents))}
      </TableCell>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(row.deliveredUnverifiedCents)}
      </TableCell>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(row.collectedCents)}
      </TableCell>
      <TableCell size="compact" align="right" className={valueClass}>
        {formatUsdFromCents(row.adjustmentCents)}
      </TableCell>
    </>
  )
}

function RollupTreeBranch({
  row,
  childrenByParent,
  expandedIds,
  practiceViewHref,
}: {
  row: FinancialRollupNode
  childrenByParent: Map<string, FinancialRollupNode[]>
  expandedIds: readonly string[]
  practiceViewHref?: (slug: string) => string
}) {
  const children = childrenByParent.get(row.id) ?? []
  const isLeaf = children.length === 0
  const open = expandedIds.includes(row.id)
  const subtitle =
    row.unattributed && row.kind === 'unattributed'
      ? 'No location on the invoice'
      : kindSubtitle(row.kind)

  return (
    <TreeItem
      id={row.id}
      isLeaf={isLeaf}
      icon={rowIcon(row.kind, open)}
      label={
        <div className="flex w-full min-w-0 items-center gap-1">
          <div className="flex min-w-0 flex-1 flex-col">
            <span className="truncate font-medium" title={row.name}>
              {row.name}
            </span>
            {subtitle != null ? (
              <span className="text-muted-foreground truncate text-xs font-normal">{subtitle}</span>
            ) : null}
          </div>
          {practiceViewHref != null && row.kind === 'practice' && row.slug != null ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Link
                  to={practiceViewHref(row.slug)}
                  aria-label={`View ${row.name}`}
                  className="text-muted-foreground hover:text-foreground ml-auto inline-flex size-6 shrink-0 items-center justify-center rounded-sm"
                  onClick={(event) => event.stopPropagation()}
                  onKeyDown={(event) => event.stopPropagation()}
                >
                  <Filter className="size-3.5" aria-hidden />
                </Link>
              </TooltipTrigger>
              <TooltipContent>Filter to this practice</TooltipContent>
            </Tooltip>
          ) : null}
        </div>
      }
      cells={
        <MoneyCells row={row} emphasize={row.kind === 'location' || row.kind === 'unattributed'} />
      }
    >
      {children.map((child) => (
        <RollupTreeBranch
          key={child.id}
          row={child}
          childrenByParent={childrenByParent}
          expandedIds={expandedIds}
          practiceViewHref={practiceViewHref}
        />
      ))}
    </TreeItem>
  )
}

export function FinancialRollupTable({
  nodes,
  practiceViewHref,
}: {
  nodes: readonly FinancialRollupNode[]
  practiceViewHref?: (slug: string) => string
}) {
  const rows = useMemo(() => [...nodes], [nodes])
  const parentIds = useMemo(
    () => rows.filter((n) => n.kind !== 'location' && n.kind !== 'unattributed').map((n) => n.id),
    [rows],
  )
  const [expandedIds, setExpandedIds] = useState<string[]>(parentIds)
  const [selectedId, setSelectedId] = useState<string | null>(null)

  useEffect(() => {
    setExpandedIds(parentIds)
  }, [parentIds])

  const { roots, childrenByParent } = useMemo(() => buildTreeRows(rows), [rows])

  if (rows.length === 0) {
    return <p className="text-muted-foreground text-sm">No locations in scope for this month.</p>
  }

  return (
    <TooltipProvider>
      <div className="space-y-2">
        <p className="text-muted-foreground text-xs">{NET_DELIVERED_HELP}.</p>
        <Table
          role="treegrid"
          aria-label="Locations by practice and operating unit"
          className="min-w-max"
        >
          <TableHeader sticky>
            <TableRow className="hover:bg-transparent">
              <TableHead sticky="left" size="compact" className="min-w-56">
                Practice / unit / location
              </TableHead>
              <TableHead size="compact" align="right">
                Invoiced
              </TableHead>
              <TableHead size="compact" align="right">
                Delivered
              </TableHead>
              <TableHead size="compact" align="right">
                <Tooltip>
                  <TooltipTrigger asChild>
                    <span className="cursor-help border-b border-dotted border-current">
                      Delivered, after adjustments
                    </span>
                  </TooltipTrigger>
                  <TooltipContent className="max-w-xs">{NET_DELIVERED_HELP}</TooltipContent>
                </Tooltip>
              </TableHead>
              <TableHead size="compact" align="right">
                Unverified
              </TableHead>
              <TableHead size="compact" align="right">
                Collected
              </TableHead>
              <TableHead size="compact" align="right">
                Adjustments
              </TableHead>
            </TableRow>
          </TableHeader>
          <Tree
            variant="table"
            selectedId={selectedId}
            onSelectedIdChange={setSelectedId}
            expandedIds={expandedIds}
            onExpandedIdsChange={setExpandedIds}
          >
            {roots.map((root) => (
              <RollupTreeBranch
                key={root.id}
                row={root}
                childrenByParent={childrenByParent}
                expandedIds={expandedIds}
                practiceViewHref={practiceViewHref}
              />
            ))}
          </Tree>
        </Table>
      </div>
    </TooltipProvider>
  )
}
