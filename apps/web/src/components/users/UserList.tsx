import { EmptyState } from '@/components/common/EmptyState'
import { AddUserForm } from '@/components/users/AddUserForm'
import { DeactivateUserDialog } from '@/components/users/DeactivateUserDialog'
import { EditUserDialog } from '@/components/users/EditUserDialog'
import { useLocationsList } from '@/hooks/useLocations'
import { useSessionQuery } from '@/hooks/useSession'
import { useUsersList } from '@/hooks/useUsers'
import { isOperatorSession } from '@/lib/platformAdmin'
import { ApiError } from '@quiver/api-client'
import type { UserResponse } from '@quiver/types'
import { isPracticeOrgTypeCode, PLATFORM_ORG_TYPE_CODE } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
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
import { useApiClient } from '@/providers/ApiClientProvider'
import { useQueryClient } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useMemo, useState } from 'react'
import { toast } from 'sonner'

const ALL = 'all'
const ROLE_ADMIN = 'admin'
const ROLE_MEMBER = 'member'

type UserListProps = {
  /** Shown next to the page title for platform-admin org context. */
  contextLabel?: string
  /**
   * Organization type code for the org whose users are being managed (see `ORG_TYPES`).
   * When set (e.g. platform admin under `/admin/orgs/:slug/users`), drives practice-only UI.
   * When omitted, the signed-in user's home org type from session is used.
   */
  effectiveOrgTypeForUsers?: number
  /**
   * When true (admin org users route), platform operators can impersonate listed users from the grid.
   */
  showOperatorImpersonate?: boolean
}

function roleLabel(u: UserResponse, practiceOrg: boolean): string {
  if (!practiceOrg) {
    return u.isAdmin ? 'Admin' : 'Member'
  }
  if (u.isAdmin && u.isProvider) {
    return 'Manager / Provider'
  }
  if (u.isAdmin) {
    return 'Manager'
  }
  if (u.isProvider) {
    return 'Provider'
  }
  return 'PCC'
}

