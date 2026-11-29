import { usePatchCdrEhrUserMutation } from '@/hooks/useCdrEhrUsers'
import { MappingImpactPanel } from '@/components/cdr/MappingImpactPanel'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { formatDateTime } from '@/lib/format'
import type { CdrEhrUserResponse } from '@quiver/types'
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
import { useEffect } from 'react'
import { z } from 'zod'

const editEhrUserFormSchema = z.object({
  isProvider: z.boolean(),
})

type EditEhrUserFormValues = z.infer<typeof editEhrUserFormSchema>

type EditEhrUserDialogProps = {
  ehrUser: CdrEhrUserResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function formatOptionalDate(iso: string | null): string {
  if (iso == null) {
    return '—'
  }
  return formatDateTime(iso)
}

export function EditEhrUserDialog({ ehrUser, open, onOpenChange }: EditEhrUserDialogProps) {
  const patchMut = usePatchCdrEhrUserMutation()

  const form = useForm<EditEhrUserFormValues>({
    resolver: zodResolver(editEhrUserFormSchema),
    defaultValues: { isProvider: ehrUser.isProvider },
  })

  useEffect(() => {
    if (open) {
      form.reset({ isProvider: ehrUser.isProvider })
    }
  }, [open, ehrUser, form])

  async function onSubmit(values: EditEhrUserFormValues) {
    try {
      await patchMut.mutateAsync({
        slug: ehrUser.slug,
        body: { isProvider: values.isProvider },
      })
      toast.success('EHR staff updated.')
      onOpenChange(false)
    } catch {
      toast.error('Could not update EHR staff.')
    }
  }

  const displayName =
    ehrUser.fullName ??
    ([ehrUser.givenName, ehrUser.familyName].filter(Boolean).join(' ') || 'EHR staff')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit EHR staff</DialogTitle>
          <DialogDescription>
            Update the EHR roster provider flag. Other fields come from the EHR sync.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="px-2 py-3">
            <Field>
              <FieldLabel htmlFor="edit-ehr-name">Name</FieldLabel>
              <Input id="edit-ehr-name" value={displayName} readOnly disabled />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-ehr-email">Email</FieldLabel>
              <Input
                id="edit-ehr-email"
                value={ehrUser.email ?? '—'}
                readOnly
                disabled
                className="font-mono"
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-ehr-title">Title</FieldLabel>
              <Input id="edit-ehr-title" value={ehrUser.title ?? '—'} readOnly disabled />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-ehr-role">EHR role</FieldLabel>
              <Input id="edit-ehr-role" value={ehrUser.roleCode ?? '—'} readOnly disabled />
            </Field>
            <Field>
              <FieldLabel htmlFor="edit-ehr-updated">Last EHR update</FieldLabel>
              <Input
                id="edit-ehr-updated"
                value={formatOptionalDate(ehrUser.ehrUpdatedAt)}
                readOnly
                disabled
              />
            </Field>
            <Controller
              name="isProvider"
              control={form.control}
              render={({ field }) => (
                <Field orientation="horizontal" className="items-center gap-2">
                  <Checkbox
                    id="edit-ehr-provider"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(v === true)}
                  />
                  <FieldLabel htmlFor="edit-ehr-provider" className="font-normal">
                    EHR roster: Provider
                  </FieldLabel>
                </Field>
              )}
            />
            <MappingImpactPanel kind="ehr_staff_provider" compact />
            {ehrUser.isProviderOverridden ? (
              <FieldDescription>Manually set — won&apos;t change on EHR sync.</FieldDescription>
            ) : null}
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={patchMut.isPending}>
              {patchMut.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
