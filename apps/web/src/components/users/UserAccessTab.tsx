import { QueryError } from '@/components/common/QueryError'
import { useUserAccess, useUserAccessHistory } from '@/hooks/useAccessVisibility'
import {
  ORG_TYPE_BY_CODE,
  type AccessVisibilityPlainReason,
  type UserAccessHistoryItem,
} from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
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
import { useMemo, useState } from 'react'

const ALL_ORGS = '__all__'

function formatDateTime(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  })
}

function plainReasonBadgeVariant(
  granted: boolean,
  reason: AccessVisibilityPlainReason,
): 'default' | 'secondary' | 'outline' {
  if (granted) return reason === 'granted by assignment' ? 'default' : 'secondary'
  return 'outline'
}

function formatPracticesDetail(val: unknown): string | null {
  if (val === 'all') return 'entire network'
  if (Array.isArray(val)) return `${val.length} practice${val.length === 1 ? '' : 's'}`
  return null
}

function summarizeHistoryItem(item: UserAccessHistoryItem): string {
  const d = item.details
  const featureKey = typeof d.featureKey === 'string' ? d.featureKey : null
  const reasonCode = typeof d.reasonCode === 'string' ? d.reasonCode : null
  const practiceText = formatPracticesDetail(d.practices)
  const beforeText = formatPracticesDetail(d.beforePractices)
  const afterText = formatPracticesDetail(d.afterPractices)
  const trigger = typeof d.trigger === 'string' ? d.trigger : null

  switch (item.action) {
    case 'FEATURE_ASSIGNMENT_GRANTED':
      return `Assigned ${featureKey ?? 'feature'}${practiceText != null ? ` (${practiceText})` : ''}${reasonCode != null ? ` · ${reasonCode}` : ''}`
    case 'FEATURE_ASSIGNMENT_UPDATED':
      return `Updated practices for ${featureKey ?? 'feature'}${beforeText != null && afterText != null ? ` (${beforeText} → ${afterText})` : ''}${trigger != null ? ` · ${trigger}` : ''}`
    case 'FEATURE_ASSIGNMENT_REVOKED':
      return `Revoked ${featureKey ?? 'feature'}${trigger != null ? ` (${trigger})` : ''}`
    case 'MEMBERSHIP_ADDED':
      return 'Membership added'
    case 'MEMBERSHIP_UPDATED':
      return 'Membership role or scope updated'
    case 'MEMBERSHIP_REMOVED':
      return 'Membership removed'
    case 'HOME_ORG_CHANGED':
      return 'Home organization changed'
    case 'USER_CREATED':
      return 'User created'
    case 'USER_UPDATED':
      return 'User role or scope updated'
    case 'USER_DEACTIVATED':
      return 'User deactivated'
    case 'FEATURE_OVERRIDE_UPDATED':
      return 'Organization feature grants updated'
    default:
      return item.action
  }
}

