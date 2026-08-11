import { EmptyState } from '@/components/common/EmptyState'
import { DeactivateVendorContractDialog } from '@/components/operational/DeactivateVendorContractDialog'
import { DocumentsPanel } from '@/components/operational/DocumentsPanel'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import {
  contractMatchesOpsContext,
  type OpsListContext,
} from '@/components/operational/opsListContext'
import { VendorContractForm } from '@/components/operational/VendorContractForm'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { useVendorsList } from '@/hooks/useVendors'
import type { VendorContractResponse } from '@quiver/types'
import { CONTRACT_STATUS_BY_KEY, CONTRACT_TYPE_BY_KEY, OPS_SCOPE_BY_KEY } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { FileText } from 'lucide-react'
import { useMemo, useState } from 'react'

type VendorContractListProps = {
  context?: OpsListContext
}

export function VendorContractList({ context }: VendorContractListProps = {}) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editContract, setEditContract] = useState<VendorContractResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<VendorContractResponse | null>(null)
  const [docsHost, setDocsHost] = useState<VendorContractResponse | null>(null)
  const [credsHost, setCredsHost] = useState<VendorContractResponse | null>(null)
  const hideOwner = context?.practiceSlug != null || context?.locationSlug != null

  const listQuery = useVendorContractsList({ includeDeactivated: showDeactivated })
  const vendorsQuery = useVendorsList({ includeDeactivated: true })

  const vendorNameBySlug = useMemo(() => {
    const map = new Map<string, string>()
    for (const v of vendorsQuery.data ?? []) {
      map.set(v.slug, v.name)
    }
    return map
  }, [vendorsQuery.data])

  const rows = useMemo(() => {
    const data = (listQuery.data ?? []).filter((c) =>
      context != null ? contractMatchesOpsContext(c, context) : true,
    )
    return [...data].sort((a, b) => {
      const ownerA = a.scope === 'network' ? 'Network-wide' : a.ownerName
      const ownerB = b.scope === 'network' ? 'Network-wide' : b.ownerName
      const byOwner = ownerA.localeCompare(ownerB)
      if (byOwner !== 0) return byOwner
      return a.slug.localeCompare(b.slug)
    })
  }, [listQuery.data, context])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load contracts.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="show-deactivated-contracts"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label
            htmlFor="show-deactivated-contracts"
            className="cursor-pointer text-sm font-normal"
          >
            Load deactivated
          </Label>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditContract(null)
            setFormOpen(true)
          }}
        >
          Add contract
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title="No contracts yet"
          description="Add vendor contracts for leases, insurance, utilities, and facility services."
        />
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Type</TableHead>
              <TableHead>Vendor</TableHead>
              {!hideOwner ? <TableHead>Owner</TableHead> : null}
              <TableHead>Scope</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Active</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((c) => (
              <TableRow key={c.slug}>
                <TableCell className="font-medium">
                  {CONTRACT_TYPE_BY_KEY.get(c.contractType)?.name ?? c.contractType}
                </TableCell>
                <TableCell data-slug={c.vendorSlug}>
                  {vendorNameBySlug.get(c.vendorSlug) ?? '—'}
                </TableCell>
                {!hideOwner ? (
                  <TableCell>{c.scope === 'network' ? 'Network-wide' : c.ownerName}</TableCell>
                ) : null}
                <TableCell>{OPS_SCOPE_BY_KEY.get(c.scope)?.name ?? c.scope}</TableCell>
                <TableCell>
                  {c.status != null ? (
                    <Badge variant="secondary">
                      {CONTRACT_STATUS_BY_KEY.get(c.status)?.name ?? c.status}
                    </Badge>
                  ) : (
                    '—'
                  )}
                </TableCell>
                <TableCell>
                  {c.deactivatedAt != null ? (
                    <Badge variant="outline">Deactivated</Badge>
                  ) : (
                    <Badge>Active</Badge>
                  )}
                </TableCell>
                <TableCell className="text-right">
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
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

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
