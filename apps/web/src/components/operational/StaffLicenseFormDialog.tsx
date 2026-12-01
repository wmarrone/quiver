import { FieldInput, FieldSelectTrigger, FieldTextarea } from '@/components/forms/fieldControls'
import { useCreateStaffLicenseMutation, useUpdateStaffLicenseMutation } from '@/hooks/useStaff'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { zodResolver } from '@hookform/resolvers/zod'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  LICENSE_STATUSES,
  STAFF_LICENSE_TYPES,
  staffLicenseFormSchema,
  US_STATES,
  type LicenseStatusKey,
  type StaffLicenseFormInput,
  type StaffLicenseFormValues,
  type StaffLicenseResponse,
  type StaffLicenseTypeKey,
  type UsStateCode,
} from '@quiver/types'
import { useEffect, useState } from 'react'
import { Controller, useForm, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'

type StaffLicenseFormDialogProps = {
  userSlug: string
  license: StaffLicenseResponse | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

function emptyDefaults(): StaffLicenseFormInput {
  return {
    state: '',
    licenseType: 'audiologist',
    licenseNumber: '',
    issuingAuthority: '',
    issuedOn: '',
    expiresOn: '',
    renewsOn: '',
    status: 'active',
    notes: '',
  }
}

function fromLicense(license: StaffLicenseResponse): StaffLicenseFormInput {
  return {
    state: license.state,
    licenseType: license.licenseType ?? 'other',
    licenseNumber: license.licenseNumber,
    issuingAuthority: license.issuingAuthority ?? '',
    issuedOn: license.issuedOn ?? '',
    expiresOn: license.expiresOn ?? '',
    renewsOn: license.renewsOn ?? '',
    status: license.status,
    notes: license.notes ?? '',
  }
}

function nullableTrim(v: string | undefined): string | null {
  const t = (v ?? '').trim()
  return t.length > 0 ? t : null
}

export function StaffLicenseFormDialog({
  userSlug,
  license,
  open,
  onOpenChange,
}: StaffLicenseFormDialogProps) {
  const isEdit = license != null
  const createMut = useCreateStaffLicenseMutation(userSlug)
  const updateMut = useUpdateStaffLicenseMutation(userSlug)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<StaffLicenseFormInput, unknown, StaffLicenseFormValues>({
    resolver: zodResolver(staffLicenseFormSchema) as Resolver<
      StaffLicenseFormInput,
      unknown,
      StaffLicenseFormValues
    >,
    defaultValues: license != null ? fromLicense(license) : emptyDefaults(),
  })

  useEffect(() => {
    if (open) {
      setSubmitError(null)
      form.reset(license != null ? fromLicense(license) : emptyDefaults())
    }
  }, [open, license, form])

  const isPending = createMut.isPending || updateMut.isPending

  async function onSubmit(values: StaffLicenseFormValues) {
    setSubmitError(null)
    const payload = {
      state: values.state.trim().toUpperCase() as UsStateCode,
      licenseType: values.licenseType as StaffLicenseTypeKey,
      licenseNumber: values.licenseNumber.trim(),
      issuingAuthority: nullableTrim(values.issuingAuthority),
      issuedOn: nullableTrim(values.issuedOn),
      expiresOn: nullableTrim(values.expiresOn),
      renewsOn: nullableTrim(values.renewsOn),
      status: values.status as LicenseStatusKey,
      notes: nullableTrim(values.notes),
    }
    try {
      if (isEdit && license != null) {
        await updateMut.mutateAsync({ licenseSlug: license.slug, body: payload })
        toast.success('State license updated.')
      } else {
        await createMut.mutateAsync(payload)
        toast.success('State license added.')
      }
      onOpenChange(false)
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.status === 409) {
          setSubmitError(
            'An active license already exists for this provider, state, and license type.',
          )
          return
        }
        if (err.status === 403) {
          setSubmitError(err.detail ?? 'You do not have permission to edit licenses here.')
          return
        }
        if (err.status === 400) {
          setSubmitError(err.detail ?? 'Check the entered license fields and try again.')
          return
        }
      }
      setSubmitError('Could not save license. Please try again.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit state license' : 'Add state license'}</DialogTitle>
          <DialogDescription>
            Record a provider&apos;s state audiology or hearing aid dispensing credential.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
          className="space-y-4"
          noValidate
        >
          {submitError != null ? (
            <p className="text-destructive text-sm" role="alert">
              {submitError}
            </p>
          ) : null}

          <FieldGroup>
            <Field data-invalid={form.formState.errors.state != null}>
              <FieldLabel>State</FieldLabel>
              <Controller
                control={form.control}
                name="state"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FieldSelectTrigger aria-label="State">
                      <SelectValue placeholder="Select state…" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {US_STATES.map((st) => (
                        <SelectItem key={st.code} value={st.code}>
                          {st.code} — {st.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError
                errors={form.formState.errors.state ? [form.formState.errors.state] : []}
              />
            </Field>

            <Field data-invalid={form.formState.errors.licenseType != null}>
              <FieldLabel>License type</FieldLabel>
              <Controller
                control={form.control}
                name="licenseType"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FieldSelectTrigger aria-label="License type">
                      <SelectValue />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {STAFF_LICENSE_TYPES.map((t) => (
                        <SelectItem key={t.key} value={t.key}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError
                errors={
                  form.formState.errors.licenseType ? [form.formState.errors.licenseType] : []
                }
              />
            </Field>

            <Field data-invalid={form.formState.errors.licenseNumber != null}>
              <FieldLabel>License number</FieldLabel>
              <FieldInput autoComplete="off" {...form.register('licenseNumber')} />
              <FieldError
                errors={
                  form.formState.errors.licenseNumber ? [form.formState.errors.licenseNumber] : []
                }
              />
            </Field>

            <Field data-invalid={form.formState.errors.issuingAuthority != null}>
              <FieldLabel>Issuing authority</FieldLabel>
              <FieldInput
                placeholder="e.g., Texas Dept. of Licensing & Regulation"
                {...form.register('issuingAuthority')}
              />
              <FieldError
                errors={
                  form.formState.errors.issuingAuthority
                    ? [form.formState.errors.issuingAuthority]
                    : []
                }
              />
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field data-invalid={form.formState.errors.issuedOn != null}>
                <FieldLabel>Issued date</FieldLabel>
                <FieldInput type="date" {...form.register('issuedOn')} />
                <FieldError
                  errors={form.formState.errors.issuedOn ? [form.formState.errors.issuedOn] : []}
                />
              </Field>
              <Field data-invalid={form.formState.errors.expiresOn != null}>
                <FieldLabel>Expiration date</FieldLabel>
                <FieldInput type="date" {...form.register('expiresOn')} />
                <FieldError
                  errors={form.formState.errors.expiresOn ? [form.formState.errors.expiresOn] : []}
                />
              </Field>
              <Field data-invalid={form.formState.errors.renewsOn != null}>
                <FieldLabel>Renewal date</FieldLabel>
                <FieldInput type="date" {...form.register('renewsOn')} />
                <FieldError
                  errors={form.formState.errors.renewsOn ? [form.formState.errors.renewsOn] : []}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel>Status</FieldLabel>
              <Controller
                control={form.control}
                name="status"
                render={({ field }) => (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <FieldSelectTrigger aria-label="Status">
                      <SelectValue />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {LICENSE_STATUSES.map((s) => (
                        <SelectItem key={s.key} value={s.key}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>

            <Field data-invalid={form.formState.errors.notes != null}>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
              <FieldError
                errors={form.formState.errors.notes ? [form.formState.errors.notes] : []}
              />
            </Field>
          </FieldGroup>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isPending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Saving…' : isEdit ? 'Save changes' : 'Add license'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
