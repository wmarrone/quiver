import { ContactSelect } from '@/components/operational/ContactSelect'
import { useCreateVendorMutation, useUpdateVendorMutation } from '@/hooks/useVendors'
import { notifyFormErrors } from '@/lib/formErrors'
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
import { Field, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'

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
          onSubmit={(e) => void form.handleSubmit(onSubmit, notifyFormErrors)(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="vendor-name">Name</FieldLabel>
              <Input id="vendor-name" {...form.register('name')} />
              {form.formState.errors.name != null ? (
                <p className="text-destructive text-sm">{form.formState.errors.name.message}</p>
              ) : null}
            </Field>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
              <Field>
                <FieldLabel htmlFor="vendor-website">Website</FieldLabel>
                <Input id="vendor-website" {...form.register('website')} />
              </Field>
              <Field>
                <FieldLabel htmlFor="vendor-phone">Phone</FieldLabel>
                <Input id="vendor-phone" type="tel" {...form.register('phone')} />
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="vendor-address1">Address line 1</FieldLabel>
              <Input id="vendor-address1" {...form.register('addressLine1')} />
            </Field>
            <Field>
              <FieldLabel htmlFor="vendor-address2">Address line 2</FieldLabel>
              <Input id="vendor-address2" {...form.register('addressLine2')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="vendor-city">City</FieldLabel>
                <Input id="vendor-city" {...form.register('city')} />
              </Field>
              <Field>
                <FieldLabel htmlFor="vendor-state">State / region</FieldLabel>
                <Input id="vendor-state" {...form.register('state')} />
              </Field>
              <Field>
                <FieldLabel htmlFor="vendor-postal">Postal code</FieldLabel>
                <Input id="vendor-postal" {...form.register('postalCode')} />
              </Field>
              <Field>
                <FieldLabel htmlFor="vendor-country">Country</FieldLabel>
                <Input id="vendor-country" maxLength={2} {...form.register('country')} />
                {form.formState.errors.country != null ? (
                  <p className="text-destructive text-sm">
                    {form.formState.errors.country.message}
                  </p>
                ) : null}
              </Field>
            </div>

            <Field>
              <FieldLabel htmlFor="vendor-default-contact">Default contact</FieldLabel>
              <Controller
                control={form.control}
                name="defaultContactSlug"
                render={({ field }) => (
                  <ContactSelect
                    id="vendor-default-contact"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder="Optional contact"
                  />
                )}
              />
            </Field>

            <Field>
              <FieldLabel htmlFor="vendor-notes">Notes</FieldLabel>
              <Textarea id="vendor-notes" rows={3} {...form.register('notes')} />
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
              {pending ? 'Saving…' : vendor == null ? 'Create vendor' : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
