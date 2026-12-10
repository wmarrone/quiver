import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DeactivateVendorContractDialog } from '@/components/operational/DeactivateVendorContractDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import {
  contractMatchesOpsContext,
  mergeOpsListContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { OPS_LENS_ALL, OpsOuTagFilters } from '@/components/operational/OpsOuTagFilters'
import { OpsOwnerFilter } from '@/components/operational/OpsOwnerFilter'
import { matchesOpsOwnerFilter, opsOwnerLabel } from '@/components/operational/opsOwnerFilter'
import { useOpsOwnerFilter } from '@/components/operational/useOpsOwnerFilter'
import { VendorContractDetailSheet } from '@/components/operational/VendorContractDetailSheet'
import { contractTypeName } from '@/components/operational/catalogTypeName'
import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { sortBlanksLast } from '@/components/operational/sortBlanksLast'
import { useLocationsList } from '@/hooks/useLocations'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { vendorLabel } from '@/components/operational/masterDataLabels'
import type { VendorContractResponse } from '@quiver/types'
import {
  CONTRACT_STATUS_BY_KEY,
  CONTRACT_TYPES,
  OPS_SCOPE_BY_KEY,
  type ContractTypeKey,
} from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { FileText, Paperclip } from 'lucide-react'
import { useMemo, useState } from 'react'

type DocumentFilter = 'all' | 'has' | 'none'

function isDocumentFilter(value: string): value is DocumentFilter {
  return value === 'all' || value === 'has' || value === 'none'
}

function isContractTypeFilter(value: string): value is ContractTypeKey | typeof OPS_LENS_ALL {
  return value === OPS_LENS_ALL || CONTRACT_TYPES.some((type) => type.key === value)
}

const contractHostLabel = (c: VendorContractResponse) =>
  c.description?.trim().slice(0, 80) || c.slug

type VendorContractListProps = {
  context?: OpsListContext
}

