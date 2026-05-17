import { AddAuthDomainMembershipDialog } from '@/components/admin/authDomains/AddAuthDomainMembershipDialog'
import {
  useAuthDomainMemberships,
  useDeleteAuthDomainMembershipMutation,
  usePatchAuthDomainMembershipMutation,
} from '@/hooks/useAuthDomainMemberships'
import type { AuthDomainMembershipResponse, AuthDomainResponse, OrgResponse } from '@quiver/types'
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
import { Link } from 'react-router-dom'
import { useState } from 'react'
import { toast } from 'sonner'

type AuthDomainMembershipsPanelProps = {
  authDomain: AuthDomainResponse
  orgDirectory: OrgResponse[]
}

function MembershipJitFlags({
  authDomainSlug,
  membership,
  disabled,
}: {
  authDomainSlug: string
  membership: AuthDomainMembershipResponse
  disabled: boolean
}) {
  const patchMut = usePatchAuthDomainMembershipMutation(authDomainSlug)

  async function toggle(field: 'jitEnabled' | 'isPrimaryForJit', next: boolean) {
    try {
      await patchMut.mutateAsync({
        orgSlug: membership.orgSlug,
        body: { [field]: next },
      })
    } catch {
      toast.error('Could not update membership.')
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-4">
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={membership.jitEnabled}
          disabled={disabled || patchMut.isPending || membership.isOwner}
          onCheckedChange={(v) => void toggle('jitEnabled', v === true)}
        />
        JIT
      </label>
      <label className="flex items-center gap-2 text-sm">
        <Checkbox
          checked={membership.isPrimaryForJit}
          disabled={disabled || patchMut.isPending || !membership.jitEnabled}
          onCheckedChange={(v) => void toggle('isPrimaryForJit', v === true)}
        />
        Primary JIT
      </label>
    </div>
  )
}

export function AuthDomainMembershipsPanel({
  authDomain,
  orgDirectory,
}: AuthDomainMembershipsPanelProps) {
  const query = useAuthDomainMemberships(authDomain.slug)
  const deleteMut = useDeleteAuthDomainMembershipMutation(authDomain.slug)
  const [addOpen, setAddOpen] = useState(false)
  const [removeTarget, setRemoveTarget] = useState<AuthDomainMembershipResponse | null>(null)

  const memberships = query.data?.memberships ?? []
  const existingOrgIds = memberships.map((m) => m.orgId)

  async function confirmRemove() {
    if (removeTarget == null) {
      return
    }
    try {
      await deleteMut.mutateAsync(removeTarget.orgSlug)
      toast.success('Organization removed from auth domain.')
      setRemoveTarget(null)
    } catch {
      toast.error('Could not remove organization.')
    }
  }

  return (
    <Card>
      <CardHeader className="flex flex-row items-start justify-between gap-4">
        <div className="space-y-1">
          <CardTitle>Eligible organizations</CardTitle>
          <p className="text-muted-foreground text-sm">
            Organizations whose users may sign in with{' '}
            <span className="font-mono">{authDomain.domain}</span>. The owning org manages Cognito
            and DNS; co-tenants share the domain for invites and JIT.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => setAddOpen(true)}>
          Add organization
        </Button>
      </CardHeader>
      <CardContent>
        {query.isLoading ? (
          <p className="text-muted-foreground text-sm">Loading memberships…</p>
        ) : memberships.length === 0 ? (
          <p className="text-muted-foreground text-sm">No organizations linked yet.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Organization</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>JIT</TableHead>
                <TableHead className="w-[100px]" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {memberships.map((m) => (
                <TableRow key={m.orgId}>
                  <TableCell>
                    <Link
                      to={`/admin/orgs/${encodeURIComponent(m.orgSlug)}`}
                      className="text-primary font-medium underline-offset-4 hover:underline"
                    >
                      {m.orgName}
                    </Link>
                  </TableCell>
                  <TableCell>
                    {m.isOwner ? (
                      <Badge variant="secondary">Owner</Badge>
                    ) : (
                      <Badge variant="outline">Co-tenant</Badge>
                    )}
                  </TableCell>
                  <TableCell>
                    <MembershipJitFlags
                      authDomainSlug={authDomain.slug}
                      membership={m}
                      disabled={authDomain.providerType === 'cognito_native'}
                    />
                  </TableCell>
                  <TableCell className="text-right">
                    {m.isOwner ? null : (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-destructive"
                        onClick={() => setRemoveTarget(m)}
                      >
                        Remove
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <AddAuthDomainMembershipDialog
        authDomainSlug={authDomain.slug}
        ownerOrgId={authDomain.orgId}
        open={addOpen}
        onOpenChange={setAddOpen}
        orgDirectory={orgDirectory}
        existingOrgIds={existingOrgIds}
      />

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
            <AlertDialogTitle>Remove co-tenant?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget != null
                ? `${removeTarget.orgName} will no longer be eligible for invites or JIT under this auth domain. Existing users in that org are unchanged.`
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
