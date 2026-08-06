import { ContactSelect } from '@/components/operational/ContactSelect'
import { useCreateVendorMutation, useUpdateVendorMutation } from '@/hooks/useVendors'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type { CreateVendorRequest, PatchVendorRequest, VendorResponse } from '@quiver/types'
import { vendorFormSchema } from '@quiver/types'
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
import { FieldControlBind, FieldInput, FieldTextarea } from '@/components/forms/fieldControls'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type FormValues = z.infer<typeof vendorFormSchema>

type VendorFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  vendor: VendorResponse | null
  /** Prefills the name field when creating (e.g. from a combobox search query). */
  initialName?: string
  /** Called after a successful create, before the dialog closes. */
  onCreated?: (vendor: VendorResponse) => void
}

function emptyDefaults(initialName?: string): FormValues {
  return {
    name: initialName?.trim() ?? '',
    website: '',
    phone: '',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'US',
    notes: '',
    defaultContactSlug: '',
  }
}

function fromVendor(v: VendorResponse): FormValues {
  return {
    name: v.name,
    website: v.website ?? '',
    phone: v.phone ?? '',
    addressLine1: v.addressLine1 ?? '',
    addressLine2: v.addressLine2 ?? '',
    city: v.city ?? '',
    state: v.state ?? '',
    postalCode: v.postalCode ?? '',
    country: v.country || 'US',
    notes: v.notes ?? '',
    defaultContactSlug: v.defaultContactSlug ?? '',
  }
}

function parseOptionalString(raw: string | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function toCreateBody(values: FormValues): CreateVendorRequest {
  return {
    name: values.name.trim(),
    website: parseOptionalString(values.website),
    phone: parseOptionalString(values.phone),
    addressLine1: parseOptionalString(values.addressLine1),
    addressLine2: parseOptionalString(values.addressLine2),
    city: parseOptionalString(values.city),
    state: parseOptionalString(values.state),
    postalCode: parseOptionalString(values.postalCode),
    country: (values.country ?? 'US').trim().toUpperCase() || 'US',
    notes: parseOptionalString(values.notes),
    defaultContactSlug: parseOptionalString(values.defaultContactSlug),
  }
}

function toPatchBody(values: FormValues): PatchVendorRequest {
  return { ...toCreateBody(values) }
}

export function VendorForm({
  open,
  onOpenChange,
  vendor,
  initialName,
  onCreated,
}: VendorFormProps) {
  const createMut = useCreateVendorMutation()
  const updateMut = useUpdateVendorMutation()

  const form = useForm<FormValues>({
    resolver: zodResolver(vendorFormSchema),
    defaultValues: emptyDefaults(initialName),
  })

  useEffect(() => {
    if (!open) return
    form.reset(vendor != null ? fromVendor(vendor) : emptyDefaults(initialName))
  }, [open, vendor, initialName, form])

  async function onSubmit(values: FormValues) {
    try {
      if (vendor == null) {
        const created = await createMut.mutateAsync(toCreateBody(values))
        toast.success('Vendor created.')
        onCreated?.(created)
      } else {
        await updateMut.mutateAsync({ slug: vendor.slug, body: toPatchBody(values) })
        toast.success('Vendor updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(vendor == null ? 'Could not create vendor.' : 'Could not update vendor.')
    }
  }

  const pending = createMut.isPending || updateMut.isPending

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{vendor == null ? 'Add vendor' : 'Edit vendor'}</DialogTitle>
          <DialogDescription>
            Vendors used on facility contracts and related operational records.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <Field data-invalid={form.formState.errors.name != null}>
              <FieldLabel>Name</FieldLabel>
              <FieldInput autoComplete="organization" {...form.register('name')} />
              <FieldError errors={form.formState.errors.name ? [form.formState.errors.name] : []} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel>Website</FieldLabel>
                <FieldInput type="url" autoComplete="url" {...form.register('website')} />
              </Field>
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <FieldInput type="tel" autoComplete="tel" {...form.register('phone')} />
              </Field>
            </div>

            <Field>
              <FieldLabel>Address line 1</FieldLabel>
              <FieldInput autoComplete="address-line1" {...form.register('addressLine1')} />
            </Field>
            <Field>
              <FieldLabel>Address line 2</FieldLabel>
              <FieldInput autoComplete="address-line2" {...form.register('addressLine2')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>City</FieldLabel>
                <FieldInput autoComplete="address-level2" {...form.register('city')} />
              </Field>
              <Field>
                <FieldLabel>State / region</FieldLabel>
                <FieldInput autoComplete="address-level1" {...form.register('state')} />
              </Field>
              <Field>
                <FieldLabel>Postal code</FieldLabel>
                <FieldInput autoComplete="postal-code" {...form.register('postalCode')} />
              </Field>
              <Field data-invalid={form.formState.errors.country != null}>
                <FieldLabel>Country</FieldLabel>
                <FieldInput maxLength={2} autoComplete="country" {...form.register('country')} />
                <FieldError
                  errors={form.formState.errors.country ? [form.formState.errors.country] : []}
                />
              </Field>
            </div>

            <Field>
              <FieldLabel>Default contact</FieldLabel>
              <Controller
                control={form.control}
                name="defaultContactSlug"
                render={({ field }) => (
                  <FieldControlBind>
                    {(control) => (
                      <ContactSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Optional contact"
                      />
                    )}
                  </FieldControlBind>
                )}
              />
            </Field>

            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
            </Field>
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
            <Button type="submit" disabled={pending}>
              {pending
                ? vendor == null
                  ? PENDING_ACTION.create
                  : PENDING_ACTION.save
                : vendor == null
                  ? 'Create vendor'
                  : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
