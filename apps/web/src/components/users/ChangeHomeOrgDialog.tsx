import { useInviteEligibleOrgs, useSetUserHomeOrgMutation } from '@/hooks/useUserMemberships'
import { ApiError } from '@quiver/api-client'
import { QueryError } from '@/components/common/QueryError'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

type ChangeHomeOrgDialogProps = {
  userSlug: string
  userEmail: string | null
  currentHomeOrgSlug: string | undefined
  open: boolean
  onOpenChange: (open: boolean) => void
  onMoved: (args: {
    fromOrgSlug: string | undefined
    toOrgSlug: string
    removePrevious: boolean
  }) => void | Promise<void>
}

export function ChangeHomeOrgDialog({
  userSlug,
  userEmail,
  currentHomeOrgSlug,
  open,
  onOpenChange,
  onMoved,
}: ChangeHomeOrgDialogProps) {
  const setHomeMut = useSetUserHomeOrgMutation(userSlug)
  const email = (userEmail ?? '').trim().toLowerCase()
  const eligibleQuery = useInviteEligibleOrgs(open ? email : undefined)
  const [orgSlug, setOrgSlug] = useState('')
  const [removePrevious, setRemovePrevious] = useState(true)

  const candidates = useMemo(() => {
    return (eligibleQuery.data?.orgs ?? []).filter((o) => o.orgSlug !== currentHomeOrgSlug)
  }, [eligibleQuery.data?.orgs, currentHomeOrgSlug])

  useEffect(() => {
    if (!open) {
      return
    }
    setRemovePrevious(true)
    const primary = candidates.find((o) => o.isPrimaryForJit)
    setOrgSlug(primary?.orgSlug ?? candidates[0]?.orgSlug ?? '')
  }, [open, candidates])

  async function onSubmit() {
    if (orgSlug.length === 0) {
      toast.error('Select a home organization.')
      return
    }
    try {
      await setHomeMut.mutateAsync({ orgSlug })
      toast.success('Home organization updated.')
      onOpenChange(false)
      await onMoved({
        fromOrgSlug: currentHomeOrgSlug,
        toOrgSlug: orgSlug,
        removePrevious,
      })
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status === 422 &&
        err.type.includes('domain-not-allowed')
      ) {
        toast.error('That organization is not affiliated with this user’s email domain.')
        return
      }
      toast.error(
        err instanceof ApiError
          ? (err.detail ?? 'Could not change home organization.')
          : 'Could not change home organization.',
      )
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Change home organization</DialogTitle>
          <DialogDescription>
            Moves this user’s default organization. Only auth-domain co-tenants for{' '}
            <span className="font-mono text-xs">{email || 'this user'}</span> are listed.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="px-2 py-3">
          {eligibleQuery.isError ? (
            <QueryError
              message="Could not load eligible organizations."
              onRetry={() => void eligibleQuery.refetch()}
            />
          ) : eligibleQuery.isLoading ? (
            <p className="text-muted-foreground text-sm">Loading eligible organizations…</p>
          ) : candidates.length === 0 ? (
            <p className="text-muted-foreground text-sm">
              No other organizations share this user’s auth domain. Add co-tenants under Auth
              domains first.
            </p>
          ) : (
            <Field>
              <FieldLabel>Home organization</FieldLabel>
              <Select value={orgSlug} onValueChange={setOrgSlug}>
                <FieldSelectTrigger>
                  <SelectValue placeholder="Select organization" />
                </FieldSelectTrigger>
                <SelectContent>
                  {candidates.map((o) => (
                    <SelectItem key={o.orgSlug} value={o.orgSlug}>
                      {o.orgName}
                      {o.isPrimaryForJit ? ' (Primary JIT)' : ''}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          )}
          {currentHomeOrgSlug != null && candidates.length > 0 ? (
            <Field orientation="horizontal" className="items-center gap-2">
              <Checkbox
                id="remove-previous-home"
                checked={removePrevious}
                onCheckedChange={(v) => setRemovePrevious(v === true)}
              />
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="remove-previous-home" className="font-normal">
                  Remove previous membership
                </FieldLabel>
                <FieldDescription>
                  Uncheck to keep a hat in the old home organization.
                </FieldDescription>
              </div>
            </Field>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={setHomeMut.isPending || orgSlug.length === 0 || eligibleQuery.isLoading}
            onClick={() => void onSubmit()}
          >
            {setHomeMut.isPending ? 'Saving…' : 'Change home organization'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
