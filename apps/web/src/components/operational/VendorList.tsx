import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { DeactivateVendorDialog } from '@/components/operational/DeactivateVendorDialog'
import { ExternalCredentialsPanel } from '@/components/operational/ExternalCredentialsPanel'
import { VendorForm } from '@/components/operational/VendorForm'
import { useContactsList } from '@/hooks/useContacts'
import { useSessionQuery } from '@/hooks/useSession'
import { useVendorsList } from '@/hooks/useVendors'
import type { VendorResponse } from '@quiver/types'
import { formatUsPhone } from '@quiver/types'
import {
  DataTable,
  DataTableColumnHeader,
  type ColumnDef,
} from '@quiver/core-ui/components/data-table'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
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

  const columns = useMemo((): ColumnDef<VendorResponse>[] => {
    return [
      {
        id: 'name',
        accessorKey: 'name',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => {
          const v = row.original
          const owned = effectiveOrgId == null || v.orgId === effectiveOrgId
          return (
            <span className="inline-flex items-center gap-2 font-medium">
              {v.name}
              {!owned ? <Badge variant="outline">Shared</Badge> : null}
            </span>
          )
        },
        meta: { label: 'Name' },
      },
      {
        id: 'websitePhone',
        accessorFn: (v) =>
          `${v.website ?? ''} ${v.phone != null ? formatUsPhone(v.phone, v.phoneExt) : ''}`.trim(),
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Website / Phone" />
        ),
        cell: ({ row }) => {
          const v = row.original
          return (
            <div>
              {v.website ?? '—'}
              {v.phone != null ? (
                <span className="text-muted-foreground block text-xs">
                  {formatUsPhone(v.phone, v.phoneExt)}
                </span>
              ) : null}
            </div>
          )
        },
        meta: { label: 'Website / Phone' },
      },
      {
        id: 'location',
        accessorFn: (v) => locationLabel(v),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Location" />,
        cell: ({ row }) => locationLabel(row.original),
        meta: { label: 'Location' },
      },
      {
        id: 'defaultContact',
        accessorFn: (v) =>
          v.defaultContactSlug != null
            ? (contactNameBySlug.get(v.defaultContactSlug) ?? v.defaultContactSlug)
            : '',
        header: ({ column }) => (
          <DataTableColumnHeader column={column} title="Default contact" />
        ),
        cell: ({ row }) => {
          const v = row.original
          if (v.defaultContactSlug == null) return '—'
          return (
            <span data-slug={v.defaultContactSlug}>
              {contactNameBySlug.get(v.defaultContactSlug) ?? '—'}
            </span>
          )
        },
        meta: { label: 'Default contact' },
      },
      {
        id: 'active',
        accessorFn: (v) => (v.deactivatedAt != null ? 'Deactivated' : 'Active'),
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
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const v = row.original
          const owned = effectiveOrgId == null || v.orgId === effectiveOrgId
          const writeDisabled = !owned || v.deactivatedAt != null
          return (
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
                  !owned ? 'Shared vendors can only be edited in their owning org' : undefined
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
          )
        },
        meta: { label: 'Actions' },
      },
    ]
  }, [contactNameBySlug, effectiveOrgId])

  if (listQuery.isError) {
    return <QueryError message="Failed to load vendors." onRetry={() => void listQuery.refetch()} />
  }

  const toolbar = (
    <div className="flex items-center gap-2">
      <Switch
        id="show-deactivated-vendors"
        checked={showDeactivated}
        onCheckedChange={setShowDeactivated}
      />
      <Label htmlFor="show-deactivated-vendors" className="cursor-pointer text-sm font-normal">
        Load deactivated
      </Label>
    </div>
  )

  const toolbarEnd = (
    <Button
      type="button"
      onClick={() => {
        setEditVendor(null)
        setFormOpen(true)
      }}
    >
      Add vendor
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => String(r.id)}
        accessibleName="Vendors"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search vendors…"
        initialSorting={[{ id: 'name', desc: false }]}
        emptyState={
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
        }
      />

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
