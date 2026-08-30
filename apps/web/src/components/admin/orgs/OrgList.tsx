import { ClientPagination } from '@/components/common/ClientPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { HipaaBaBadge } from '@/components/common/HipaaBaBadge'
import { QueryError } from '@/components/common/QueryError'
import { useClientPagination } from '@/hooks/useClientPagination'
import { useOrgIdsWithHipaaBa } from '@/hooks/useOrgRelationships'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { OrgListResponse } from '@quiver/types'
import { EHR_SYSTEM_BY_CODE, formatEhrBindingLabel, formatOrgTypeLabel, ORG_TYPE_BY_CODE } from '@quiver/types'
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
import { Switch } from '@quiver/core-ui/components/ui/switch'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Building2, Stethoscope } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'

type OrgListProps = {
  onCreateClick: () => void
}

export function OrgList({ onCreateClick }: OrgListProps) {
  const client = useApiClient()
  const navigate = useNavigate()
  const [typeFilter, setTypeFilter] = useState<string>('all')
  const [includeDeactivated, setIncludeDeactivated] = useState(false)
  const [search, setSearch] = useState('')

  const listQuery = useQuery({
    queryKey: ['orgs', { includeDeactivated, typeFilter }],
    queryFn: () =>
      client.orgs.list({
        includeDeactivated,
        ...(typeFilter !== 'all' ? { type: Number(typeFilter) } : {}),
      }),
  })

  const baIdsQuery = useOrgIdsWithHipaaBa()

  const rows = useMemo(() => {
    const raw = listQuery.data ?? []
    const q = search.trim().toLowerCase()
    if (q.length === 0) {
      return raw
    }
    return raw.filter((o) => {
      if (o.name.toLowerCase().includes(q) || o.slug.toLowerCase().includes(q)) return true
      if (o.ehrPracticeId != null && o.ehrPracticeId.toLowerCase().includes(q)) return true
      const vendor = o.ehrSystem != null ? EHR_SYSTEM_BY_CODE.get(o.ehrSystem)?.name : undefined
      return vendor != null && vendor.toLowerCase().includes(q)
    })
  }, [listQuery.data, search])

  const filtersActive = search.trim().length > 0 || typeFilter !== 'all' || includeDeactivated
  const pagination = useClientPagination(rows, {
    pageSize: 25,
    resetKey: `${typeFilter}|${includeDeactivated}|${search}`,
  })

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
      <QueryError
        message="Failed to load organizations."
        onRetry={() => void listQuery.refetch()}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="org-search">Search</Label>
            <Input
              id="org-search"
              placeholder="Name or slug"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full sm:w-56"
            />
          </div>
          <div className="space-y-2">
            <Label>Type</Label>
            <Select value={typeFilter} onValueChange={setTypeFilter}>
              <SelectTrigger className="w-full sm:w-48">
                <SelectValue placeholder="Type" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All types</SelectItem>
                {Array.from(ORG_TYPE_BY_CODE.values()).map((t) => (
                  <SelectItem key={t.code} value={String(t.code)}>
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-2 pb-0.5">
            <Switch
              id="include-deactivated"
              checked={includeDeactivated}
              onCheckedChange={(c) => setIncludeDeactivated(c === true)}
            />
            <Label htmlFor="include-deactivated" className="text-sm font-normal">
              Include deactivated
            </Label>
          </div>
        </div>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" onClick={() => void listQuery.refetch()}>
            Refresh
          </Button>
          <Button type="button" onClick={onCreateClick}>
            New organization
          </Button>
        </div>
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title={filtersActive ? 'No organizations match' : 'No organizations yet'}
          description={
            filtersActive
              ? 'Try changing filters or search.'
              : 'Create a new organization to get started.'
          }
          icon={Building2}
          noFilterMatches={filtersActive}
        />
      ) : (
        <>
          <Table accessibleName="Organizations">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>EHR</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Users</TableHead>
                <TableHead className="text-right">Locations</TableHead>
                <TableHead className="w-24">BA</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.pageItems.map((org) => (
                <OrgRow
                  key={org.id}
                  org={org}
                  showBa={baIdsQuery.data?.has(org.id) === true}
                  onNavigate={() => navigate(`/admin/orgs/${encodeURIComponent(org.slug)}`)}
                />
              ))}
            </TableBody>
          </Table>
          <ClientPagination pagination={pagination} />
        </>
      )}
    </div>
  )
}

function OrgRow({
  org,
  showBa,
  onNavigate,
}: {
  org: OrgListResponse
  showBa: boolean
  onNavigate: () => void
}) {
  const typeName = formatOrgTypeLabel(org.type, org.isPracticeGroup)
  const ehrLabel = formatEhrBindingLabel(org.ehrSystem, org.ehrPracticeId)
  const deactivated = org.deactivatedAt != null

  return (
    <TableRow
      className="hover:bg-muted/50 cursor-pointer"
      data-slug={org.slug}
      onClick={onNavigate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onNavigate()
        }
      }}
      tabIndex={0}
      role="link"
      aria-label={`Open organization ${org.name}`}
    >
      <TableCell className="font-medium">
        <span className="flex items-center gap-1.5">
          {org.name}
          {org.isPracticeGroup ? (
            <span title="Practice group">
              <Stethoscope className="text-muted-foreground size-3.5 shrink-0" aria-hidden />
            </span>
          ) : null}
        </span>
      </TableCell>
      <TableCell>{typeName}</TableCell>
      <TableCell>
        {ehrLabel != null ? ehrLabel : <span className="text-muted-foreground">—</span>}
      </TableCell>
      <TableCell>
        {deactivated ? (
          <Badge variant="outline">Deactivated</Badge>
        ) : (
          <Badge variant="secondary">Active</Badge>
        )}
      </TableCell>
      <TableCell
        className="text-right tabular-nums"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Link
          to={`/admin/orgs/${encodeURIComponent(org.slug)}/users`}
          className="text-primary underline-offset-4 hover:underline"
          aria-label={`View users for ${org.name} (${org.userCount})`}
          onClick={(e) => e.stopPropagation()}
        >
          {org.userCount}
        </Link>
      </TableCell>
      <TableCell
        className="text-right tabular-nums"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => e.stopPropagation()}
      >
        <Link
          to={`/admin/orgs/${encodeURIComponent(org.slug)}/locations`}
          className="text-primary underline-offset-4 hover:underline"
          aria-label={`View locations for ${org.name} (${org.locationCount})`}
          onClick={(e) => e.stopPropagation()}
        >
          {org.locationCount}
        </Link>
      </TableCell>
      <TableCell>
        {showBa ? <HipaaBaBadge /> : <span className="text-muted-foreground">—</span>}
      </TableCell>
    </TableRow>
  )
}
