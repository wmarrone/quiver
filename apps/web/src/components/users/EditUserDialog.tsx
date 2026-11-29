import { usePatchCdrEhrUserMutation } from '@/hooks/useCdrEhrUsers'
import { useSessionQuery } from '@/hooks/useSession'
import { useUpdateUserMutation } from '@/hooks/useUsers'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import { NonclinicalAccessFields } from '@/components/users/NonclinicalAccessFields'
import { UserWorkLocationsField } from '@/components/users/UserWorkLocationsField'
import type { CdrEhrUserResponse, UserResponse, UserWorkLocationOption } from '@quiver/types'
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
  FieldLegend,
  FieldSet,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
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
  locationOptions: UserWorkLocationOption[]
  showPracticeRoles: boolean
  isPracticeGroup?: boolean
  showNonclinicalGrants?: boolean
}

export function EditUserDialog({
  user,
  ehrUser = null,
  open,
  onOpenChange,
  locationOptions,
  showPracticeRoles,
  isPracticeGroup = false,
  showNonclinicalGrants = showPracticeRoles,
}: EditUserDialogProps) {
  const updateMut = useUpdateUserMutation()
  const patchEhrMut = usePatchCdrEhrUserMutation()
  const { data: session } = useSessionQuery()
  const linked = ehrUser != null
  const callerKind = session?.principal.nonclinicalScopeKind ?? 'unrestricted'
  const grantsReadOnly = callerKind === 'units' && user.nonclinicalScope === 'practice'

  const form = useForm<EditLinkedUserFormValues>({
    resolver: zodResolver(editLinkedUserFormSchema),
    defaultValues: {
      isAdmin: user.isAdmin,
      isProvider: user.isProvider,
      locationIds: user.locationIds,
      nonclinicalScope: user.nonclinicalScope,
      operatingUnitSlugs: user.operatingUnitSlugs,
      ehrIsProvider: ehrUser?.isProvider ?? false,
    },
  })

  useEffect(() => {
    if (open) {
      form.reset({
        isAdmin: user.isAdmin,
        isProvider: user.isProvider,
        locationIds: user.locationIds,
        nonclinicalScope: user.nonclinicalScope,
        operatingUnitSlugs: user.operatingUnitSlugs,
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
          isProvider: showPracticeRoles ? values.isProvider : user.isProvider,
          locationIds: values.locationIds,
          nonclinicalScope: values.nonclinicalScope,
          operatingUnitSlugs: values.operatingUnitSlugs,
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
      <DialogContent className="max-h-[min(90vh,800px)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Edit user</DialogTitle>
          <DialogDescription>
            {linked
              ? 'Update role, access, and EHR roster flags. Email cannot be changed here.'
              : 'Update role, access, and work locations. Email cannot be changed here.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="px-2 py-3">
            <FieldSet>
              <FieldLegend>Identity</FieldLegend>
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
            </FieldSet>
            <FieldSet>
              <FieldLegend>Role</FieldLegend>
              <Controller
                name="isAdmin"
                control={form.control}
                render={({ field }) => (
                  <Field orientation="horizontal" className="items-center gap-2">
                    <Checkbox
                      id="edit-user-admin"
                      checked={field.value}
                      disabled={grantsReadOnly}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                    <FieldLabel htmlFor="edit-user-admin" className="font-normal">
                      {showPracticeRoles ? 'Manager' : 'Organization admin'}
                    </FieldLabel>
                  </Field>
                )}
              />
              {showPracticeRoles ? (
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
                  <MappingImpactPanel kind="ehr_staff_provider" compact />
                </>
              ) : null}
            </FieldSet>
            <div
              className={
                showPracticeRoles || showNonclinicalGrants
                  ? 'grid items-start gap-6 sm:grid-cols-2'
                  : undefined
              }
            >
              {showNonclinicalGrants ? (
                <Controller
                  name="nonclinicalScope"
                  control={form.control}
                  render={({ field }) => (
                    <NonclinicalAccessFields
                      idPrefix="edit-user-nonclinical"
                      disabled={grantsReadOnly}
                      entirePracticeLabel={
                        isPracticeGroup ? 'Entire practice group' : 'Entire practice'
                      }
                      onlyKind={isPracticeGroup ? 'group' : undefined}
                      value={{
                        nonclinicalScope: field.value,
                        operatingUnitSlugs: form.watch('operatingUnitSlugs'),
                      }}
                      onChange={(next) => {
                        field.onChange(next.nonclinicalScope)
                        form.setValue('operatingUnitSlugs', next.operatingUnitSlugs)
                      }}
                    />
                  )}
                />
              ) : null}
              <Controller
                name="locationIds"
                control={form.control}
                render={({ field }) => (
                  <UserWorkLocationsField
                    locationOptions={locationOptions}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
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