export function UserList({
  contextLabel,
  effectiveOrgTypeForUsers,
  showOperatorImpersonate = false,
}: UserListProps) {
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [roleFilter, setRoleFilter] = useState<string>(ALL)
  const [locationFilter, setLocationFilter] = useState<string>(ALL)
  const [search, setSearch] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [editUser, setEditUser] = useState<UserResponse | null>(null)
  const [deactivateUser, setDeactivateUser] = useState<UserResponse | null>(null)
  const [impersonatePendingId, setImpersonatePendingId] = useState<number | null>(null)

  const client = useApiClient()
  const qc = useQueryClient()
  const { data: session } = useSessionQuery()
  const effectiveOrgType = effectiveOrgTypeForUsers ?? session?.principal.orgType ?? undefined
  const practiceOrg = effectiveOrgType !== undefined && isPracticeOrgTypeCode(effectiveOrgType)

  const listQuery = useUsersList({
    includeDeactivated: showDeactivated,
    ...(roleFilter === ROLE_ADMIN ? { isAdmin: true } : {}),
    ...(roleFilter === ROLE_MEMBER ? { isAdmin: false } : {}),
    ...(locationFilter !== ALL ? { locationId: Number(locationFilter) } : {}),
  })

  const locationsQuery = useLocationsList({ includeDeactivated: true })

  const locationNameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const l of locationsQuery.data ?? []) {
      m.set(l.id, l.name)
    }
    return m
  }, [locationsQuery.data])

  const showImpersonate =
    showOperatorImpersonate && isOperatorSession(session?.principal, session?.impersonation ?? null)

  const rows = useMemo(() => {
    const raw = listQuery.data ?? []
    const q = search.trim().toLowerCase()
    if (q.length === 0) {
      return raw
    }
    return raw.filter((u) => u.email.toLowerCase().includes(q))
  }, [listQuery.data, search])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  async function impersonateUser(userId: number) {
    setImpersonatePendingId(userId)
    try {
      await client.me.startImpersonation(userId)
      await qc.invalidateQueries({ queryKey: ['session'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
      window.location.assign('/valuation')
    } catch (e) {
      const msg = e instanceof ApiError ? (e.detail ?? e.title) : 'Could not start impersonation.'
      toast.error(msg)
    } finally {
      setImpersonatePendingId(null)
    }
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load users.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">Users</h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="user-search">Search email</Label>
            <Input
              id="user-search"
              placeholder="Filter by email"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-56"
            />
          </div>
          <div className="space-y-2">
            <Label>Role</Label>
            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="w-full sm:w-44">
                <SelectValue placeholder="Role" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All roles</SelectItem>
                <SelectItem value={ROLE_ADMIN}>Admins only</SelectItem>
                <SelectItem value={ROLE_MEMBER}>Members only</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Location</Label>
            <Select value={locationFilter} onValueChange={setLocationFilter}>
              <SelectTrigger className="w-full sm:w-48">
                <SelectValue placeholder="Location" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All locations</SelectItem>
                {(locationsQuery.data ?? []).map((l) => (
                  <SelectItem key={l.id} value={String(l.id)}>
                    {l.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2 pb-2">
            <Switch
              id="show-deactivated-users"
              checked={showDeactivated}
              onCheckedChange={setShowDeactivated}
            />
            <Label htmlFor="show-deactivated-users" className="cursor-pointer text-sm font-normal">
              Show deactivated
            </Label>
          </div>
        </div>
        <Button type="button" onClick={() => setAddOpen(true)}>
          Add user
        </Button>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No users match"
          description="Try changing filters or add a user."
          icon={Users}
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Locations</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((u) => {
                const impersonateBlocked =
                  u.deactivatedAt != null ||
                  (effectiveOrgTypeForUsers === PLATFORM_ORG_TYPE_CODE && u.isAdmin)
                return (
                  <TableRow key={u.id}>
                    <TableCell className="font-medium">
                      {[u.firstName, u.lastName].filter(Boolean).join(' ') || '—'}
                    </TableCell>
                    <TableCell className="max-w-[200px] truncate font-mono text-sm">
                      {u.email}
                    </TableCell>
                    <TableCell>
                      <Badge variant={u.isAdmin ? 'secondary' : 'outline'}>
                        {roleLabel(u, practiceOrg)}
                      </Badge>
                    </TableCell>
                    <TableCell className="max-w-[220px] text-sm">
                      {u.locationIds.length === 0 ? (
                        <span className="text-muted-foreground">—</span>
                      ) : (
                        <span className="line-clamp-2">
                          {u.locationIds
                            .map((id) => locationNameById.get(id) ?? `#${id}`)
                            .join(', ')}
                        </span>
                      )}
                    </TableCell>
                    <TableCell>
                      {u.deactivatedAt != null ? (
                        <Badge variant="outline">Deactivated</Badge>
                      ) : (
                        <Badge variant="default">Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        {showImpersonate ? (
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={impersonateBlocked || impersonatePendingId != null}
                            onClick={() => void impersonateUser(u.id)}
                          >
                            {impersonatePendingId === u.id ? 'Starting…' : 'Impersonate'}
                          </Button>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={u.deactivatedAt != null}
                          onClick={() => setEditUser(u)}
                        >
                          Edit
                        </Button>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={u.deactivatedAt != null}
                          onClick={() => setDeactivateUser(u)}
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
        </div>
      )}

      <AddUserForm
        open={addOpen}
        onOpenChange={setAddOpen}
        locationOptions={locationsQuery.data ?? []}
        showPracticeProvider={practiceOrg}
      />
      {editUser != null ? (
        <EditUserDialog
          user={editUser}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditUser(null)
            }
          }}
          locationOptions={locationsQuery.data ?? []}
          showPracticeProvider={practiceOrg}
        />
      ) : null}
      {deactivateUser != null ? (
        <DeactivateUserDialog
          user={deactivateUser}
          open
          onOpenChange={(o) => {
            if (!o) {
              setDeactivateUser(null)
            }
          }}
        />
      ) : null}
    </div>
  )
}
