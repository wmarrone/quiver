import { useUpdateUserMutation } from '@/hooks/useUsers'
import type { LocationResponse, UserResponse } from '@quiver/types'
import { editUserFormSchema } from '@quiver/types'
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
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect, useMemo } from 'react'
import type { z } from 'zod'

type EditUserFormValues = z.infer<typeof editUserFormSchema>

type EditUserDialogProps = {
  user: UserResponse
  open: boolean
  onOpenChange: (open: boolean) => void
  locationOptions: LocationResponse[]
  showPracticeProvider: boolean
}

export function EditUserDialog({
  user,
  open,
  onOpenChange,
  locationOptions,
  showPracticeProvider,
}: EditUserDialogProps) {
  const updateMut = useUpdateUserMutation()
  const assignableLocations = useMemo(
    () => locationOptions.filter((l) => l.deactivatedAt == null),
    [locationOptions],
  )

  const form = useForm<EditUserFormValues>({
    resolver: zodResolver(editUserFormSchema),
    defaultValues: {
      isAdmin: user.isAdmin,
      isProvider: user.isProvider,
      locationIds: user.locationIds,
    },
  })

  useEffect(() => {
    if (open) {
      form.reset({
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
        locationIds: user.locationIds,
      })
    }
  }, [open, user, form])

  async function onSubmit(values: EditUserFormValues) {
    try {
      await updateMut.mutateAsync({
        slug: user.slug,
        body: {
          isAdmin: values.isAdmin,
          isProvider: showPracticeProvider ? values.isProvider : user.isProvider,
          locationIds: values.locationIds,
        },
      })
      toast.success('User updated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not update user.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>
            Update role and locations. Email cannot be changed here.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit)(e)
          }}
        >
          <FieldGroup className="gap-4 py-2">
            <Field>
              <FieldLabel htmlFor="edit-user-email">Email</FieldLabel>
              <Input
                id="edit-user-email"
                value={user.email}
                readOnly
                disabled
                className="font-mono"
              />
              <FieldDescription>
                Email is tied to sign-in identity for this release.
              </FieldDescription>
            </Field>
            <Controller
              name="isAdmin"
              control={form.control}
              render={({ field }) => (
                <Field orientation="horizontal" className="items-center gap-2">
                  <Checkbox
                    id="edit-user-admin"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(v === true)}
                  />
                  <FieldLabel htmlFor="edit-user-admin" className="font-normal">
                    {showPracticeProvider ? 'Practice manager' : 'Organization admin'}
                  </FieldLabel>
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
                      id="edit-user-provider"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                    <FieldLabel htmlFor="edit-user-provider" className="font-normal">
                      Clinical provider
                    </FieldLabel>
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
            <Button type="submit" disabled={updateMut.isPending}>
              {updateMut.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
