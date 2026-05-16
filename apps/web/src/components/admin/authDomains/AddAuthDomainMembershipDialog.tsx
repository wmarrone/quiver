import { useCreateAuthDomainMembershipMutation } from '@/hooks/useAuthDomainMemberships'
import type { OrgResponse } from '@quiver/types'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

type AddAuthDomainMembershipDialogProps = {
  authDomainSlug: string
  ownerOrgId: number
  open: boolean
  onOpenChange: (open: boolean) => void
  orgDirectory: OrgResponse[]
  existingOrgIds: number[]
}

export function AddAuthDomainMembershipDialog({
  authDomainSlug,
  ownerOrgId,
  open,
  onOpenChange,
  orgDirectory,
  existingOrgIds,
}: AddAuthDomainMembershipDialogProps) {
  const createMut = useCreateAuthDomainMembershipMutation(authDomainSlug)
  const [orgSlug, setOrgSlug] = useState('')
  const [jitEnabled, setJitEnabled] = useState(false)
  const [isPrimaryForJit, setIsPrimaryForJit] = useState(false)

  const candidates = useMemo(
    () =>
      orgDirectory.filter(
        (o) => o.deactivatedAt == null && o.id !== ownerOrgId && !existingOrgIds.includes(o.id),
      ),
    [orgDirectory, ownerOrgId, existingOrgIds],
  )

  useEffect(() => {
    if (open) {
      setOrgSlug('')
      setJitEnabled(false)
      setIsPrimaryForJit(false)
    }
  }, [open])

  async function onSubmit() {
    if (orgSlug.length === 0) {
      toast.error('Select an organization.')
      return
    }
    try {
      await createMut.mutateAsync({
        orgSlug,
        jitEnabled,
        isPrimaryForJit: jitEnabled && isPrimaryForJit,
      })
      toast.success('Organization added to auth domain.')
      onOpenChange(false)
    } catch {
      toast.error('Could not add organization.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add eligible organization</DialogTitle>
          <DialogDescription>
            Co-tenant organizations can receive users invited under this email domain and, when JIT
            is enabled, first-time SSO sign-ins.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="gap-4 py-2">
          <Field>
            <FieldLabel>Organization</FieldLabel>
            <Select value={orgSlug} onValueChange={setOrgSlug}>
              <SelectTrigger>
                <SelectValue placeholder="Select organization" />
              </SelectTrigger>
              <SelectContent>
                {candidates.map((o) => (
                  <SelectItem key={o.slug} value={o.slug}>
                    {o.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {candidates.length === 0 ? (
              <FieldDescription>No additional organizations available.</FieldDescription>
            ) : null}
          </Field>
          <Field orientation="horizontal" className="items-center gap-2">
            <Checkbox
              id="membership-jit"
              checked={jitEnabled}
              onCheckedChange={(v) => {
                const on = v === true
                setJitEnabled(on)
                if (!on) {
                  setIsPrimaryForJit(false)
                }
              }}
            />
            <div className="flex flex-col gap-1">
              <FieldLabel htmlFor="membership-jit" className="font-normal">
                JIT provisioning enabled
              </FieldLabel>
              <FieldDescription>
                Allow first-time SSO users to land in this organization for this domain.
              </FieldDescription>
            </div>
          </Field>
          {jitEnabled ? (
            <Field orientation="horizontal" className="items-center gap-2">
              <Checkbox
                id="membership-primary-jit"
                checked={isPrimaryForJit}
                onCheckedChange={(v) => setIsPrimaryForJit(v === true)}
              />
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="membership-primary-jit" className="font-normal">
                  Primary JIT target
                </FieldLabel>
                <FieldDescription>
                  Exactly one organization per auth domain should be primary. New SSO users are
                  created here when JIT runs.
                </FieldDescription>
              </div>
            </Field>
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={createMut.isPending} onClick={() => void onSubmit()}>
            {createMut.isPending ? 'Adding…' : 'Add organization'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
