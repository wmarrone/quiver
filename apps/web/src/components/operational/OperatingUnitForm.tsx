import {
  OwnerPracticePicker,
  usePracticeOwnerAvailability,
} from '@/components/operational/OwnerPracticePicker'
import {
  useCreateOperatingUnitMutation,
  useUpdateOperatingUnitMutation,
} from '@/hooks/useOperatingUnits'
import { useSessionQuery } from '@/hooks/useSession'
import { PENDING_ACTION } from '@/lib/actionVerbs'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  CreateOperatingUnitRequest,
  OperatingUnitResponse,
  PatchOperatingUnitRequest,
} from '@quiver/types'
import { operatingUnitFormSchema } from '@quiver/types'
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

type FormInput = z.input<typeof operatingUnitFormSchema>
type FormOutput = z.output<typeof operatingUnitFormSchema>

type OperatingUnitFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  unit: OperatingUnitResponse | null
  /** Prefill owner when creating from a practice-scoped surface. */
  initialOwnerPracticeSlug?: string
  /** Operator admin context for a practice-group Network (session home is not the group). */
  allowPracticeGroupOwner?: boolean
  onCreated?: (unit: OperatingUnitResponse) => void
}

function emptyToNull(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = s.trim()
  return t.length === 0 ? null : t
}

function emptyDefaults(initialOwnerPracticeSlug?: string): FormInput {
  return {
    name: '',
    code: null,
    ownerPracticeSlug: initialOwnerPracticeSlug?.trim() ?? '',
  }
}

function fromUnit(unit: OperatingUnitResponse): FormInput {
  return {
    name: unit.name,
    code: unit.code,
    ownerPracticeSlug: unit.ownerOrgSlug,
  }
}

function toCreateBody(values: FormOutput): CreateOperatingUnitRequest {
  const owner = values.ownerPracticeSlug?.trim()
  return {
    name: values.name,
    code: emptyToNull(values.code),
    ...(owner != null && owner.length > 0 ? { ownerPracticeSlug: owner } : {}),
  }
}

function toPatchBody(values: FormOutput): PatchOperatingUnitRequest {
  return {
    name: values.name,
    code: emptyToNull(values.code),
  }
}

export function OperatingUnitForm({
  open,
  onOpenChange,
  unit,
  initialOwnerPracticeSlug,
  allowPracticeGroupOwner = false,
  onCreated,
}: OperatingUnitFormProps) {
  const createMut = useCreateOperatingUnitMutation()
  const updateMut = useUpdateOperatingUnitMutation()
  const { data: session } = useSessionQuery()
  const isPracticeGroup = allowPracticeGroupOwner || session?.principal.isPracticeGroup === true
  const isEdit = unit != null

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(operatingUnitFormSchema) as Resolver<FormInput, unknown, FormOutput>,
    defaultValues: emptyDefaults(initialOwnerPracticeSlug),
  })

  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' })

  useEffect(() => {
    if (!open) return
    form.reset(unit != null ? fromUnit(unit) : emptyDefaults(initialOwnerPracticeSlug))
  }, [open, unit, initialOwnerPracticeSlug, form])

  async function onSubmit(values: FormOutput) {
    try {
      if (unit == null) {
        const owner = values.ownerPracticeSlug?.trim() ?? ''
        // Practice-group Networks may own group units (omit ownerPracticeSlug = This practice group).
        // Leaf units and non-group Networks must name a practice.
        if (!isPracticeGroup && owner.length === 0) {
          form.setError('ownerPracticeSlug', {
            type: 'manual',
            message: 'Select the practice that owns this operating unit.',
          })
          toast.error('Select the practice that owns this operating unit.')
          return
        }
        const created = await createMut.mutateAsync(toCreateBody(values))
        toast.success('Operating unit created.')
        onCreated?.(created)
      } else {
        await updateMut.mutateAsync({ slug: unit.slug, body: toPatchBody(values) })
        toast.success('Operating unit updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(
        unit == null ? 'Could not create operating unit.' : 'Could not update operating unit.',
      )
    }
  }

  const pending = createMut.isPending || updateMut.isPending
  const ownerAvail = usePracticeOwnerAvailability(isPracticeGroup)
  const blockCreate = !isEdit && ownerAvail.noAttachableOwner

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit operating unit' : 'Add operating unit'}</DialogTitle>
          <DialogDescription>
            {isPracticeGroup
              ? 'Choose This practice group to span EHR practices, or a member practice for a unit inside one EHR.'
              : 'An optional group of locations within this practice.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            {!isEdit ? (
              <OwnerPracticePicker
                value={
                  isPracticeGroup && (ownerPracticeSlug == null || ownerPracticeSlug === '')
                    ? null
                    : ownerPracticeSlug || undefined
                }
                allowNetworkWide={isPracticeGroup}
                networkWideLabel="This practice group"
                disabled={pending}
                onChange={({ practiceSlug, networkWide }) => {
                  form.setValue(
                    'ownerPracticeSlug',
                    networkWide
                      ? ''
                      : practiceSlug != null && practiceSlug.length > 0
                        ? practiceSlug
                        : '',
                  )
                }}
              />
            ) : null}

            {blockCreate ? null : (
              <>
                <Controller
                  name="name"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel>Name</FieldLabel>
                      <FieldInput
                        {...field}
                        value={field.value ?? ''}
                        autoComplete="organization"
                        placeholder="e.g. Midwest Region"
                      />
                      <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                    </Field>
                  )}
                />

                <Controller
                  name="code"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel>Code</FieldLabel>
                      <FieldInput
                        {...field}
                        value={field.value ?? ''}
                        onChange={(e) => {
                          const v = e.target.value
                          field.onChange(v.trim().length === 0 ? null : v)
                        }}
                        placeholder="Optional short code for imports"
                        maxLength={64}
                      />
                      <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                    </Field>
                  )}
                />
              </>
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
                    : 'Create operating unit'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
