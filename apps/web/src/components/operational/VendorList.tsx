import { ClientPagination } from '@/components/common/ClientPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DeactivateVendorDialog } from '@/components/operational/DeactivateVendorDialog'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { VendorForm } from '@/components/operational/VendorForm'
import { useClientPagination } from '@/hooks/useClientPagination'
import { useContactsList } from '@/hooks/useContacts'
import { useSessionQuery } from '@/hooks/useSession'
import { useVendorsList } from '@/hooks/useVendors'
import type { VendorResponse } from '@quiver/types'
import { formatUsPhone } from '@quiver/types'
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
import { Store } from 'lucide-react'
import { useMemo, useState } from 'react'

function locationLabel(v: VendorResponse): string {
  const parts = [v.city, v.state].filter((p): p is string => p != null && p.length > 0)
  return parts.length > 0 ? parts.join(', ') : '—'
}

export function VendorList() {
  const { data: session } = useSessionQuery()
  const effectiveOrgId = session?.principal.orgId
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editVendor, setEditVendor] = useState<VendorResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<VendorResponse | null>(null)
  const [credsHost, setCredsHost] = useState<VendorResponse | null>(null)

  const listQuery = useVendorsList({ includeDeactivated: showDeactivated })
  const contactsQuery = useContactsList({ includeDeactivated: true })

  const contactNameBySlug = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of contactsQuery.data ?? []) {
      map.set(c.slug, c.displayName)
    }
    return map
  }, [contactsQuery.data])

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])
  const pagination = useClientPagination(rows, {
    pageSize: 25,
    resetKey: showDeactivated,
  })

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return <QueryError message="Failed to load vendors." onRetry={() => void listQuery.refetch()} />
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="show-deactivated-vendors"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label htmlFor="show-deactivated-vendors" className="cursor-pointer text-sm font-normal">
            Load deactivated
          </Label>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditVendor(null)
            setFormOpen(true)
          }}
        >
          Add vendor
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          icon={Store}
          title={showDeactivated ? 'No vendors match' : 'No vendors yet'}
          description={
            showDeactivated
              ? 'Try turning off “Load deactivated” or add a vendor.'
              : 'Add vendors to assign on facility contracts and related operational records.'
          }
          noFilterMatches={showDeactivated}
        />
      ) : (
        <>
          <Table accessibleName="Vendors">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Website / Phone</TableHead>
                <TableHead>Location</TableHead>
                <TableHead>Default contact</TableHead>
                <TableHead>Active</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.pageItems.map((v) => {
                const owned = effectiveOrgId == null || v.orgId === effectiveOrgId
                const writeDisabled = !owned || v.deactivatedAt != null
                return (
                  <TableRow key={v.slug}>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-2">
                        {v.name}
                        {!owned ? <Badge variant="outline">Shared</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell>
                      {v.website ?? '—'}
                      {v.phone != null ? (
                        <span className="text-muted-foreground block text-xs">
                          {formatUsPhone(v.phone, v.phoneExt)}
                        </span>
                      ) : null}
                    </TableCell>
                    <TableCell>{locationLabel(v)}</TableCell>
                    <TableCell>
                      {v.defaultContactSlug != null ? (
                        <span data-slug={v.defaultContactSlug}>
                          {contactNameBySlug.get(v.defaultContactSlug) ?? '—'}
                        </span>
                      ) : (
                        '—'
                      )}
                    </TableCell>
                    <TableCell>
                      {v.deactivatedAt != null ? (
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
                          disabled={v.deactivatedAt != null}
                          onClick={() => setCredsHost(v)}
                        >
                          Credentials
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={writeDisabled}
                          title={
                            !owned
                              ? 'Shared vendors can only be edited in their owning org'
                              : undefined
                          }
                          onClick={() => {
                            setEditVendor(v)
                            setFormOpen(true)
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={writeDisabled}
                          title={
                            !owned
                              ? 'Shared vendors can only be deactivated in their owning org'
                              : undefined
                          }
                          onClick={() => setDeactivateItem(v)}
                        >
                          Deactivate
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <ClientPagination pagination={pagination} />
        </>
      )}

      <VendorForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditVendor(null)
        }}
        vendor={editVendor}
      />

      {deactivateItem != null ? (
        <DeactivateVendorDialog
          vendor={deactivateItem}
          open={deactivateItem != null}
          onOpenChange={(open) => {
            if (!open) setDeactivateItem(null)
          }}
        />
      ) : null}

      {credsHost != null ? (
        <ExternalCredentialsPanel
          hostType="vendor"
          hostSlug={credsHost.slug}
          hostLabel={credsHost.name}
          open={credsHost != null}
          onOpenChange={(open) => {
            if (!open) setCredsHost(null)
          }}
        />
      ) : null}
    </div>
  )
}
