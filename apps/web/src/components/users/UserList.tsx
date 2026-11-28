import { ClientPagination } from '@/components/common/ClientPagination'
import { EmptyState } from '@/components/common/EmptyState'
import { QueryError } from '@/components/common/QueryError'
import { AddUserForm } from '@/components/users/AddUserForm'
import {
  buildUnifiedUserRoster,
  filterUnifiedRosterRows,
  type UnifiedRosterRow,
} from '@/components/users/buildUnifiedUserRoster'
import { DeactivateUserDialog } from '@/components/users/DeactivateUserDialog'
import { EditEhrUserDialog } from '@/components/users/EditEhrUserDialog'
import { EditUserDialog } from '@/components/users/EditUserDialog'
import { UserListFeatureFilters } from '@/components/users/UserListFeatureFilters'
import { useCdrEhrUsersList } from '@/hooks/useCdrEhrUsers'
import { useOrgFeatureHolders } from '@/hooks/useAccessVisibility'
import { useClientPagination } from '@/hooks/useClientPagination'
import { useFeatureAccessQuery } from '@/hooks/useFeatureAccess'
import { useLocationsList } from '@/hooks/useLocations'
import { useSessionQuery } from '@/hooks/useSession'
import { useUserMembershipsNavVisibility } from '@/hooks/useUserMemberships'
import {
  useInviteDomainsQuery,
  useInviteUserFromEhrUserMutation,
  useUsersList,
} from '@/hooks/useUsers'
import { beginActAs } from '@/features/presenter/beginActAs'
import { isOperatorSession } from '@/lib/platformAdmin'
import { ApiError } from '@quiver/api-client'
import type { CdrEhrUserResponse, FeatureKey, UserResponse } from '@quiver/types'
import {
  FEATURE_KEYS,
  isPracticeOrgTypeCode,
  ORG_TYPE_BY_KEY,
  PLATFORM_ORG_TYPE_CODE,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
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
import { useMemo, useState, type ReactNode } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'

const NETWORK_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('network')!.code

const ALL = 'all'
const ROLE_ADMIN = 'admin'
const ROLE_MEMBER = 'member'
const SOURCE_ALL = 'all'
const SOURCE_LINKED = 'linked'
const SOURCE_QUIVER_ONLY = 'quiver_only'
const SOURCE_EHR_ONLY = 'ehr_only'

type UserListProps = {
  /** Shown next to the page title for platform-admin org context. */
  contextLabel?: string
  /**
   * Organization type code for the org whose users are being managed (see `ORG_TYPES`).
   * On `/admin/orgs/:slug/users` this is the **effective** org and is never inferred from
   * the operator's home session. On `/users`, when omitted, the signed-in home org type is used.
   */
  effectiveOrgTypeForUsers?: number
  /** When managing a practice-group Network (admin org context or home hat). */
  isPracticeGroupForUsers?: boolean
  /**
   * When true (admin org users route), platform operators can impersonate listed users from the grid.
   */
  showOperatorImpersonate?: boolean
}

function roleLabel(u: UserResponse, showPracticeRoles: boolean): string {
  if (!showPracticeRoles) {
    return u.isAdmin ? 'Admin' : 'User'
  }
  if (u.isAdmin && u.isProvider) {
    return 'Manager · Provider'
  }
  if (u.isAdmin) {
    return 'Manager'
  }
  if (u.isProvider) {
    return 'Provider'
  }
  return 'PCC'
}

function sourceLabel(kind: UnifiedRosterRow['kind']): string {
  switch (kind) {
    case 'linked':
      return 'Both'
    case 'quiver_only':
      return 'Quiver'
    case 'ehr_only':
      return 'EHR'
  }
}

function provisioningBadge(user: UserResponse | null) {
  if (user == null) return null
  if (user.provisioningStatus === 'ehr_imported') {
    return (
      <Badge variant="secondary" className="ml-1">
        EHR — not invited
      </Badge>
    )
  }
  if (user.provisioningStatus === 'invited') {
    return (
      <Badge variant="outline" className="ml-1">
        Invited
      </Badge>
    )
  }
  return null
}

function ehrProviderBadge(ehrUser: CdrEhrUserResponse | null) {
  if (ehrUser == null) {
    return <span className="text-muted-foreground">—</span>
  }
  if (ehrUser.isProvider) {
    return (
      <Badge variant={ehrUser.isProviderOverridden ? 'secondary' : 'default'}>
        {ehrUser.isProviderOverridden ? 'Provider (manual)' : 'Provider'}
      </Badge>
    )
  }
  return <Badge variant="outline">Not provider</Badge>
}

function rowStatus(row: UnifiedRosterRow): 'active' | 'deactivated' {
  const quiverDeactivated = row.quiverUser?.deactivatedAt != null
  const ehrDeactivated = row.ehrUser?.deactivatedAt != null
  if (row.kind === 'ehr_only') {
    return ehrDeactivated ? 'deactivated' : 'active'
  }
  if (row.kind === 'quiver_only') {
    return quiverDeactivated ? 'deactivated' : 'active'
  }
  return quiverDeactivated || ehrDeactivated ? 'deactivated' : 'active'
}

const AUTH_DOMAIN_REQUIRED =
  'Sign-in for this organization isn’t set up yet. A Quiver platform administrator needs to add an active auth domain before you can invite users.'

function emailDomainOf(email: string): string | null {
  const i = email.lastIndexOf('@')
  if (i <= 0 || i === email.length - 1) {
    return null
  }
  return email.slice(i + 1).toLowerCase()
}

function isDomainNotAllowed(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 422 &&
    (err.type === '/problems/domain-not-allowed' || err.type.includes('domain-not-allowed'))
  )
}

