import { AddUserMembershipDialog } from '@/components/users/AddUserMembershipDialog'
import { ChangeHomeOrgDialog } from '@/components/users/ChangeHomeOrgDialog'
import { NetworkFeatureAssignmentsSection } from '@/components/users/NetworkFeatureAssignmentsSection'
import { NonclinicalAccessFields } from '@/components/users/NonclinicalAccessFields'
import {
  useCanAddUserMembership,
  useDeleteUserMembershipMutation,
  usePatchUserMembershipMutation,
  useUserMemberships,
} from '@/hooks/useUserMemberships'
import { useSessionQuery } from '@/hooks/useSession'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'
import type { OrgResponse, UserOrgMembershipResponse } from '@quiver/types'
import {
  formatMembershipRoleLabel,
  orgUsesNonclinicalGrants,
  orgUsesPracticeRoles,
  ORG_TYPE_BY_CODE,
  ORG_TYPE_BY_KEY,
} from '@quiver/types'

const NETWORK_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('network')!.code
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@quiver/core-ui/components/ui/alert-dialog'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@quiver/core-ui/components/ui/tooltip'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { toast } from 'sonner'

function removeErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return 'Could not remove membership.'
  }
  if (err.status === 409) {
    return 'Cannot remove the user’s last active membership.'
  }
  return err.detail ?? 'Could not remove membership.'
}

