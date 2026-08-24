import {
  OwnerPracticePicker,
  usePracticeOwnerAvailability,
} from '@/components/operational/OwnerPracticePicker'
import {
  useCreateLocationTagMutation,
  useUpdateLocationTagMutation,
} from '@/hooks/useLocationTags'
import { PENDING_ACTION } from '@/lib/actionVerbs'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  LocationTagResponse,
  PatchLocationTagRequest,
} from '@quiver/types'
import { locationTagFormSchema } from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { FieldInput } from '@/components/forms/fieldControls'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'

type FormInput = z.input<typeof locationTagFormSchema>
type FormOutput = z.output<typeof locationTagFormSchema>

type LocationTagFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  tag: LocationTagResponse | null
  initialOwnerPracticeSlug?: string
  onCreated?: (tag: LocationTagResponse) => void
}

function emptyDefaults(initialOwnerPracticeSlug?: string): FormInput {
  return {
    name: '',
    ownerPracticeSlug: initialOwnerPracticeSlug?.trim() ?? '',
  }
}

function fromTag(tag: LocationTagResponse): FormInput {
  return {
    name: tag.name,
    ownerPracticeSlug: tag.ownerOrgSlug,
  }
}

function toPatchBody(values: FormOutput): PatchLocationTagRequest {
  return { name: values.name }
}

export function LocationTagForm({
  open,
  onOpenChange,
  tag,
  initialOwnerPracticeSlug,
  onCreated,
}: LocationTagFormProps) {
  const createMut = useCreateLocationTagMutation()
  const updateMut = useUpdateLocationTagMutation()
  const isEdit = tag != null
  const ownerAvail = usePracticeOwnerAvailability(false)
  const blockCreate = !isEdit && ownerAvail.noAttachableOwner

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(locationTagFormSchema) as Resolver<FormInput, unknown, FormOutput>,
    defaultValues: emptyDefaults(initialOwnerPracticeSlug),
  })

  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' })

  useEffect(() => {
    if (!open) return
    form.reset(tag != null ? fromTag(tag) : emptyDefaults(initialOwnerPracticeSlug))
  }, [open, tag, initialOwnerPracticeSlug, form])

  async function onSubmit(values: FormOutput) {
    try {
      if (tag == null) {
        const owner = values.ownerPracticeSlug?.trim() ?? ''
        if (owner.length === 0) {
          form.setError('ownerPracticeSlug', {
            type: 'manual',
            message: 'Select the practice that owns this tag.',
          })
          toast.error('Select the practice that owns this tag.')
          return
        }
        const created = await createMut.mutateAsync({
          name: values.name,
          ownerPracticeSlug: owner,
        })
        toast.success('Location tag created.')
        onCreated?.(created)
      } else {
        await updateMut.mutateAsync({ slug: tag.slug, body: toPatchBody(values) })
        toast.success('Location tag updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(tag == null ? 'Could not create location tag.' : 'Could not update location tag.')
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit location tag' : 'Add location tag'}</DialogTitle>
          <DialogDescription>
            Overlapping labels for IWMS filters and VCP Planner actuals. Tags are not reconciling
            rollups and cannot bind plan units.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            {!isEdit ? (
              <OwnerPracticePicker
                value={ownerPracticeSlug || undefined}
                allowNetworkWide={false}
                label="Practice"
                disabled={pending}
                onChange={({ practiceSlug }) => {
                  form.setValue(
                    'ownerPracticeSlug',
                    practiceSlug != null && practiceSlug.length > 0 ? practiceSlug : '',
                  )
                }}
              />
            ) : null}

            {blockCreate ? null : (
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Name</FieldLabel>
                  <FieldInput
                    {...field}
                    value={field.value ?? ''}
                    autoComplete="off"
                    placeholder="e.g. Ohio market"
                  />
                  <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                </Field>
              )}
            />
            )}
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              disabled={pending}
            >
              Cancel
            </Button>
            {blockCreate ? null : (
            <Button type="submit" disabled={pending}>
              {pending
                ? isEdit
                  ? PENDING_ACTION.save
                  : PENDING_ACTION.create
                : isEdit
                  ? 'Save changes'
                  : 'Create location tag'}
            </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
