import { ClientPagination } from '@/components/common/ClientPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { ContactForm } from '@/components/operational/ContactForm'
import { DeactivateContactDialog } from '@/components/operational/DeactivateContactDialog'
import { useClientPagination } from '@/hooks/useClientPagination'
import { useContactsList } from '@/hooks/useContacts'
import { useSessionQuery } from '@/hooks/useSession'
import type { ContactResponse } from '@quiver/types'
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
    return (
      <QueryError message="Failed to load contacts." onRetry={() => void listQuery.refetch()} />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="show-deactivated-contacts"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label htmlFor="show-deactivated-contacts" className="cursor-pointer text-sm font-normal">
            Load deactivated
          </Label>
        </div>
        <Button
          type="button"
          onClick={() => {
            setEditContact(null)
            setFormOpen(true)
          }}
        >
          Add contact
        </Button>
      </div>

      {rows.length === 0 ? (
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
      ) : (
        <>
          <Table accessibleName="Contacts">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Title</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Phone</TableHead>
                <TableHead>Active</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.pageItems.map((c) => {
                const owned = effectiveOrgId == null || c.orgId === effectiveOrgId
                const writeDisabled = !owned || c.deactivatedAt != null
                return (
                  <TableRow key={c.slug}>
                    <TableCell className="font-medium">
                      <span className="inline-flex items-center gap-2">
                        {c.displayName}
                        {!owned ? <Badge variant="outline">Shared</Badge> : null}
                      </span>
                    </TableCell>
                    <TableCell>{c.title ?? '—'}</TableCell>
                    <TableCell>{c.email ?? '—'}</TableCell>
                    <TableCell>
                      {c.phone != null ? formatUsPhone(c.phone, c.phoneExt) : '—'}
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
                          disabled={writeDisabled}
                          title={
                            !owned
                              ? 'Shared contacts can only be edited in their owning org'
                              : undefined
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
                    </TableCell>
                  </TableRow>
                )
              })}
            </TableBody>
          </Table>
          <ClientPagination pagination={pagination} />
        </>
      )}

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
