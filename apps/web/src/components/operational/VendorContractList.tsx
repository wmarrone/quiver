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
import { buildVendorContractColumns } from '@/components/operational/vendorContractColumns'
import { VendorContractDetailSheet } from '@/components/operational/VendorContractDetailSheet'
import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { useLocationsList } from '@/hooks/useLocations'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import type { VendorContractResponse } from '@quiver/types'
import { CONTRACT_TYPES, type ContractTypeKey } from '@quiver/types'
import { DataTable } from '@quiver/core-ui/components/data-table'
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
import { TooltipProvider } from '@quiver/core-ui/components/ui/tooltip'
import { FileText } from 'lucide-react'
import { useMemo, useState } from 'react'

type DocumentFilter = 'all' | 'has' | 'none'

function isDocumentFilter(value: string): value is DocumentFilter {
  return value === 'all' || value === 'has' || value === 'none'
}

function isContractTypeFilter(value: string): value is ContractTypeKey | typeof OPS_LENS_ALL {
  return value === OPS_LENS_ALL || CONTRACT_TYPES.some((type) => type.key === value)
}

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
  const hideOwner =
    context?.practiceSlug != null ||
    context?.locationSlug != null ||
    context?.operatingUnitSlug != null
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
      if (documentFilter === 'has' && c.documentCount <= 0) return false
      if (documentFilter === 'none' && c.documentCount !== 0) return false
      if (contractTypeFilter !== OPS_LENS_ALL && c.contractType !== contractTypeFilter) return false
      return true
    })
  }, [contextRows, documentFilter, contractTypeFilter])

  const columns = useMemo(
    () =>
      buildVendorContractColumns({
        hideOwner,
        actions: {
          onDocs: setDocsHost,
          onCredentials: setCredsHost,
          onEdit: (c) => {
            setEditContract(c)
            setFormOpen(true)
          },
          onDeactivate: setDeactivateItem,
        },
      }),
    [hideOwner],
  )

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load contracts." onRetry={() => void listQuery.refetch()} />
    )
  }

  const listIsFiltered =
    showDeactivated ||
    documentFilter !== 'all' ||
    contractTypeFilter !== OPS_LENS_ALL ||
    autoRenewFilter === 'yes'
  const narrowedBy = [
    documentFilter !== 'all',
    contractTypeFilter !== OPS_LENS_ALL,
    autoRenewFilter === 'yes',
  ].filter(Boolean).length

  const toolbar = (
    <>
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
      <TooltipProvider>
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
            hideOwner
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
                  ? 'No contracts match these filters. Choose All to see them.'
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
      </TooltipProvider>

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
          hostLabel={
            docsHost.description != null && docsHost.description.trim().length > 0
              ? docsHost.description.trim().slice(0, 80)
              : docsHost.slug
          }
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
          hostLabel={
            credsHost.description != null && credsHost.description.trim().length > 0
              ? credsHost.description.trim().slice(0, 80)
              : credsHost.slug
          }
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
    </div>
  )
}
