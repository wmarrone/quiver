import { usePatchCdrEhrUserMutation } from '@/hooks/useCdrEhrUsers'
import { useUpdateUserMutation } from '@/hooks/useUsers'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type { CdrEhrUserResponse, LocationResponse, UserResponse } from '@quiver/types'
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
import { z } from 'zod'

const editLinkedUserFormSchema = editUserFormSchema.extend({
  ehrIsProvider: z.boolean(),
})

type EditLinkedUserFormValues = z.infer<typeof editLinkedUserFormSchema>

type EditUserDialogProps = {
  user: UserResponse
  ehrUser?: CdrEhrUserResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
  locationOptions: LocationResponse[]
  showPracticeProvider: boolean
}

export function EditUserDialog({
  user,
  ehrUser = null,
  open,
  onOpenChange,
  locationOptions,
  showPracticeProvider,
}: EditUserDialogProps) {
  const updateMut = useUpdateUserMutation()
  const patchEhrMut = usePatchCdrEhrUserMutation()
  const assignableLocations = useMemo(
    () => locationOptions.filter((l) => l.deactivatedAt == null),
    [locationOptions],
  )
  const linked = ehrUser != null

  const form = useForm<EditLinkedUserFormValues>({
    resolver: zodResolver(editLinkedUserFormSchema),
    defaultValues: {
      isAdmin: user.isAdmin,
      isProvider: user.isProvider,
      locationIds: user.locationIds,
      ehrIsProvider: ehrUser?.isProvider ?? false,
    },
  })

  useEffect(() => {
    if (open) {
      form.reset({
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
        locationIds: user.locationIds,
        ehrIsProvider: ehrUser?.isProvider ?? false,
      })
    }
  }, [open, user, ehrUser, form])

  async function onSubmit(values: EditLinkedUserFormValues) {
    try {
      await updateMut.mutateAsync({
        slug: user.slug,
        body: {
          isAdmin: values.isAdmin,
          isProvider: showPracticeProvider ? values.isProvider : user.isProvider,
          locationIds: values.locationIds,
        },
      })

      if (linked && ehrUser != null) {
        if (values.ehrIsProvider !== ehrUser.isProvider) {
          await patchEhrMut.mutateAsync({
            slug: ehrUser.slug,
            body: { isProvider: values.ehrIsProvider },
          })
        }
      }

      toast.success('User updated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not update user.')
    }
  }

  const saving = updateMut.isPending || patchEhrMut.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>
            {linked
              ? 'Update Quiver access and EHR roster flags. Email cannot be changed here.'
              : 'Update role and locations. Email cannot be changed here.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="gap-4 py-2">
            <Field>
              <FieldLabel htmlFor="edit-user-email">Email</FieldLabel>
              <Input
                id="edit-user-email"
                value={user.email ?? ''}
                readOnly
                disabled
                className="font-mono"
              />
              <FieldDescription>
                {user.email == null
                  ? 'No email yet (EHR-imported; invite by adding an email).'
                  : 'Email is tied to sign-in identity for this release.'}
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
                      Quiver access: Provider
                    </FieldLabel>
                  </Field>
                )}
              />
            ) : null}
            {linked ? (
              <>
                <Controller
                  name="ehrIsProvider"
                  control={form.control}
                  render={({ field }) => (
                    <Field orientation="horizontal" className="items-center gap-2">
                      <Checkbox
                        id="edit-user-ehr-provider"
                        checked={field.value}
                        onCheckedChange={(v) => field.onChange(v === true)}
                      />
                      <FieldLabel htmlFor="edit-user-ehr-provider" className="font-normal">
                        EHR roster: Provider
                      </FieldLabel>
                    </Field>
                  )}
                />
                {ehrUser?.isProviderOverridden ? (
                  <FieldDescription>
                    EHR provider flag manually set — won&apos;t change on EHR sync.
                  </FieldDescription>
                ) : null}
              </>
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
            <Button type="submit" disabled={saving}>
              {saving ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
