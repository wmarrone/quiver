import { useOrgContext } from '@/hooks/useOrgContext'
import { useCreateUserMutation } from '@/hooks/useUsers'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainEligibleOrgResponse, LocationResponse } from '@quiver/types'
import { addUserFormSchema } from '@quiver/types'
import { ApiError } from '@quiver/api-client'
import { zodResolver } from '@hookform/resolvers/zod'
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
  FieldError,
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
import { Input } from '@quiver/core-ui/components/ui/input'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type AddUserFormValues = z.infer<typeof addUserFormSchema>

type AddUserFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  locationOptions: LocationResponse[]
  /** When true, show clinical provider checkbox (Audiology / ENT practice orgs). */
  showPracticeProvider: boolean
}

function isDomainNotAllowed(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 422 &&
    (err.type === '/problems/domain-not-allowed' || err.type.includes('domain-not-allowed'))
  )
}

export function AddUserForm({
  open,
  onOpenChange,
  locationOptions,
  showPracticeProvider,
}: AddUserFormProps) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const createMut = useCreateUserMutation()
  const [inviteOrgSlug, setInviteOrgSlug] = useState<string | undefined>(undefined)
  const assignableLocations = useMemo(
    () => locationOptions.filter((l) => l.deactivatedAt == null),
    [locationOptions],
  )

  const form = useForm<AddUserFormValues>({
    resolver: zodResolver(addUserFormSchema),
    defaultValues: { email: '', isAdmin: false, isProvider: false, locationIds: [] },
  })
  const emailValue = form.watch('email')

  const eligibleOrgsQuery = useQuery({
    queryKey: ['invite-eligible-orgs', emailValue.trim().toLowerCase(), xOrgContext ?? null],
    enabled: open && emailValue.includes('@') && emailValue.trim().length > 3,
    queryFn: () => client.users.inviteEligibleOrgs(emailValue.trim().toLowerCase(), xOrgContext),
  })
  const eligibleOrgs: AuthDomainEligibleOrgResponse[] = useMemo(
    () => eligibleOrgsQuery.data?.orgs ?? [],
    [eligibleOrgsQuery.data],
  )
  const showOrgPicker = eligibleOrgs.length > 1

  useEffect(() => {
    if (open) {
      form.reset({ email: '', isAdmin: false, isProvider: false, locationIds: [] })
      setInviteOrgSlug(undefined)
    }
  }, [open, form])

  useEffect(() => {
    if (eligibleOrgs.length === 1) {
      setInviteOrgSlug(eligibleOrgs[0]!.orgSlug)
    } else if (eligibleOrgs.length > 1 && inviteOrgSlug == null) {
      const preferred = eligibleOrgs.find((o) => o.orgSlug === xOrgContext)
      setInviteOrgSlug(preferred?.orgSlug ?? eligibleOrgs[0]!.orgSlug)
    }
  }, [eligibleOrgs, inviteOrgSlug, xOrgContext])

  async function onSubmit(values: AddUserFormValues) {
    const targetOrgSlug = showOrgPicker ? inviteOrgSlug : xOrgContext
    try {
      await createMut.mutateAsync({
        body: {
          email: values.email.trim().toLowerCase(),
          isAdmin: values.isAdmin,
          isProvider: showPracticeProvider ? values.isProvider : false,
          locationIds: values.locationIds,
        },
        orgSlug: targetOrgSlug,
      })
      toast.success(
        'User pre-provisioned. They will complete sign-in via SSO when they first sign in.',
      )
      onOpenChange(false)
    } catch (e) {
      if (isDomainNotAllowed(e)) {
        form.setError('email', {
          message: "This email's domain is not configured for this organization.",
        })
        return
      }
      toast.error('Could not add user.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>
            Pre-provision a user by email. They will appear after their first SSO sign-in completes.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="gap-4 py-2">
            <Controller
              name="email"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="add-user-email">Email</FieldLabel>
                  <Input
                    {...field}
                    id="add-user-email"
                    type="email"
                    autoComplete="email"
                    onBlur={() => {
                      void field.onBlur()
                    }}
                  />
                  {fieldState.error ? <FieldError>{fieldState.error.message}</FieldError> : null}
                </Field>
              )}
            />
            {showOrgPicker ? (
              <Field>
                <FieldLabel>Organization</FieldLabel>
                <FieldDescription>
                  This email domain is shared across multiple organizations. Choose where to
                  pre-provision the user.
                </FieldDescription>
                <Select value={inviteOrgSlug ?? ''} onValueChange={setInviteOrgSlug}>
                  <FieldSelectTrigger className="mt-2">
                    <SelectValue placeholder="Select organization" />
                  </FieldSelectTrigger>
                  <SelectContent>
                    {eligibleOrgs.map((o) => (
                      <SelectItem key={o.orgSlug} value={o.orgSlug}>
                        {o.orgName}
                        {o.isOwner ? ' (domain owner)' : ''}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
            ) : null}
            <Controller
              name="isAdmin"
              control={form.control}
              render={({ field }) => (
                <Field orientation="horizontal" className="items-center gap-2">
                  <Checkbox
                    id="add-user-admin"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(v === true)}
                  />
                  <div className="flex flex-col gap-1">
                    <FieldLabel htmlFor="add-user-admin" className="font-normal">
                      {showPracticeProvider ? 'Practice manager' : 'Organization admin'}
                    </FieldLabel>
                    <FieldDescription>
                      {showPracticeProvider
                        ? 'Managers can invite users and manage locations for this practice.'
                        : 'Admins can manage users and locations for this organization.'}
                    </FieldDescription>
                  </div>
                </Field>
              )}
            />
            {showPracticeProvider ? (
              <Controller
                name="isProvider"
                control={form.control}
                render={({ field }) => (
                  <Field orientation="horizontal" className="items-center gap-2">
                    <Checkbox
                      id="add-user-provider"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                    <div className="flex flex-col gap-1">
                      <FieldLabel htmlFor="add-user-provider" className="font-normal">
                        Clinical provider
                      </FieldLabel>
                      <FieldDescription>
                        Licensed staff who perform clinical services. Can be combined with practice
                        manager.
                      </FieldDescription>
                    </div>
                  </Field>
                )}
              />
            ) : null}
            <Controller
              name="locationIds"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Locations</FieldLabel>
                  <FieldDescription>
                    Optional. Assign at least one location if your org uses them.
                  </FieldDescription>
                  <div className="mt-2 flex max-h-40 flex-col gap-2 overflow-y-auto rounded-md border p-3">
                    {assignableLocations.length === 0 ? (
                      <p className="text-muted-foreground text-sm">No active locations yet.</p>
                    ) : (
                      assignableLocations.map((loc) => {
                        const checked = field.value.includes(loc.id)
                        return (
                          <label
                            key={loc.id}
                            className="flex cursor-pointer items-center gap-2 text-sm"
                          >
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(v) => {
                                const on = v === true
                                if (on) {
                                  field.onChange([...field.value, loc.id])
                                } else {
                                  field.onChange(field.value.filter((id: number) => id !== loc.id))
                                }
                              }}
                            />
                            <span>{loc.name}</span>
                          </label>
                        )
                      })
                    )}
                  </div>
                </Field>
              )}
            />
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMut.isPending}>
              {createMut.isPending ? PENDING_ACTION.add : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
