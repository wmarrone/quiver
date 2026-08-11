import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { ContactForm } from '@/components/operational/ContactForm'
import { DeactivateContactDialog } from '@/components/operational/DeactivateContactDialog'
import { useContactsList } from '@/hooks/useContacts'
import { useSessionQuery } from '@/hooks/useSession'
import type { ContactResponse } from '@quiver/types'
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
import { Contact } from 'lucide-react'
import { useMemo, useState } from 'react'

export function ContactList() {
  const { data: session } = useSessionQuery()
  const effectiveOrgId = session?.principal.orgId
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editContact, setEditContact] = useState<ContactResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<ContactResponse | null>(null)

  const listQuery = useContactsList({ includeDeactivated: showDeactivated })
  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

  const columns = useMemo((): ColumnDef<ContactResponse>[] => {
    return [
      {
        id: 'name',
        accessorKey: 'displayName',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Name" />,
        cell: ({ row }) => {
          const c = row.original
          const owned = effectiveOrgId == null || c.orgId === effectiveOrgId
          return (
            <span className="inline-flex items-center gap-2 font-medium">
              {c.displayName}
              {!owned ? <Badge variant="outline">Shared</Badge> : null}
            </span>
          )
        },
        meta: { label: 'Name' },
      },
      {
        id: 'title',
        accessorFn: (c) => c.title ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Title" />,
        cell: ({ row }) => row.original.title ?? '—',
        meta: { label: 'Title' },
      },
      {
        id: 'email',
        accessorFn: (c) => c.email ?? '',
        header: ({ column }) => <DataTableColumnHeader column={column} title="Email" />,
        cell: ({ row }) => row.original.email ?? '—',
        meta: { label: 'Email' },
      },
      {
        id: 'phone',
        accessorFn: (c) => (c.phone != null ? formatUsPhone(c.phone, c.phoneExt) : ''),
        header: ({ column }) => <DataTableColumnHeader column={column} title="Phone" />,
        cell: ({ row }) => {
          const c = row.original
          return c.phone != null ? formatUsPhone(c.phone, c.phoneExt) : '—'
        },
        meta: { label: 'Phone' },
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
        id: 'actions',
        enableSorting: false,
        header: () => <span className="sr-only">Actions</span>,
        cell: ({ row }) => {
          const c = row.original
          const owned = effectiveOrgId == null || c.orgId === effectiveOrgId
          const writeDisabled = !owned || c.deactivatedAt != null
          return (
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={writeDisabled}
                title={
                  !owned ? 'Shared contacts can only be edited in their owning org' : undefined
                }
                onClick={() => {
                  setEditContact(c)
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
                    ? 'Shared contacts can only be deactivated in their owning org'
                    : undefined
                }
                onClick={() => setDeactivateItem(c)}
              >
                Deactivate
              </Button>
            </div>
          )
        },
        meta: { label: 'Actions' },
      },
    ]
  }, [effectiveOrgId])

  if (listQuery.isError) {
    return (
      <QueryError message="Failed to load contacts." onRetry={() => void listQuery.refetch()} />
    )
  }

  const toolbar = (
    <div className="flex items-center gap-2">
      <Switch
        id="show-deactivated-contacts"
        checked={showDeactivated}
        onCheckedChange={setShowDeactivated}
      />
      <Label htmlFor="show-deactivated-contacts" className="cursor-pointer text-sm font-normal">
        Load deactivated
      </Label>
    </div>
  )

  const toolbarEnd = (
    <Button
      type="button"
      onClick={() => {
        setEditContact(null)
        setFormOpen(true)
      }}
    >
      Add contact
    </Button>
  )

  return (
    <div className="flex flex-col gap-4">
      <DataTable
        data={rows}
        columns={columns}
        getRowId={(r) => String(r.id)}
        accessibleName="Contacts"
        toolbar={toolbar}
        toolbarEnd={toolbarEnd}
        isLoading={listQuery.isLoading}
        searchPlaceholder="Search contacts…"
        initialSorting={[{ id: 'name', desc: false }]}
        emptyState={
          <EmptyState
            icon={Contact}
            title={showDeactivated ? 'No contacts match' : 'No contacts yet'}
            description={
              showDeactivated
                ? 'Try turning off “Load deactivated” or add a contact.'
                : 'Add people to assign as owners, primary contacts, and contract or license contacts.'
            }
            noFilterMatches={showDeactivated}
          />
        }
      />

      <ContactForm
        open={formOpen}
        onOpenChange={(open) => {
          setFormOpen(open)
          if (!open) setEditContact(null)
        }}
        contact={editContact}
      />

      {deactivateItem != null ? (
        <DeactivateContactDialog
          contact={deactivateItem}
          open={deactivateItem != null}
          onOpenChange={(open) => {
            if (!open) setDeactivateItem(null)
          }}
        />
      ) : null}
    </div>
  )
}