function InviteDisabledReason({
  reason,
  children,
}: {
  reason: string | null
  children: ReactNode
}) {
  if (reason == null) {
    return <>{children}</>
  }
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span className="inline-flex">{children}</span>
        </TooltipTrigger>
        <TooltipContent className="max-w-xs">{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

function UserMembershipsNavButton({ user, href }: { user: UserResponse; href: string }) {
  const { visible } = useUserMembershipsNavVisibility(user.slug, user.email ?? undefined)
  if (!visible) {
    return null
  }
  return (
    <Button type="button" variant="outline" size="sm" asChild>
      <Link to={href}>Memberships</Link>
    </Button>
  )
}

export function UserList({
  contextLabel,
  effectiveOrgTypeForUsers,
  isPracticeGroupForUsers = false,
  showOperatorImpersonate = false,
}: UserListProps) {
  const { slug: orgSlugParam } = useParams<{ slug?: string }>()
  const [searchParams, setSearchParams] = useSearchParams()
  const initialFeatureParam = searchParams.get('featureKey')
  const initialFeatureKey =
    initialFeatureParam != null && (FEATURE_KEYS as readonly string[]).includes(initialFeatureParam)
      ? initialFeatureParam
      : ALL
  const initialPracticeParam = searchParams.get('practiceSlug')
  const initialPracticeSlug =
    initialPracticeParam != null && initialPracticeParam.trim().length > 0
      ? initialPracticeParam.trim()
      : ALL

  const orgSlugFromRoute =
    orgSlugParam != null && orgSlugParam.length > 0 ? decodeURIComponent(orgSlugParam) : null
  const [showDeactivated, setShowDeactivated] = useState(false)
  const [roleFilter, setRoleFilter] = useState<string>(ALL)
  const [locationFilter, setLocationFilter] = useState<string>(ALL)
  const [featureFilter, setFeatureFilter] = useState<string>(initialFeatureKey)
  const [practiceFilter, setPracticeFilter] = useState<string>(initialPracticeSlug)
  const [sourceFilter, setSourceFilter] = useState<string>(SOURCE_ALL)
  const [search, setSearch] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [editRow, setEditRow] = useState<UnifiedRosterRow | null>(null)
  const [deactivateUser, setDeactivateUser] = useState<UserResponse | null>(null)
  const [impersonatePendingId, setImpersonatePendingId] = useState<number | null>(null)
  const [invitingSlug, setInvitingSlug] = useState<string | null>(null)

  const client = useApiClient()
  const qc = useQueryClient()
  const { data: session } = useSessionQuery()
  const featureAccessQuery = useFeatureAccessQuery()
  const inviteDomainsQuery = useInviteDomainsQuery()
  const inviteFromEhrMut = useInviteUserFromEhrUserMutation()
  const onAdminOrgUsers = orgSlugFromRoute != null
  const effectiveOrgType = onAdminOrgUsers
    ? effectiveOrgTypeForUsers
    : (effectiveOrgTypeForUsers ?? session?.principal.orgType ?? undefined)
  const orgTypePending = onAdminOrgUsers && effectiveOrgTypeForUsers === undefined
  const practiceOrg = effectiveOrgType !== undefined && isPracticeOrgTypeCode(effectiveOrgType)
  const isPracticeGroupEffective = onAdminOrgUsers
    ? isPracticeGroupForUsers
    : isPracticeGroupForUsers || session?.principal.isPracticeGroup === true
  const isRegularNetwork = effectiveOrgType === NETWORK_ORG_TYPE_CODE && !isPracticeGroupEffective
  const showPracticeRoles = practiceOrg || isPracticeGroupEffective
  const isPlatformEffective = effectiveOrgType === PLATFORM_ORG_TYPE_CODE
  const targetOrgSlug = orgSlugFromRoute ?? session?.principal.orgSlug ?? undefined

  const canReadLocations = useMemo(() => {
    const granted = featureAccessQuery.data?.features ?? []
    return (
      granted.includes('operational.facilities.manage') ||
      granted.includes('org-admin.locations.manage')
    )
  }, [featureAccessQuery.data?.features])

  const featureHoldersQuery = useOrgFeatureHolders(
    targetOrgSlug,
    {
      ...(featureFilter !== ALL ? { featureKey: featureFilter as FeatureKey } : {}),
      ...(isRegularNetwork && practiceFilter !== ALL ? { practiceSlug: practiceFilter } : {}),
    },
    targetOrgSlug != null && (featureFilter !== ALL || isRegularNetwork),
  )

  const networkPractices = featureHoldersQuery.data?.networkPractices ?? []

  function updateFeatureFilter(next: string) {
    setFeatureFilter(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next === ALL) {
      nextParams.delete('featureKey')
    } else {
      nextParams.set('featureKey', next)
    }
    setSearchParams(nextParams, { replace: true })
  }

  function updatePracticeFilter(next: string) {
    setPracticeFilter(next)
    const nextParams = new URLSearchParams(searchParams)
    if (next === ALL) {
      nextParams.delete('practiceSlug')
    } else {
      nextParams.set('practiceSlug', next)
    }
    setSearchParams(nextParams, { replace: true })
  }

  const inviteDomains = inviteDomainsQuery.data?.domains ?? []
  const hasInviteDomains = inviteDomains.length > 0
  const canInviteUsers = isPlatformEffective || hasInviteDomains
  const showAddUserButton = isPlatformEffective || hasInviteDomains
  const showAuthDomainNotice =
    !orgTypePending && !isPlatformEffective && inviteDomainsQuery.isSuccess && !hasInviteDomains
  const inviteDomainSet = useMemo(
    () => new Set(inviteDomains.map((d) => d.domain.toLowerCase())),
    [inviteDomains],
  )
  const showOperator = isOperatorSession(session?.principal, session?.impersonation ?? null)
  const showNonclinicalGrants = showPracticeRoles

  const listQuery = useUsersList({
    includeDeactivated: showDeactivated,
    ...(roleFilter === ROLE_ADMIN ? { isAdmin: true } : {}),
    ...(roleFilter === ROLE_MEMBER ? { isAdmin: false } : {}),
    ...(canReadLocations && locationFilter !== ALL ? { locationId: Number(locationFilter) } : {}),
  })

  const ehrListQuery = useCdrEhrUsersList({ includeDeactivated: showDeactivated }, practiceOrg)

  const locationsQuery = useLocationsList({ includeDeactivated: true }, canReadLocations)

  const locationNameById = useMemo(() => {
    const m = new Map<number, string>()
    for (const l of locationsQuery.data ?? []) {
      m.set(l.id, l.name)
    }
    return m
  }, [locationsQuery.data])

  const showImpersonate = showOperatorImpersonate && showOperator

  function inviteDisabledReason(row: UnifiedRosterRow): string | null {
    if (row.kind !== 'ehr_only' || row.ehrUser == null) {
      return null
    }
    if (row.email == null || row.email.trim().length === 0) {
      return 'EHR record has no email'
    }
    if (!canInviteUsers) {
      return AUTH_DOMAIN_REQUIRED
    }
    const domain = emailDomainOf(row.email)
    if (domain == null || !inviteDomainSet.has(domain)) {
      return 'This email’s domain is not configured for this organization.'
    }
    if (invitingSlug != null && invitingSlug !== row.ehrUser.slug) {
      return 'An invite is already in progress.'
    }
    return null
  }

  async function inviteFromEhrRow(row: UnifiedRosterRow) {
    if (row.ehrUser == null || invitingSlug != null) {
      return
    }
    setInvitingSlug(row.ehrUser.slug)
    try {
      await inviteFromEhrMut.mutateAsync({ ehrUserSlug: row.ehrUser.slug })
      toast.success(
        'User pre-provisioned. They will complete sign-in via SSO when they first sign in.',
      )
    } catch (e) {
      if (isDomainNotAllowed(e)) {
        toast.error("This email's domain is not configured for this organization.")
      } else if (e instanceof ApiError && e.status === 409) {
        toast.error('A user with this email already exists.')
      } else {
        toast.error('Could not invite user.')
      }
    } finally {
      setInvitingSlug(null)
    }
  }

  const holderUserSlugSet = useMemo(() => {
    if (featureFilter === ALL) return null
    return new Set((featureHoldersQuery.data?.holders ?? []).map((h) => h.userSlug))
  }, [featureFilter, featureHoldersQuery.data?.holders])

  const rows = useMemo(() => {
    let baseRows: UnifiedRosterRow[]
    if (!practiceOrg) {
      const raw = listQuery.data ?? []
      const q = search.trim().toLowerCase()
      const filtered =
        q.length === 0
          ? raw
          : raw.filter((u) => {
              const name = [u.firstName, u.lastName].filter(Boolean).join(' ').toLowerCase()
              const email = u.email?.toLowerCase() ?? ''
              return email.includes(q) || name.includes(q)
            })
      baseRows = filtered.map(
        (u): UnifiedRosterRow => ({
          key: `quiver-${u.id}`,
          email: u.email,
          displayName: [u.firstName, u.lastName].filter(Boolean).join(' ') || u.email || '—',
          quiverUser: u,
          ehrUser: null,
          kind: 'quiver_only',
        }),
      )
    } else {
      const merged = buildUnifiedUserRoster(listQuery.data ?? [], ehrListQuery.data ?? [])
      baseRows = filterUnifiedRosterRows(merged, {
        search,
        source:
          sourceFilter === SOURCE_ALL
            ? 'all'
            : (sourceFilter as 'linked' | 'quiver_only' | 'ehr_only'),
      })
    }

    if (holderUserSlugSet != null) {
      return baseRows.filter(
        (r) => r.quiverUser != null && holderUserSlugSet.has(r.quiverUser.slug),
      )
    }
    return baseRows
  }, [practiceOrg, listQuery.data, ehrListQuery.data, search, sourceFilter, holderUserSlugSet])

  const featureFilterActive = featureFilter !== ALL
  const isLoading =
    orgTypePending ||
    listQuery.isLoading ||
    (practiceOrg && ehrListQuery.isLoading) ||
    (featureFilterActive && featureHoldersQuery.isLoading)
  const isError =
    listQuery.isError ||
    (practiceOrg && ehrListQuery.isError) ||
    (featureFilterActive && featureHoldersQuery.isError)

  const filtersActive =
    search.trim().length > 0 ||
    roleFilter !== ALL ||
    (canReadLocations && locationFilter !== ALL) ||
    featureFilter !== ALL ||
    (isRegularNetwork && practiceFilter !== ALL) ||
    sourceFilter !== SOURCE_ALL ||
    showDeactivated

  const pagination = useClientPagination(rows, {
    pageSize: 25,
    resetKey: `${roleFilter}|${locationFilter}|${featureFilter}|${practiceFilter}|${sourceFilter}|${showDeactivated}|${search}|${practiceOrg}`,
  })

  if (isLoading) {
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
      await beginActAs(client, userId)
      await qc.invalidateQueries({ queryKey: ['session'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
      window.location.assign('/')
    } catch (e) {
      const msg = e instanceof ApiError ? (e.detail ?? e.title) : 'Could not start impersonation.'
      toast.error(msg)
    } finally {
      setImpersonatePendingId(null)
    }
  }

  if (isError) {
    return (
      <QueryError
        message="Failed to load users."
        onRetry={() => {
          void listQuery.refetch()
          if (practiceOrg) void ehrListQuery.refetch()
          if (featureFilterActive) void featureHoldersQuery.refetch()
        }}
      />
    )
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h1 className="text-2xl font-semibold tracking-tight">
          {effectiveOrgType === PLATFORM_ORG_TYPE_CODE ? 'Platform Users' : 'Users'}
        </h1>
        {contextLabel != null && contextLabel.length > 0 ? (
          <p className="text-muted-foreground font-mono text-sm">{contextLabel}</p>
        ) : null}
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
          <div className="space-y-2">
            <Label htmlFor="user-search">Search</Label>
            <Input
              id="user-search"
              placeholder="Name or email"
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
                <SelectItem value={ROLE_ADMIN}>
                  {showPracticeRoles ? 'Managers only' : 'Admins only'}
                </SelectItem>
                <SelectItem value={ROLE_MEMBER}>
                  {showPracticeRoles ? 'Non-managers only' : 'Users only'}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
          {practiceOrg ? (
            <div className="space-y-2">
              <Label>Source</Label>
              <Select value={sourceFilter} onValueChange={setSourceFilter}>
                <SelectTrigger className="w-full sm:w-44">
                  <SelectValue placeholder="Source" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={SOURCE_ALL}>All sources</SelectItem>
                  <SelectItem value={SOURCE_LINKED}>Linked</SelectItem>
                  <SelectItem value={SOURCE_QUIVER_ONLY}>Quiver only</SelectItem>
                  <SelectItem value={SOURCE_EHR_ONLY}>EHR only</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          {canReadLocations ? (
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
          ) : null}
          <UserListFeatureFilters
            allValue={ALL}
            effectiveOrgType={effectiveOrgType}
            isRegularNetwork={isRegularNetwork}
            featureFilter={featureFilter}
            practiceFilter={practiceFilter}
            networkPractices={networkPractices}
            onFeatureChange={updateFeatureFilter}
            onPracticeChange={updatePracticeFilter}
          />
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
        {inviteDomainsQuery.isLoading && !isPlatformEffective ? (
          <Skeleton className="h-9 w-24" />
        ) : inviteDomainsQuery.isError && !isPlatformEffective ? (
          <QueryError
            message="Could not load email domains."
            onRetry={() => void inviteDomainsQuery.refetch()}
          />
        ) : showAddUserButton ? (
          <Button type="button" onClick={() => setAddOpen(true)}>
            Add user
          </Button>
        ) : showAuthDomainNotice ? (
          <p className="text-muted-foreground max-w-md text-sm">
            {AUTH_DOMAIN_REQUIRED}{' '}
            {showOperator && orgSlugFromRoute != null ? (
              <Link
                className="text-foreground underline underline-offset-4"
                to={`/admin/orgs/${encodeURIComponent(orgSlugFromRoute)}/auth-domains`}
              >
                Configure auth domain
              </Link>
            ) : null}
          </p>
        ) : null}
      </div>

      {rows.length === 0 ? (
        <EmptyState
          title={
            filtersActive
              ? 'No users match'
              : showAuthDomainNotice
                ? 'Cannot invite users yet'
                : 'No users yet'
          }
          description={
            filtersActive
              ? 'Try changing filters or add a user.'
              : showAuthDomainNotice
                ? AUTH_DOMAIN_REQUIRED
                : 'Add a user to get started.'
          }
          icon={Users}
          noFilterMatches={filtersActive}
        />
      ) : (
        <>
          <Table accessibleName="Users">
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Email</TableHead>
                {practiceOrg ? <TableHead>Source</TableHead> : null}
                <TableHead>Role</TableHead>
                {practiceOrg ? <TableHead>EHR provider</TableHead> : null}
                {canReadLocations ? <TableHead>Locations</TableHead> : null}
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {pagination.pageItems.map((row) => {
                const u = row.quiverUser
                const status = rowStatus(row)
                const ehrInviteDisabled = inviteDisabledReason(row)
                const impersonateBlocked =
                  u == null ||
                  u.deactivatedAt != null ||
                  (effectiveOrgTypeForUsers === PLATFORM_ORG_TYPE_CODE && u.isAdmin)
                const locationSummary =
                  u == null || u.locationIds.length === 0
                    ? null
                    : u.locationIds.map((id) => locationNameById.get(id) ?? `#${id}`).join(', ')

                return (
                  <TableRow key={row.key}>
                    <TableCell className="font-medium">
                      <span className="inline-flex flex-wrap items-center gap-1">
                        {u != null ? (
                          <Link
                            to={
                              orgSlugFromRoute != null
                                ? `/admin/orgs/${encodeURIComponent(orgSlugFromRoute)}/users/${encodeURIComponent(u.slug)}`
                                : `/users/${encodeURIComponent(u.slug)}`
                            }
                            className="text-primary underline-offset-4 hover:underline"
                          >
                            {row.displayName}
                          </Link>
                        ) : (
                          row.displayName
                        )}
                        {provisioningBadge(u)}
                      </span>
                    </TableCell>
                    <TableCell
                      className="max-w-[200px] truncate font-mono text-sm"
                      title={row.email ?? undefined}
                    >
                      {row.email ?? (
                        <Badge variant="outline" className="font-sans">
                          No email
                        </Badge>
                      )}
                    </TableCell>
                    {practiceOrg ? (
                      <TableCell>
                        <Badge variant="outline">{sourceLabel(row.kind)}</Badge>
                      </TableCell>
                    ) : null}
                    <TableCell>
                      {u != null ? (
                        <Badge variant={u.isAdmin ? 'secondary' : 'outline'}>
                          {roleLabel(u, showPracticeRoles)}
                        </Badge>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </TableCell>
                    {practiceOrg ? <TableCell>{ehrProviderBadge(row.ehrUser)}</TableCell> : null}
                    {canReadLocations ? (
                      <TableCell className="max-w-[220px] text-sm">
                        {locationSummary == null ? (
                          <span className="text-muted-foreground">—</span>
                        ) : (
                          <span className="line-clamp-2" title={locationSummary}>
                            {locationSummary}
                          </span>
                        )}
                      </TableCell>
                    ) : null}
                    <TableCell>
                      {status === 'deactivated' ? (
                        <Badge variant="outline">Deactivated</Badge>
                      ) : (
                        <Badge variant="default">Active</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex flex-wrap justify-end gap-2">
                        {showImpersonate && u != null ? (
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
                        {u != null ? (
                          <UserMembershipsNavButton
                            user={u}
                            href={
                              orgSlugFromRoute != null
                                ? `/admin/orgs/${encodeURIComponent(orgSlugFromRoute)}/users/${encodeURIComponent(u.slug)}`
                                : `/users/${encodeURIComponent(u.slug)}`
                            }
                          />
                        ) : null}
                        {row.kind === 'ehr_only' && row.ehrUser != null ? (
                          <InviteDisabledReason reason={ehrInviteDisabled}>
                            <Button
                              type="button"
                              variant="default"
                              size="sm"
                              disabled={ehrInviteDisabled != null || invitingSlug != null}
                              onClick={() => void inviteFromEhrRow(row)}
                            >
                              {invitingSlug === row.ehrUser.slug ? 'Inviting…' : 'Invite'}
                            </Button>
                          </InviteDisabledReason>
                        ) : null}
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={row.kind === 'ehr_only' ? false : u?.deactivatedAt != null}
                          onClick={() => setEditRow(row)}
                        >
                          Edit
                        </Button>
                        {u != null ? (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={u.deactivatedAt != null}
                            onClick={() => setDeactivateUser(u)}
                          >
                            Deactivate
                          </Button>
                        ) : null}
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

      <AddUserForm
        open={addOpen}
        onOpenChange={setAddOpen}
        locationOptions={locationsQuery.data ?? []}
        showPracticeRoles={showPracticeRoles}
        isPracticeGroup={isPracticeGroupEffective}
        showNonclinicalGrants={showNonclinicalGrants}
      />
      {editRow?.quiverUser != null ? (
        <EditUserDialog
          user={editRow.quiverUser}
          ehrUser={editRow.ehrUser}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditRow(null)
            }
          }}
          locationOptions={locationsQuery.data ?? []}
          showPracticeRoles={showPracticeRoles}
          isPracticeGroup={isPracticeGroupEffective}
          showNonclinicalGrants={showNonclinicalGrants}
        />
      ) : null}
      {editRow?.quiverUser == null && editRow?.ehrUser != null ? (
        <EditEhrUserDialog
          ehrUser={editRow.ehrUser}
          open
          onOpenChange={(o) => {
            if (!o) {
              setEditRow(null)
            }
          }}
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
