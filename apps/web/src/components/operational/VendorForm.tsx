import { ContactSelect } from '@/components/operational/ContactSelect'
import { useCreateVendorMutation, useUpdateVendorMutation } from '@/hooks/useVendors'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type { CreateVendorRequest, PatchVendorRequest, VendorResponse } from '@quiver/types'
import { US_STATES, formatUsPhone, vendorFormSchema } from '@quiver/types'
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
import {
  FieldControlBind,
  FieldInput,
  FieldSelectTrigger,
  FieldTextarea,
} from '@/components/forms/fieldControls'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type FormInput = z.input<typeof vendorFormSchema>
type FormOutput = z.output<typeof vendorFormSchema>

type VendorFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  vendor: VendorResponse | null
  /** Prefills the name field when creating (e.g. from a combobox search query). */
  initialName?: string
  /** Called after a successful create, before the dialog closes. */
  onCreated?: (vendor: VendorResponse) => void
}

function isUsCountry(country: string | undefined): boolean {
  return (country ?? 'US').trim().toUpperCase() === 'US'
}

function emptyDefaults(initialName?: string): FormInput {
  return {
    name: initialName?.trim() ?? '',
    website: '',
    phone: '',
    phoneExt: '',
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

function fromVendor(v: VendorResponse): FormInput {
  return {
    name: v.name,
    website: v.website ?? '',
    phone: formatUsPhone(v.phone),
    phoneExt: v.phoneExt ?? '',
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

function emptyToNull(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = s.trim()
  return t.length === 0 ? null : t
}

function toCreateBody(values: FormOutput): CreateVendorRequest {
  return {
    name: values.name,
    website: values.website ?? null,
    phone: values.phone ?? null,
    phoneExt: values.phoneExt ?? null,
    addressLine1: values.addressLine1 ?? null,
    addressLine2: values.addressLine2 ?? null,
    city: values.city ?? null,
    state: values.state ?? null,
    postalCode: values.postalCode ?? null,
    country: values.country,
    notes: emptyToNull(values.notes),
    defaultContactSlug: emptyToNull(values.defaultContactSlug),
  }
}

function toPatchBody(values: FormOutput): PatchVendorRequest {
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

  const form = useForm<FormInput, unknown, FormOutput>({
    resolver: zodResolver(vendorFormSchema) as Resolver<FormInput, unknown, FormOutput>,
    defaultValues: emptyDefaults(initialName),
  })

  const country = useWatch({ control: form.control, name: 'country' })
  const isUs = isUsCountry(country)

  useEffect(() => {
    if (!open) return
    form.reset(vendor != null ? fromVendor(vendor) : emptyDefaults(initialName))
  }, [open, vendor, initialName, form])

  async function onSubmit(values: FormOutput) {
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

            <Field>
              <FieldLabel>Website</FieldLabel>
              <FieldInput type="url" autoComplete="url" {...form.register('website')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel>Phone</FieldLabel>
                <FieldInput type="tel" autoComplete="tel" {...form.register('phone')} />
              </Field>
              <Field data-invalid={form.formState.errors.phoneExt != null}>
                <FieldLabel>Ext</FieldLabel>
                <FieldInput
                  inputMode="numeric"
                  maxLength={10}
                  placeholder="Optional"
                  autoComplete="tel-extension"
                  {...form.register('phoneExt')}
                />
                <FieldError
                  errors={form.formState.errors.phoneExt ? [form.formState.errors.phoneExt] : []}
                />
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
              <Controller
                name="state"
                control={form.control}
                render={({ field, fieldState }) => (
                  <Field data-invalid={fieldState.invalid}>
                    <FieldLabel>State / region</FieldLabel>
                    {isUs ? (
                      <Select
                        value={field.value && field.value.length > 0 ? field.value : '__unset__'}
                        onValueChange={(v) => field.onChange(v === '__unset__' ? '' : v)}
                      >
                        <FieldSelectTrigger className="w-full">
                          <SelectValue placeholder="Select state" />
                        </FieldSelectTrigger>
                        <SelectContent>
                          <SelectItem value="__unset__">None</SelectItem>
                          {US_STATES.map((s) => (
                            <SelectItem key={s.code} value={s.code}>
                              {s.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <FieldInput {...field} autoComplete="address-level1" />
                    )}
                    <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                  </Field>
                )}
              />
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
