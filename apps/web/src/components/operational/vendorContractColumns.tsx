import { contractTypeName } from '@/components/operational/catalogTypeName'
import { vendorLabel } from '@/components/operational/masterDataLabels'
import { sortBlanksLast } from '@/components/operational/sortBlanksLast'
import type { VendorContractResponse } from '@quiver/types'
import { CONTRACT_STATUS_BY_KEY, nextRentStepDate, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { DataTableColumnHeader, type ColumnDef } from '@quiver/core-ui/components/data-table'
import {
  VendorContractRowActions,
  type VendorContractColumnActions,
} from '@/components/operational/VendorContractRowActions'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Paperclip } from 'lucide-react'

export type { VendorContractColumnActions }

type ContractColumn = ColumnDef<VendorContractResponse>

function ownerLabel(contract: VendorContractResponse): string {
  return contract.scope === 'network' ? 'Network-wide' : contract.ownerName
}

function identityColumns(): ContractColumn[] {
  return [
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
        if (text.trim().length === 0) return '—'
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
  ]
}

function scheduleColumns(): ContractColumn[] {
  return [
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
  ]
}

function nextRentStepColumn(now: Date): ContractColumn {
  return {
    id: 'nextRentStep',
    accessorFn: (c) => nextRentStepDate(c, now),
    sortingFn: sortBlanksLast,
    header: ({ column }) => <DataTableColumnHeader column={column} title="Next rent step" />,
    cell: ({ row }) => nextRentStepDate(row.original, now) ?? '',
    meta: { label: 'Next rent step' },
  }
}

function ownerColumn(): ContractColumn {
  return {
    id: 'owner',
    accessorFn: (c) => ownerLabel(c),
    header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
    cell: ({ row }) => ownerLabel(row.original),
    meta: { label: 'Owner' },
  }
}

function statusColumns(): ContractColumn[] {
  return [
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
          <Badge variant="secondary">
            {CONTRACT_STATUS_BY_KEY.get(c.status)?.name ?? c.status}
          </Badge>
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
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5">
          <Paperclip className="size-3.5" aria-hidden />
          <span>{row.original.documentCount}</span>
          {row.original.hasPendingDocument ? <Badge variant="outline">Pending</Badge> : null}
        </span>
      ),
      meta: { label: 'Doc' },
    },
  ]
}

function actionsColumn(actions: VendorContractColumnActions): ContractColumn {
  return {
    id: 'actions',
    enableSorting: false,
    header: () => <span className="sr-only">Actions</span>,
    cell: ({ row }) => <VendorContractRowActions contract={row.original} actions={actions} />,
    meta: { label: 'Actions' },
  }
}

/**
 * Column order: Type, Description, Vendor, End date, Renewal date, Auto-renew,
 * Upcoming due date (QVR-295, not added here), Next rent step, Owner, Scope,
 * Status, Active, Doc, Actions.
 */
export function buildVendorContractColumns(args: {
  hideOwner: boolean
  now?: Date
  actions: VendorContractColumnActions
}): ContractColumn[] {
  const now = args.now ?? new Date()
  const columns = [...identityColumns(), ...scheduleColumns(), nextRentStepColumn(now)]
  if (!args.hideOwner) columns.push(ownerColumn())
  columns.push(...statusColumns(), actionsColumn(args.actions))
  return columns
}
