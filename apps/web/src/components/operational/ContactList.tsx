import { EmptyState } from '@/components/common/EmptyState'
import { ContactForm } from '@/components/operational/ContactForm'
import { DeactivateContactDialog } from '@/components/operational/DeactivateContactDialog'
import { useContactsList } from '@/hooks/useContacts'
import type { ContactResponse } from '@quiver/types'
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
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [formOpen, setFormOpen] = useState(false)
  const [editContact, setEditContact] = useState<ContactResponse | null>(null)
  const [deactivateItem, setDeactivateItem] = useState<ContactResponse | null>(null)

  const listQuery = useContactsList({ includeDeactivated: showDeactivated })

  const rows = useMemo(() => listQuery.data ?? [], [listQuery.data])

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
        Failed to load contacts.
      </p>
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
          title="No contacts yet"
          description="Add people to assign as owners, primary contacts, and contract or license contacts."
        />
      ) : (
        <Table>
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
            {rows.map((c) => (
              <TableRow key={c.slug}>
                <TableCell className="font-medium">{c.displayName}</TableCell>
                <TableCell>{c.title ?? '—'}</TableCell>
                <TableCell>{c.email ?? '—'}</TableCell>
                <TableCell>{c.phone ?? '—'}</TableCell>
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