function MembershipRoleFlags({
  userSlug,
  membership,
}: {
  userSlug: string
  membership: UserOrgMembershipResponse
}) {
  const patchMut = usePatchUserMembershipMutation(userSlug)
  const client = useApiClient()
  const { data: session } = useSessionQuery()
  const practiceRoles = orgUsesPracticeRoles(membership.orgType, membership.isPracticeGroup)
  const usesGrants = orgUsesNonclinicalGrants(membership.orgType, membership.isPracticeGroup)
  const roleDisplay = formatMembershipRoleLabel(
    membership.orgType,
    membership.isPracticeGroup,
    membership.isAdmin,
    membership.isProvider,
  )
  const inactive = membership.deactivatedAt != null
  const callerKind = session?.principal.nonclinicalScopeKind ?? 'unrestricted'
  const grantsReadOnly =
    inactive || (callerKind === 'units' && membership.nonclinicalScope === 'practice')

  const unitsQuery = useQuery({
    queryKey: ['operatingUnits', { xOrgContext: membership.orgSlug }],
    queryFn: () => client.operatingUnits.list({}, membership.orgSlug),
    enabled: usesGrants && !inactive,
  })
  const units = (unitsQuery.data ?? [])
    .filter((u) => u.deactivatedAt == null)
    .filter((u) => (membership.isPracticeGroup ? u.kind === 'group' : true))
    .map((u) => ({ slug: u.slug, name: u.name }))

  async function toggle(field: 'isAdmin' | 'isProvider', next: boolean) {
    try {
      await patchMut.mutateAsync({
        orgSlug: membership.orgSlug,
        body: { [field]: next },
      })
    } catch (err) {
      if (err instanceof ApiError && err.type.includes('invalid-role')) {
        toast.error('Provider is only allowed on practice and practice-group organizations.')
      } else {
        toast.error('Could not update membership.')
      }
    }
  }

  async function saveGrant(next: {
    nonclinicalScope: UserOrgMembershipResponse['nonclinicalScope']
    operatingUnitSlugs: string[]
  }) {
    try {
      await patchMut.mutateAsync({
        orgSlug: membership.orgSlug,
        body: {
          nonclinicalScope: next.nonclinicalScope,
          operatingUnitSlugs: next.operatingUnitSlugs,
        },
      })
    } catch {
      toast.error('Could not update non-clinical access.')
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-4">
        <Badge variant={membership.isAdmin ? 'secondary' : 'outline'}>{roleDisplay}</Badge>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox
            checked={membership.isAdmin}
            disabled={inactive || grantsReadOnly || patchMut.isPending}
            onCheckedChange={(v) => void toggle('isAdmin', v === true)}
          />
          {practiceRoles ? 'Manager' : 'Admin'}
        </label>
        {practiceRoles ? (
          <label className="flex items-center gap-2 text-sm">
            <Checkbox
              checked={membership.isProvider}
              disabled={inactive || grantsReadOnly || patchMut.isPending}
              onCheckedChange={(v) => void toggle('isProvider', v === true)}
            />
            Provider
          </label>
        ) : null}
      </div>
      {usesGrants && !inactive ? (
        <NonclinicalAccessFields
          idPrefix={`membership-${membership.orgSlug}`}
          disabled={grantsReadOnly || patchMut.isPending}
          entirePracticeLabel={
            membership.isPracticeGroup ? 'Entire practice group' : 'Entire practice'
          }
          units={units}
          value={{
            nonclinicalScope: membership.nonclinicalScope,
            operatingUnitSlugs: membership.operatingUnitSlugs,
          }}
          onChange={(next) => void saveGrant(next)}
        />
      ) : null}
      {membership.orgType === NETWORK_ORG_TYPE_CODE && !membership.isPracticeGroup && !inactive ? (
        <NetworkFeatureAssignmentsSection
          userSlug={userSlug}
          orgSlug={membership.orgSlug}
          orgName={membership.orgName}
        />
      ) : null}
    </div>
  )
}

/**
 * A disabled button swallows pointer events, so the reason has to live on a wrapper the
 * tooltip can still hear. Without it the operator sees a dead Remove and no explanation.
 */
function RemoveMembershipButton({
  isHomeOrg,
  isOnlyMembership,
  onClick,
}: {
  isHomeOrg: boolean
  isOnlyMembership: boolean
  onClick: () => void
}) {
  const reason = isHomeOrg
    ? 'Change the user’s home organization before removing this membership.'
    : isOnlyMembership
      ? 'A user needs at least one organization membership.'
      : null
  const button = (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="text-destructive"
      disabled={reason != null}
      onClick={onClick}
    >
      Remove
    </Button>
  )
  if (reason == null) {
    return button
  }
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <span tabIndex={0}>{button}</span>
        </TooltipTrigger>
        <TooltipContent>{reason}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

type UserMembershipsPanelProps = {
  userSlug: string
  userEmail: string | null
  /** User default org (`user.org_id`). Used to badge and protect the home membership. */
  homeOrgId?: number
  /** Operator-only actions (change home org). Defaults off — customer user detail never opts in. */
  showOperatorActions?: boolean
  /**
   * Called with the new home org slug after a move completes. The operator route reads the user
   * through the old org's `X-Org-Context`, so it has to follow the user to the new org.
   */
  onHomeOrgChanged?: (toOrgSlug: string) => void
}

export function UserMembershipsPanel({
  userSlug,
  userEmail,
  homeOrgId,
  showOperatorActions = false,
  onHomeOrgChanged,
}: UserMembershipsPanelProps) {
  const client = useApiClient()
  const query = useUserMemberships(userSlug)
  const deleteMut = useDeleteUserMembershipMutation(userSlug)
  const [addOpen, setAddOpen] = useState(false)
  const [changeHomeOpen, setChangeHomeOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<UserOrgMembershipResponse | null>(null)

  const orgDirectoryQuery = useQuery({
    queryKey: ['orgs', { includeDeactivated: false }],
    queryFn: () => client.orgs.list(),
  })

  const memberships = query.data?.memberships ?? []
  const activeMemberships = memberships.filter((m) => m.deactivatedAt == null)
  const existingOrgIds = activeMemberships.map((m) => m.orgId)
  const orgDirectory: OrgResponse[] = orgDirectoryQuery.data ?? []
  const { canAdd, isLoading: eligibleLoading } = useCanAddUserMembership(
    userEmail ?? undefined,
    existingOrgIds,
  )

  const showAddMembership = query.isSuccess && !eligibleLoading && canAdd
  const homeMembership = activeMemberships.find((m) => m.orgId === homeOrgId)

  async function confirmRemove() {
    if (removeTarget == null) {
      return
    }
    try {
      await deleteMut.mutateAsync(removeTarget.orgSlug)
      toast.success('Membership removed.')
      setRemoveTarget(null)
    } catch (err) {
      toast.error(removeErrorMessage(err))
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle>Memberships (hats)</CardTitle>
          <p className="text-muted-foreground text-sm">
            Each row is a capacity in a different organization. Multi-hat users switch via{' '}
            <span className="text-foreground font-medium">Working as</span> in the account menu.
            Platform operators reach other orgs by impersonating a user (or opening an org under
            Admin → Organizations).
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {showOperatorActions ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setChangeHomeOpen(true)}
            >
              Change home organization
            </Button>
          ) : null}
          {showAddMembership ? (
            <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(true)}>
              Add membership
            </Button>
          ) : null}
        </div>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading memberships…</p>
        ) : memberships.length === 0 ? (
          <p className="text-muted-foreground text-sm">No memberships found.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Roles</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="w-[100px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {memberships.map((m) => (
                <TableRow key={`${m.orgId}-${m.deactivatedAt ?? 'active'}`}>
                  <TableCell>
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        to={`/admin/orgs/${encodeURIComponent(m.orgSlug)}`}
                        className="text-primary font-medium underline-offset-4 hover:underline"
                      >
                        {m.orgName}
                      </Link>
                      {homeOrgId != null && m.orgId === homeOrgId && m.deactivatedAt == null ? (
                        <Badge variant="secondary">Home</Badge>
                      ) : null}
                    </div>
                  </TableCell>
                  <TableCell className="text-muted-foreground text-sm">
                    {ORG_TYPE_BY_CODE.get(m.orgType)?.name ?? `Type ${m.orgType}`}
                  </TableCell>
                  <TableCell>
                    <MembershipRoleFlags userSlug={userSlug} membership={m} />
                  </TableCell>
                  <TableCell>
                    {m.deactivatedAt != null ? (
                      <Badge variant="outline">Inactive</Badge>
                    ) : (
                      <Badge variant="default">Active</Badge>
                    )}
                  </TableCell>
                  <TableCell className="text-right">
                    {m.deactivatedAt == null ? (
                      <RemoveMembershipButton
                        isHomeOrg={homeOrgId != null && m.orgId === homeOrgId}
                        isOnlyMembership={activeMemberships.length <= 1}
                        onClick={() => setRemoveTarget(m)}
                      />
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      {showOperatorActions ? (
        <ChangeHomeOrgDialog
          userSlug={userSlug}
          userEmail={userEmail}
          currentHomeOrgSlug={homeMembership?.orgSlug}
          open={changeHomeOpen}
          onOpenChange={setChangeHomeOpen}
          onMoved={async ({ fromOrgSlug, toOrgSlug, removePrevious }) => {
            if (removePrevious && fromOrgSlug != null) {
              try {
                await deleteMut.mutateAsync(fromOrgSlug)
              } catch (err) {
                toast.error(removeErrorMessage(err))
              }
            }
            onHomeOrgChanged?.(toOrgSlug)
          }}
        />
      ) : null}

      {showAddMembership ? (
        <AddUserMembershipDialog
          userSlug={userSlug}
          userEmail={userEmail}
          open={addOpen}
          onOpenChange={setAddOpen}
          orgDirectory={orgDirectory}
          existingOrgIds={existingOrgIds}
        />
      ) : null}

      <AlertDialog
        open={removeTarget != null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoveTarget(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove membership?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget != null
                ? `${removeTarget.orgName} will no longer be a capacity for this user. They must keep at least one active membership.`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() => void confirmRemove()}
            >
              Remove
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
