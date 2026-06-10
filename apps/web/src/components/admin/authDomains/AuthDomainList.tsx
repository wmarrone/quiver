import { EmptyState } from '@/components/common/EmptyState'
import { useAuthDomainsList, type AuthDomainListRow } from '@/hooks/useAuthDomain'
import { useApiClient } from '@/providers/ApiClientProvider'
import { AUTH_DOMAIN_SYNC_STATUSES } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Fingerprint } from 'lucide-react'
import { useMemo, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { PROVIDER_OPTIONS } from '@/lib/authDomainProviders'
import { ImpersonationOnlyBadge } from './ImpersonationOnlyBadge'
import { SyncStatusBadge } from './SyncStatusBadge'

const ALL = 'all'

type AuthDomainListProps = {
  onCreateClick: () => void
}

export function AuthDomainList({ onCreateClick }: AuthDomainListProps) {
  const client = useApiClient()
  const navigate = useNavigate()
  const [searchParams, setSearchParams] = useSearchParams()

  const orgFromUrl = searchParams.get('org') ?? ALL
  const [orgFilter, setOrgFilter] = useState<string>(orgFromUrl)
  const [statusFilter, setStatusFilter] = useState<string>(ALL)
  const [search, setSearch] = useState('')

  const orgsQuery = useQuery({
    queryKey: ['orgs', 'directory', { includeDeactivated: true }],
    queryFn: () => client.orgs.list({ includeDeactivated: true }),
    staleTime: 30_000,
  })

  const listQuery = useAuthDomainsList({
    orgSlug: orgFilter !== ALL ? orgFilter : undefined,
  })

  function applyOrgFilter(value: string) {
    setOrgFilter(value)
    const next = new URLSearchParams(searchParams)
    if (value === ALL) {
      next.delete('org')
    } else {
      next.set('org', value)
    }
    setSearchParams(next, { replace: true })
  }

  const rows = useMemo<AuthDomainListRow[]>(() => {
    const raw = listQuery.data ?? []
    const q = search.trim().toLowerCase()
    return raw.filter((d) => {
      if (statusFilter !== ALL && d.syncStatus !== statusFilter) {
        return false
      }
      if (q.length === 0) {
        return true
      }
      return (
        d.domain.toLowerCase().includes(q) ||
        d.slug.toLowerCase().includes(q) ||
        (d.org?.name.toLowerCase().includes(q) ?? false) ||
        (d.org?.slug.toLowerCase().includes(q) ?? false)
      )
    })
  }, [listQuery.data, statusFilter, search])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load auth domains.
      </p>
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="auth-domain-search">Search</Label>
            <Input
              id="auth-domain-search"
              placeholder="Domain, org, or slug"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-56"
            />
          </div>
          <div className="space-y-2">
            <Label>Organization</Label>
            <Select value={orgFilter} onValueChange={applyOrgFilter}>
              <SelectTrigger className="w-full sm:w-56" aria-label="Filter by organization">
                <SelectValue placeholder="Organization" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All organizations</SelectItem>
                {(orgsQuery.data ?? []).map((o) => (
                  <SelectItem key={o.id} value={o.slug}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Sync status</Label>
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="w-full sm:w-44" aria-label="Filter by sync status">
                <SelectValue placeholder="Sync status" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All statuses</SelectItem>
                {AUTH_DOMAIN_SYNC_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => void listQuery.refetch()}>
            Refresh
          </Button>
          <Button type="button" onClick={onCreateClick}>
            New auth domain
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title="No auth domains"
          description="Try changing filters or add a new auth domain."
          icon={Fingerprint}
        />
      ) : (
        <div className="rounded-md border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Domain</TableHead>
                <TableHead>Organization</TableHead>
                <TableHead>Provider</TableHead>
                <TableHead>Verification</TableHead>
                <TableHead>Sync status</TableHead>
                <TableHead>JIT</TableHead>
                <TableHead>Last synced</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <AuthDomainRow
                  key={row.id}
                  row={row}
                  onNavigate={() => navigate(`/admin/auth-domains/${encodeURIComponent(row.slug)}`)}
                />
              ))}
            </TableBody>
          </Table>
        </div>
      )}
    </div>
  )
}

function AuthDomainRow({ row, onNavigate }: { row: AuthDomainListRow; onNavigate: () => void }) {
  const providerLabel =
    PROVIDER_OPTIONS.find((p) => p.code === row.providerType)?.label ?? row.providerType
  const verified = row.verifiedAt != null
  const lastSyncedRaw = row.updatedAt
  const lastSynced = lastSyncedRaw != null ? new Date(lastSyncedRaw).toLocaleString() : '—'

  return (
    <TableRow
      className="hover:bg-muted/50 cursor-pointer"
      onClick={onNavigate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onNavigate()
        }
      }}
      tabIndex={0}
      role="link"
      aria-label={`Open auth domain ${row.domain}`}
    >
      <TableCell className="font-medium">
        <div className="flex flex-wrap items-center gap-2">
          <span>{row.domain}</span>
          {row.impersonationOnly ? <ImpersonationOnlyBadge /> : null}
        </div>
      </TableCell>
      <TableCell>
        {row.org != null ? (
          <div className="flex flex-col">
            <span>{row.org.name}</span>
            <span className="text-muted-foreground font-mono text-xs">{row.org.slug}</span>
          </div>
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </TableCell>
      <TableCell className="text-sm">{providerLabel}</TableCell>
      <TableCell>
        {verified ? (
          <Badge variant="secondary">Verified</Badge>
        ) : (
          <Badge variant="outline">Pending</Badge>
        )}
      </TableCell>
      <TableCell>
        <SyncStatusBadge status={row.syncStatus} />
      </TableCell>
      <TableCell>
        {row.allowJitProvisioning ? (
          <Badge variant="secondary">JIT</Badge>
        ) : (
          <span className="text-muted-foreground text-xs">Invite only</span>
        )}
      </TableCell>
      <TableCell className="text-muted-foreground whitespace-nowrap text-sm">
        {lastSynced}
      </TableCell>
    </TableRow>
  )
}
