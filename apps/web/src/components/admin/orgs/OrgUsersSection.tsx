import { AddUserForm } from '@/components/users/AddUserForm'
import { useLocationsList } from '@/hooks/useLocations'
import { useUsersList } from '@/hooks/useUsers'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { ExternalLink } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router-dom'

type OrgUsersSectionProps = {
  orgSlug: string
  addUserOpen: boolean
  onAddUserOpenChange: (open: boolean) => void
}

export function OrgUsersSection({
  orgSlug,
  addUserOpen,
  onAddUserOpenChange,
}: OrgUsersSectionProps) {
  const listQuery = useUsersList({ includeDeactivated: false })
  const locationsQuery = useLocationsList({ includeDeactivated: true })

  const locationNameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const l of locationsQuery.data ?? []) {
      m.set(l.id, l.name)
    }
    return m
  }, [locationsQuery.data])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load users.
      </p>
    )
  }

  const users = listQuery.data ?? []

  return (
    <>
      {users.length === 0 ? (
        <p className="text-muted-foreground text-sm">
          No active users in this organization yet. Add one to pre-provision sign-in.
        </p>
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Locations</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.id}>
                  <TableCell className="font-medium">
                    {[u.firstName, u.lastName].filter(Boolean).join(' ') || '—'}
                  </TableCell>
                  <TableCell className="max-w-[220px] truncate font-mono text-sm">
                    {u.email}
                  </TableCell>
                  <TableCell>
                    {u.isAdmin ? (
                      <Badge variant="secondary">Admin</Badge>
                    ) : (
                      <span className="text-muted-foreground text-sm">Member</span>
                    )}
                  </TableCell>
                  <TableCell className="max-w-[220px] text-sm">
                    {u.locationIds.length === 0 ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span className="line-clamp-2">
                        {u.locationIds.map((id) => locationNameById.get(id) ?? `#${id}`).join(', ')}
                      </span>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      )}

      <p className="text-muted-foreground text-sm">
        <Button type="button" variant="link" className="h-auto p-0 text-sm" asChild>
          <Link to={`/admin/orgs/${encodeURIComponent(orgSlug)}/users`}>
            Open full users page
            <ExternalLink className="ml-1 inline size-3 align-text-bottom" />
          </Link>
        </Button>
        {' · '}
        Edit, deactivate, filters, and deactivated users live there.
      </p>

      <AddUserForm
        open={addUserOpen}
        onOpenChange={onAddUserOpenChange}
        locationOptions={locationsQuery.data ?? []}
      />
    </>
  )
}
