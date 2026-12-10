import { contractTypeName } from '@/components/operational/catalogTypeName'
import { vendorLabel } from '@/components/operational/masterDataLabels'
import { OpsDueDateCell } from '@/components/operational/OpsDueDateCell'
import { sortBlanksLast } from '@/components/operational/sortBlanksLast'
import { upcomingContractDue } from '@/components/operational/upcomingDueDate'
import { DataTableColumnHeader, type ColumnDef } from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import type { VendorContractResponse } from '@quiver/types'
import { CONTRACT_STATUS_BY_KEY, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { Paperclip } from 'lucide-react'

export type VendorContractColumnActions = {
  onDocs: (contract: VendorContractResponse) => void
  onCredentials: (contract: VendorContractResponse) => void
  onEdit: (contract: VendorContractResponse) => void
  onDeactivate: (contract: VendorContractResponse) => void
}

export type BuildVendorContractColumnsOptions = {
  hideOwner: boolean
  actions: VendorContractColumnActions
}

function ownerLabel(c: VendorContractResponse): string {
  return c.scope === 'network' ? 'Network-wide' : c.ownerName
}

// Shared R16 contracts order: Type, Description, Vendor, End date, Renewal date, Auto-renew,
// Upcoming due date, [Next rent step — QVR-200 slot], Owner (hidden in scoped views),
// Scope, Status, Active, Doc, Actions.
const LEADING_CONTRACT_COLUMNS: ColumnDef<VendorContractResponse>[] = [
  {
    id: 'type',
    accessorFn: (c) => contractTypeName(c.contractType, c.contractTypeUnknown),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Type" />,
    cell: ({ row }) => (
      <span className="font-medium">
        {contractTypeName(row.original.contractType, row.original.contractTypeUnknown)}
      </span>
    ),
    meta: { label: 'Type' },
  },
  {
    id: 'description',
    accessorFn: (c) => c.description,
    sortingFn: sortBlanksLast,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Description" />,
    cell: ({ row }) => {
      const text = row.original.description ?? ''
      const trimmed = text.trim()
      if (trimmed.length === 0) return '—'
      return (
        <span className="block max-w-xs truncate" title={text}>
          {text}
        </span>
      )
    },
    meta: { label: 'Description' },
  },
  {
    id: 'vendor',
    accessorFn: (c) => vendorLabel(c.vendorName, c.vendorDeactivated),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Vendor" />,
    cell: ({ row }) => (
      <span data-slug={row.original.vendorSlug}>
        {vendorLabel(row.original.vendorName, row.original.vendorDeactivated)}
      </span>
    ),
    meta: { label: 'Vendor' },
  },
  {
    id: 'endDate',
    accessorFn: (c) => c.endDate,
    sortingFn: sortBlanksLast,
    header: ({ column }) => <DataTableColumnHeader column={column} title="End date" />,
    cell: ({ row }) => row.original.endDate ?? '—',
    meta: { label: 'End date' },
  },
  {
    id: 'renewalDate',
    accessorFn: (c) => c.renewalDate,
    sortingFn: sortBlanksLast,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Renewal date" />,
    cell: ({ row }) => row.original.renewalDate ?? '—',
    meta: { label: 'Renewal date' },
  },
  {
    id: 'autoRenew',
    accessorFn: (c) => (c.autoRenew ? 'Yes' : ''),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Auto-renew" />,
    cell: ({ row }) => (row.original.autoRenew ? 'Yes' : ''),
    meta: { label: 'Auto-renew' },
  },
  {
    id: 'upcomingDue',
    accessorFn: (c) => upcomingContractDue(c)?.isoDate ?? null,
    sortingFn: sortBlanksLast,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Upcoming due date" />,
    cell: ({ row }) => {
      const due = upcomingContractDue(row.original)
      return (
        <OpsDueDateCell
          dueDate={due?.isoDate ?? null}
          deactivatedAt={row.original.deactivatedAt}
          label={due?.label ?? null}
          statusPrefix={due != null ? `${due.label}:` : ''}
        />
      )
    },
    meta: { label: 'Upcoming due date' },
  },
]

const OWNER_CONTRACT_COLUMN: ColumnDef<VendorContractResponse> = {
  id: 'owner',
  accessorFn: (c) => ownerLabel(c),
  header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
  cell: ({ row }) => ownerLabel(row.original),
  meta: { label: 'Owner' },
}

const TRAILING_CONTRACT_COLUMNS: ColumnDef<VendorContractResponse>[] = [
  {
    id: 'scope',
    accessorFn: (c) => OPS_SCOPE_BY_KEY.get(c.scope)?.name ?? c.scope,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Scope" />,
    cell: ({ row }) => OPS_SCOPE_BY_KEY.get(row.original.scope)?.name ?? row.original.scope,
    meta: { label: 'Scope' },
  },
  {
    id: 'status',
    accessorFn: (c) =>
      c.status != null ? (CONTRACT_STATUS_BY_KEY.get(c.status)?.name ?? c.status) : '',
    header: ({ column }) => <DataTableColumnHeader column={column} title="Status" />,
    cell: ({ row }) => {
      const c = row.original
      return c.status != null ? (
        <Badge variant="secondary">{CONTRACT_STATUS_BY_KEY.get(c.status)?.name ?? c.status}</Badge>
      ) : (
        '—'
      )
    },
    meta: { label: 'Status' },
  },
  {
    id: 'active',
    accessorFn: (c) => (c.deactivatedAt != null ? 'Deactivated' : 'Active'),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Active" />,
    cell: ({ row }) =>
      row.original.deactivatedAt != null ? (
        <Badge variant="outline">Deactivated</Badge>
      ) : (
        <Badge>Active</Badge>
      ),
    meta: { label: 'Active' },
  },
  {
    id: 'doc',
    accessorFn: (c) => c.documentCount,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Doc" />,
    cell: ({ row }) => {
      const c = row.original
      return (
        <span className="inline-flex items-center gap-1.5">
          <Paperclip className="size-3.5" aria-hidden />
          <span>{c.documentCount}</span>
          {c.hasPendingDocument ? <Badge variant="outline">Pending</Badge> : null}
        </span>
      )
    },
    meta: { label: 'Doc' },
  },
]

function buildActionsColumn(
  actions: VendorContractColumnActions,
): ColumnDef<VendorContractResponse> {
  return {
    id: 'actions',
    enableSorting: false,
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => {
      const c = row.original
      return (
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={c.deactivatedAt != null}
            onClick={() => actions.onDocs(c)}
          >
            Docs
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={c.deactivatedAt != null}
            onClick={() => actions.onCredentials(c)}
          >
            Credentials
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={c.deactivatedAt != null}
            onClick={() => actions.onEdit(c)}
          >
            Edit
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={c.deactivatedAt != null}
            onClick={() => actions.onDeactivate(c)}
          >
            Deactivate
          </Button>
        </div>
      )
    },
    meta: { label: 'Actions' },
  }
}

export function buildVendorContractColumns({
  hideOwner,
  actions,
}: BuildVendorContractColumnsOptions): ColumnDef<VendorContractResponse>[] {
  return [
    ...LEADING_CONTRACT_COLUMNS,
    ...(hideOwner ? [] : [OWNER_CONTRACT_COLUMN]),
    ...TRAILING_CONTRACT_COLUMNS,
    buildActionsColumn(actions),
  ]
}
