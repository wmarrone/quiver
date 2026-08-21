import { QueryError } from '@/components/common/QueryError'
import { EmptyState } from '@/components/common/EmptyState'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainUserResponse } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { useQuery } from '@tanstack/react-query'
import { Users } from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router-dom'

function provisioningLabel(status: AuthDomainUserResponse['provisioningStatus']): string {
  if (status === 'invited') return 'Invited'
  if (status === 'ehr_imported') return 'EHR imported'
  return 'Active'
}

export function AuthDomainUsersPanel({ authDomainSlug }: { authDomainSlug: string }) {
  const client = useApiClient()
  const [showDeactivated, setShowDeactivated] = useState(false)
  const query = useQuery({
    queryKey: ['auth-domain-users', authDomainSlug, { includeDeactivated: showDeactivated }],
    queryFn: () =>
      client.authDomains.listUsers(authDomainSlug, { includeDeactivated: showDeactivated }),
  })
  const users = query.data?.users ?? []

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle>Users</CardTitle>
          <p className="text-muted-foreground text-sm">
            Everyone whose email domain matches this auth domain, regardless of which organization
            is home. Add extra memberships on the user detail page.
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Switch
            id="show-deactivated-auth-domain-users"
            checked={showDeactivated}
            onCheckedChange={setShowDeactivated}
          />
          <Label
            htmlFor="show-deactivated-auth-domain-users"
            className="cursor-pointer text-sm font-normal"
          >
            Show deactivated
          </Label>
        </div>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading users…</p>
        ) : query.isError ? (
          <QueryError
            message="Could not load users for this auth domain."
            onRetry={() => void query.refetch()}
          />
        ) : users.length === 0 ? (
          <EmptyState
            title="No users on this domain"
            description="Pre-provision users from an organization’s Users page. They will show up here by email domain."
            icon={Users}
          />
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>Home organization</TableHead>
                <TableHead>Memberships</TableHead>
                <TableHead>Status</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {users.map((u) => (
                <TableRow key={u.slug}>
                  <TableCell>
                    {u.homeOrgSlug != null ? (
                      <Link
                        to={`/admin/orgs/${encodeURIComponent(u.homeOrgSlug)}/users/${encodeURIComponent(u.slug)}`}
                        className="text-primary font-medium underline-offset-4 hover:underline"
                      >
                        {u.email ?? '—'}
                      </Link>
                    ) : (
                      <span className="font-medium">{u.email ?? '—'}</span>
                    )}
                    {u.firstName === 'Pending' && u.lastName === 'User' ? (
                      <p className="text-muted-foreground text-xs">
                        Pending User — name fills in on first sign-in
                      </p>
                    ) : (
                      <p className="text-muted-foreground text-xs">
                        {[u.firstName, u.lastName].filter(Boolean).join(' ')}
                      </p>
                    )}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{u.homeOrgName || u.homeOrgSlug || '—'}</span>
                      {!u.homeOrgAffiliated ? (
                        <Badge variant="destructive">Not affiliated</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {u.memberships.length === 0
                      ? '—'
                      : u.memberships.map((m) => m.orgName).join(', ')}
                  </TableCell>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge variant="outline">{provisioningLabel(u.provisioningStatus)}</Badge>
                      {u.deactivatedAt != null ? (
                        <Badge variant="outline">Deactivated</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  )
}
