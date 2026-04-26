import { useCreateUserMutation } from '@/hooks/useUsers'
import type { LocationResponse } from '@quiver/types'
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
import { Input } from '@quiver/core-ui/components/ui/input'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { z } from 'zod'
import { useEffect, useMemo } from 'react'

const addUserSchema = z.object({
  email: z.string().min(1, 'Email is required').email('Enter a valid email'),
  isAdmin: z.boolean(),
  locationIds: z.array(z.number()),
})

type AddUserFormValues = z.infer<typeof addUserSchema>

type AddUserFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  locationOptions: LocationResponse[]
}

function isDomainNotAllowed(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 422 &&
    (err.type === '/problems/domain-not-allowed' || err.type.includes('domain-not-allowed'))
  )
}

export function AddUserForm({ open, onOpenChange, locationOptions }: AddUserFormProps) {
  const createMut = useCreateUserMutation()
  const assignableLocations = useMemo(
    () => locationOptions.filter((l) => l.deactivatedAt == null),
    [locationOptions],
  )

  const form = useForm<AddUserFormValues>({
    resolver: zodResolver(addUserSchema),
    defaultValues: { email: '', isAdmin: false, locationIds: [] },
  })

  useEffect(() => {
    if (open) {
      form.reset({ email: '', isAdmin: false, locationIds: [] })
    }
  }, [open, form])

  async function onSubmit(values: AddUserFormValues) {
    try {
      await createMut.mutateAsync({
        email: values.email.trim().toLowerCase(),
        isAdmin: values.isAdmin,
        locationIds: values.locationIds,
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
            void form.handleSubmit(onSubmit)(e)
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
                      Organization admin
                    </FieldLabel>
                    <FieldDescription>
                      Admins can manage users and locations for this organization.
                    </FieldDescription>
                  </div>
                </Field>
              )}
            />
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
              {createMut.isPending ? 'Saving…' : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
