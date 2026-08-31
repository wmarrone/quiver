import { useCdrEhrListsQuery } from '@/hooks/useCdrEhrLists'
import type {
  CdrEhrListManagedCarePlanRow,
  CdrEhrListReferralSourceRow,
  CdrEhrListTagRow,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'

const ALL_TYPES = '__all__'

type EhrListsPanelProps = {
  orgSlug: string
}

function nameMatches(name: string, q: string): boolean {
  if (q.length === 0) return true
  return name.toLowerCase().includes(q)
}

function StatusBadge({ deactivatedAt }: { deactivatedAt: string | null }) {
  if (deactivatedAt == null) {
    return <Badge variant="secondary">Active</Badge>
  }
  return <Badge variant="outline">Inactive</Badge>
}

function HydrateEmpty({ orgSlug, kind }: { orgSlug: string; kind: string }) {
  const ehrPath = `/admin/orgs/${encodeURIComponent(orgSlug)}/ehr`
  return (
    <p className="text-muted-foreground text-sm">
      None harvested. Run{' '}
      <Link className="text-foreground underline underline-offset-2" to={ehrPath}>
        Hydrate metadata
      </Link>{' '}
      on EHR connection to pull {kind}.
    </p>
  )
}

function TagColorDot({ color }: { color: string | null }) {
  if (color == null || color.trim().length === 0) {
    return null
  }
  return (
    <span
      aria-hidden
      className="inline-block size-3 rounded-full border border-black/10"
      style={{ backgroundColor: color }}
    />
  )
}

export function EhrListsPanel({ orgSlug }: EhrListsPanelProps) {
  const listQuery = useCdrEhrListsQuery()
  const [search, setSearch] = useState('')
  const [showInactive, setShowInactive] = useState(false)
  const [tagType, setTagType] = useState(ALL_TYPES)

  const q = search.trim().toLowerCase()
  const tags = listQuery.data?.tags ?? []
  const plans = listQuery.data?.managedCarePlans ?? []
  const referrals = listQuery.data?.referralSources ?? []

  const tagTypes = useMemo(() => {
    const set = new Set<string>()
    for (const row of tags) {
      if (row.tagType != null && row.tagType.length > 0) {
        set.add(row.tagType)
      }
    }
    return [...set].sort((a, b) => a.localeCompare(b, 'en'))
  }, [tags])

  const visibleTags = useMemo(() => {
    return tags.filter((row) => {
      if (!showInactive && row.deactivatedAt != null) return false
      if (tagType !== ALL_TYPES && row.tagType !== tagType) return false
      return nameMatches(row.name, q)
    })
  }, [tags, showInactive, tagType, q])

  const visiblePlans = useMemo(() => {
    return plans.filter((row) => {
      if (!showInactive && row.deactivatedAt != null) return false
      return (
        nameMatches(row.name, q) ||
        (row.managedCareProviderName != null && nameMatches(row.managedCareProviderName, q))
      )
    })
  }, [plans, showInactive, q])

  const visibleReferrals = useMemo(() => {
    return referrals.filter((row) => {
      if (!showInactive && row.deactivatedAt != null) return false
      return nameMatches(row.name, q) || (row.parentName != null && nameMatches(row.parentName, q))
    })
  }, [referrals, showInactive, q])

  if (listQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (listQuery.isError || listQuery.data == null) {
    return (
      <p className="text-destructive text-sm" role="alert">
        Failed to load EHR lists.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        Harvested EHR catalogs for this practice (Suno tags, managed-care plans, and referral
        sources). These are not Location tags. Inactive rows stay so historical CSV names can still
        resolve.
      </p>
      <div className="flex flex-wrap items-end gap-4">
        <div className="min-w-48 flex-1 space-y-1">
          <Label htmlFor="ehr-lists-search">Search</Label>
          <Input
            id="ehr-lists-search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by name"
          />
        </div>
        <div className="flex items-center gap-2 pb-2">
          <Switch
            id="ehr-lists-show-inactive"
            checked={showInactive}
            onCheckedChange={setShowInactive}
          />
          <Label htmlFor="ehr-lists-show-inactive">Show inactive</Label>
        </div>
      </div>
      <Tabs defaultValue="tags">
        <TabsList>
          <TabsTrigger value="tags">Tags ({tags.length})</TabsTrigger>
          <TabsTrigger value="plans">Managed care plans ({plans.length})</TabsTrigger>
          <TabsTrigger value="referrals">Referral sources ({referrals.length})</TabsTrigger>
        </TabsList>
        <TabsContent value="tags" className="space-y-3">
          {tagTypes.length > 0 ? (
            <div className="max-w-xs space-y-1">
              <Label htmlFor="ehr-lists-tag-type">Type</Label>
              <Select value={tagType} onValueChange={setTagType}>
                <SelectTrigger id="ehr-lists-tag-type" aria-label="Filter tags by type">
                  <SelectValue placeholder="All types" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_TYPES}>All types</SelectItem>
                  {tagTypes.map((t) => (
                    <SelectItem key={t} value={t}>
                      {t}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <TagsTable orgSlug={orgSlug} harvested={tags.length} rows={visibleTags} />
        </TabsContent>
        <TabsContent value="plans">
          <PlansTable orgSlug={orgSlug} harvested={plans.length} rows={visiblePlans} />
        </TabsContent>
        <TabsContent value="referrals">
          <ReferralsTable orgSlug={orgSlug} harvested={referrals.length} rows={visibleReferrals} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function TagsTable({
  orgSlug,
  harvested,
  rows,
}: {
  orgSlug: string
  harvested: number
  rows: readonly CdrEhrListTagRow[]
}) {
  if (harvested === 0) {
    return <HydrateEmpty orgSlug={orgSlug} kind="tags" />
  }
  if (rows.length === 0) {
    return <p className="text-muted-foreground text-sm">No tags match the current filters.</p>
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">Color</span>
          </TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>EHR id</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.slug}>
            <TableCell>
              <TagColorDot color={row.color} />
            </TableCell>
            <TableCell className="font-medium" title={row.tooltip ?? undefined}>
              {row.name}
            </TableCell>
            <TableCell className="text-muted-foreground">{row.tagType ?? '—'}</TableCell>
            <TableCell className="font-mono text-xs">{row.ehrId ?? '—'}</TableCell>
            <TableCell>
              <StatusBadge deactivatedAt={row.deactivatedAt} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function PlansTable({
  orgSlug,
  harvested,
  rows,
}: {
  orgSlug: string
  harvested: number
  rows: readonly CdrEhrListManagedCarePlanRow[]
}) {
  if (harvested === 0) {
    return <HydrateEmpty orgSlug={orgSlug} kind="managed-care plans" />
  }
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No managed-care plans match the current filters.
      </p>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Payer / network</TableHead>
          <TableHead>EHR id</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.slug}>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell className="text-muted-foreground">
              {row.managedCareProviderName ?? '—'}
            </TableCell>
            <TableCell className="font-mono text-xs">{row.ehrId ?? '—'}</TableCell>
            <TableCell>
              <StatusBadge deactivatedAt={row.deactivatedAt} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

function ReferralsTable({
  orgSlug,
  harvested,
  rows,
}: {
  orgSlug: string
  harvested: number
  rows: readonly CdrEhrListReferralSourceRow[]
}) {
  if (harvested === 0) {
    return <HydrateEmpty orgSlug={orgSlug} kind="referral sources" />
  }
  if (rows.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">
        No referral sources match the current filters.
      </p>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Parent</TableHead>
          <TableHead>EHR id</TableHead>
          <TableHead>Status</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {rows.map((row) => (
          <TableRow key={row.slug}>
            <TableCell className="font-medium">{row.name}</TableCell>
            <TableCell className="text-muted-foreground">{row.parentName ?? '—'}</TableCell>
            <TableCell className="font-mono text-xs">{row.ehrId ?? '—'}</TableCell>
            <TableCell>
              <StatusBadge deactivatedAt={row.deactivatedAt} />
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