export function VendorContractList({ context }: VendorContractListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [documentFilter, setDocumentFilter] = useState<DocumentFilter>('all')
  const [contractTypeFilter, setContractTypeFilter] = useState<
    ContractTypeKey | typeof OPS_LENS_ALL
  >(OPS_LENS_ALL)
  const [autoRenewFilter, setAutoRenewFilter] = useState<'all' | 'yes'>('all')
  const [operatingUnitFilter, setOperatingUnitFilter] = useState<string>(OPS_LENS_ALL)
  const [tagFilter, setTagFilter] = useState<string>(OPS_LENS_ALL)
  const [formOpen, setFormOpen] = useState(false)
  const [editContract, setEditContract] = useState<VendorContractResponse | null>(null)
  const [detailContract, setDetailContract] = useState<VendorContractResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<VendorContractResponse | null>(null)
  const [docsHost, setDocsHost] = useState<VendorContractResponse | null>(null)
  const [credsHost, setCredsHost] = useState<VendorContractResponse | null>(null)
  const hideOperatingUnit =
    context?.operatingUnitSlug != null && context.operatingUnitSlug.length > 0
  const hideTag = context?.tagSlug != null && context.tagSlug.length > 0

  const effectiveContext = useMemo(
    () =>
      mergeOpsListContext(context, {
        operatingUnitSlug:
          !hideOperatingUnit && operatingUnitFilter !== OPS_LENS_ALL
            ? operatingUnitFilter
            : undefined,
        tagSlug: !hideTag && tagFilter !== OPS_LENS_ALL ? tagFilter : undefined,
      }),
    [context, hideOperatingUnit, hideTag, operatingUnitFilter, tagFilter],
  )

  const listQuery = useVendorContractsList({ includeDeactivated: showDeactivated })
  const locationsQuery = useLocationsList({ includeDeactivated: true })
  const owner = useOpsOwnerFilter(listQuery.data, context)

  const contextRows = useMemo(() => {
    const locations = locationsQuery.data ?? []
    return (listQuery.data ?? []).filter((c) => {
      if (!contractMatchesOpsContext(c, effectiveContext, locations)) return false
      if (autoRenewFilter === 'yes' && c.autoRenew !== true) return false
      return true
    })
  }, [listQuery.data, locationsQuery.data, effectiveContext, autoRenewFilter])

  const rows = useMemo(() => {
    return contextRows.filter((c) => {
      if (!matchesOpsOwnerFilter(c, owner.value)) return false
      if (documentFilter === 'has' && c.documentCount <= 0) return false
      if (documentFilter === 'none' && c.documentCount !== 0) return false
      if (contractTypeFilter !== OPS_LENS_ALL && c.contractType !== contractTypeFilter) return false
      return true
    })
  }, [contextRows, owner.value, documentFilter, contractTypeFilter])

  const columns = useMemo((): ColumnDef<VendorContractResponse>[] => {
    const cols: ColumnDef<VendorContractResponse>[] = [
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
    ]

    if (!owner.hideOwner) {
      cols.push({
        id: 'owner',
        accessorFn: opsOwnerLabel,
        header: ({ column }) => <DataTableColumnHeader column={column} title="Owner" />,
        cell: ({ row }) => opsOwnerLabel(row.original),
        meta: { label: 'Owner' },
      })
    }

    cols.push(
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
      {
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
                onClick={() => setDocsHost(c)}
              >
                Docs
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={c.deactivatedAt != null}
                onClick={() => setCredsHost(c)}
              >
                Credentials
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={c.deactivatedAt != null}
                onClick={() => {
                  setEditContract(c)
                  setFormOpen(true)
                }}
              >
                Edit
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={c.deactivatedAt != null}
                onClick={() => setDeactivateItem(c)}
              >
                Deactivate
              </Button>
            </div>
          )
        },
        meta: { label: 'Actions' },
      },
    )

    return cols
  }, [owner.hideOwner])

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load contracts." onRetry={() => void listQuery.refetch()} />
    )
  }

  const listIsFiltered =
    showDeactivated ||
    owner.isActive ||
    documentFilter !== 'all' ||
    contractTypeFilter !== OPS_LENS_ALL ||
    autoRenewFilter === 'yes'
  const narrowedBy = [
    owner.isActive,
    documentFilter !== 'all',
    contractTypeFilter !== OPS_LENS_ALL,
    autoRenewFilter === 'yes',
  ].filter(Boolean).length

  const toolbar = (
    <>
      <OpsOwnerFilter id="contract-owner-filter" filter={owner} />
      <OpsOuTagFilters
        operatingUnitFilter={operatingUnitFilter}
        onOperatingUnitChange={setOperatingUnitFilter}
        tagFilter={tagFilter}
        onTagChange={setTagFilter}
        hideOperatingUnit={hideOperatingUnit}
        hideTag={hideTag}
        practiceSlug={context?.practiceSlug}
      />
      <div className="space-y-2">
        <Label id="contract-type-filter-label" htmlFor="contract-type-filter">
          Contract type
        </Label>
        <Select
          value={contractTypeFilter}
          onValueChange={(value) => {
            if (isContractTypeFilter(value)) setContractTypeFilter(value)
          }}
        >
          <SelectTrigger
            id="contract-type-filter"
            aria-labelledby="contract-type-filter-label"
            className="w-full sm:w-48"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={OPS_LENS_ALL}>All types</SelectItem>
            {CONTRACT_TYPES.map((type) => (
              <SelectItem key={type.key} value={type.key}>
                {type.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label id="contract-document-filter-label" htmlFor="contract-document-filter">
          Documents
        </Label>
        <Select
          value={documentFilter}
          onValueChange={(value) => {
            if (isDocumentFilter(value)) setDocumentFilter(value)
          }}
        >
          <SelectTrigger
            id="contract-document-filter"
            aria-labelledby="contract-document-filter-label"
            className="w-full sm:w-48"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="has">Has document</SelectItem>
            <SelectItem value="none">No document</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="space-y-2">
        <Label id="contract-auto-renew-filter-label" htmlFor="contract-auto-renew-filter">
          Auto-renew
        </Label>
        <Select
          value={autoRenewFilter}
          onValueChange={(value) => setAutoRenewFilter(value === 'yes' ? 'yes' : 'all')}
        >
          <SelectTrigger
            id="contract-auto-renew-filter"
            aria-labelledby="contract-auto-renew-filter-label"
            className="w-full sm:w-48"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">All</SelectItem>
            <SelectItem value="yes">Yes</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <div className="flex items-center gap-2">
        <Switch
          id="show-deactivated-contracts"
          checked={showDeactivated}
          onCheckedChange={setShowDeactivated}
        />
        <Label htmlFor="show-deactivated-contracts" className="cursor-pointer text-sm font-normal">
          Load deactivated
        </Label>
      </div>
    </>
  )

  const toolbarEnd = (
    <Button
      type="button"
      onClick={() => {
        setEditContract(null)
        setFormOpen(true)
      }}
    >
      Add contract
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => r.slug}
        accessibleName="Contracts"
        onRowActivate={setDetailContract}
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search contracts…"
        initialSorting={
          owner.hideOwner
            ? [{ id: 'type', desc: false }]
            : [
                { id: 'owner', desc: false },
                { id: 'type', desc: false },
              ]
        }
        emptyState={
          <EmptyState
            icon={FileText}
            title={listIsFiltered ? 'No contracts match' : 'No contracts yet'}
            description={
              narrowedBy > 1
                ? owner.isActive
                  ? 'No contracts match these filters. Choose All owners to see them.'
                  : 'No contracts match these filters. Choose All to see them.'
                : owner.isActive
                  ? 'No contracts for that owner. Choose All owners to see them.'
                  : documentFilter === 'none'
                    ? 'Every contract in this list has a stored file. Choose All to see them.'
                    : documentFilter === 'has'
                      ? 'No contract in this list has a stored file yet. Choose All to see them.'
                      : contractTypeFilter !== OPS_LENS_ALL
                        ? 'No contracts of that type. Choose All types to see them.'
                        : autoRenewFilter === 'yes'
                          ? 'No contracts are set to auto-renew. Choose All to see them.'
                          : showDeactivated
                            ? 'Try turning off “Load deactivated” or add a contract.'
                            : 'Add vendor contracts for leases, insurance, utilities, and facility services.'
            }
            noFilterMatches={listIsFiltered}
          />
        }
      />

      <VendorContractDetailSheet
        contract={detailContract}
        open={detailContract != null}
        onOpenChange={(open) => {
          if (!open) setDetailContract(null)
        }}
        onEdit={(contract) => {
          setDetailContract(null)
          setEditContract(contract)
          setFormOpen(true)
        }}
      />

      <VendorContractForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditContract(null)
        }}
        contract={editContract}
        initialOwnerPracticeSlug={context?.practiceSlug}
        initialLocationSlug={context?.locationSlug}
      />

      {deactivateItem != null ? (
        <DeactivateVendorContractDialog
          contract={deactivateItem}
          open={deactivateItem != null}
          onOpenChange={(open) => {
            if (!open) setDeactivateItem(null)
          }}
        />
      ) : null}

      {docsHost != null ? (
        <DocumentsPanel
          hostType="vendor_contract"
          hostSlug={docsHost.slug}
          hostLabel={contractHostLabel(docsHost)}
          open={docsHost != null}
          onOpenChange={(open) => {
            if (!open) setDocsHost(null)
          }}
        />
      ) : null}

      {credsHost != null ? (
        <ExternalCredentialsPanel
          hostType="vendor_contract"
          hostSlug={credsHost.slug}
          hostLabel={contractHostLabel(credsHost)}
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
    </div>
  )
}