export function UserAccessTab({ userSlug }: { userSlug: string }) {
  const [selectedOrgSlug, setSelectedOrgSlug] = useState<string>(ALL_ORGS)
  const [onlyGranted, setOnlyGranted] = useState(false)

  const orgSlugParam = selectedOrgSlug === ALL_ORGS ? undefined : selectedOrgSlug
  const accessQuery = useUserAccess(userSlug, { orgSlug: orgSlugParam })
  const historyQuery = useUserAccessHistory(userSlug, { orgSlug: orgSlugParam, limit: 25 })

  const hats = accessQuery.data?.hats ?? []
  const historyItems = useMemo(
    () => historyQuery.data?.pages.flatMap((p) => p.items) ?? [],
    [historyQuery.data],
  )

  return (
    <div className="flex flex-col gap-6">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <CardTitle>Effective access</CardTitle>
            <p className="text-muted-foreground text-sm">
              What this user can currently do under each visible organization hat, and why.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-4">
            {hats.length > 1 ? (
              <div className="flex items-center gap-2">
                <Label htmlFor="access-org-filter" className="text-xs">
                  Organization
                </Label>
                <Select value={selectedOrgSlug} onValueChange={setSelectedOrgSlug}>
                  <SelectTrigger id="access-org-filter" className="w-48">
                    <SelectValue placeholder="All visible orgs" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_ORGS}>All visible orgs</SelectItem>
                    {hats.map((h) => (
                      <SelectItem key={h.org.slug} value={h.org.slug}>
                        {h.org.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Switch
                id="access-only-granted"
                checked={onlyGranted}
                onCheckedChange={setOnlyGranted}
              />
              <Label htmlFor="access-only-granted" className="cursor-pointer text-sm font-normal">
                Granted only
              </Label>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-6">
          {accessQuery.isLoading ? (
            <div className="space-y-3">
              <Skeleton className="h-8 w-1/3" />
              <Skeleton className="h-40 w-full" />
            </div>
          ) : accessQuery.isError ? (
            <QueryError
              message="Could not load effective access."
              onRetry={() => void accessQuery.refetch()}
            />
          ) : hats.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No visible organization hats found for this user.
            </p>
          ) : (
            hats.map((hat) => {
              const visibleFeatures = onlyGranted
                ? hat.features.filter((f) => f.granted)
                : hat.features
              const orgTypeName = ORG_TYPE_BY_CODE.get(hat.org.type)?.name ?? `Type ${hat.org.type}`
              return (
                <div key={hat.org.slug} className="space-y-3 rounded-md border p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-base font-semibold">{hat.org.name}</h3>
                      <Badge variant="outline">{orgTypeName}</Badge>
                      {hat.org.isPracticeGroup ? (
                        <Badge variant="outline">Practice group</Badge>
                      ) : null}
                      {hat.isHomeOrg ? <Badge variant="secondary">Home</Badge> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <Badge variant={hat.isAdmin ? 'secondary' : 'outline'}>{hat.roleLabel}</Badge>
                      {hat.nonclinicalScope.scope !== 'unrestricted' ? (
                        <Badge variant="outline">
                          Scope: {hat.nonclinicalScope.scope}
                          {hat.nonclinicalScope.operatingUnits.length > 0
                            ? ` (${hat.nonclinicalScope.operatingUnits.map((u) => u.name).join(', ')})`
                            : ''}
                        </Badge>
                      ) : null}
                    </div>
                  </div>

                  {visibleFeatures.length === 0 ? (
                    <p className="text-muted-foreground text-sm">
                      No features granted on this hat.
                    </p>
                  ) : (
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Feature</TableHead>
                          <TableHead>Status</TableHead>
                          <TableHead>Scope & assignment</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {visibleFeatures.map((f) => (
                          <TableRow key={f.featureKey}>
                            <TableCell className="text-sm font-medium">{f.label}</TableCell>
                            <TableCell>
                              <Badge variant={plainReasonBadgeVariant(f.granted, f.plainReason)}>
                                {f.plainReason}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-muted-foreground text-xs">
                              {f.assignment != null ? (
                                <div className="space-y-1">
                                  <div className="flex flex-wrap gap-1">
                                    {f.assignment.allPractices ? (
                                      <Badge variant="secondary">Entire network</Badge>
                                    ) : (
                                      f.assignment.practices.map((p) => (
                                        <Badge key={p.slug} variant="secondary">
                                          {p.name}
                                        </Badge>
                                      ))
                                    )}
                                  </div>
                                  <p>
                                    {f.assignment.grantedBy != null
                                      ? `By ${f.assignment.grantedBy.name} · `
                                      : ''}
                                    {f.assignment.grantedVia} · {f.assignment.reasonCode} ·{' '}
                                    {formatDateTime(f.assignment.grantedAt)}
                                  </p>
                                </div>
                              ) : (
                                '—'
                              )}
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
                </div>
              )
            })
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Access history</CardTitle>
          <p className="text-muted-foreground text-sm">
            Audited changes to memberships, roles, non-clinical scope, feature assignments, and org
            grants.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {historyQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : historyQuery.isError ? (
            <QueryError
              message="Could not load access history."
              onRetry={() => void historyQuery.refetch()}
            />
          ) : historyItems.length === 0 ? (
            <p className="text-muted-foreground text-sm">No access changes recorded yet.</p>
          ) : (
            <>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>When</TableHead>
                    <TableHead>Organization</TableHead>
                    <TableHead>Change</TableHead>
                    <TableHead>Actor</TableHead>
                    <TableHead>Channel</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {historyItems.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="whitespace-nowrap text-xs">
                        {formatDateTime(item.createdAt)}
                      </TableCell>
                      <TableCell className="text-xs">{item.orgName ?? '—'}</TableCell>
                      <TableCell className="text-xs">{summarizeHistoryItem(item)}</TableCell>
                      <TableCell className="text-xs">{item.actorName ?? 'System'}</TableCell>
                      <TableCell>
                        <Badge variant="outline">{item.channel}</Badge>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {historyQuery.hasNextPage ? (
                <div className="flex justify-center">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={historyQuery.isFetchingNextPage}
                    onClick={() => void historyQuery.fetchNextPage()}
                  >
                    {historyQuery.isFetchingNextPage ? 'Loading…' : 'Load more'}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
