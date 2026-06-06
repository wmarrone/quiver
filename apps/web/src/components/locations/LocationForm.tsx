import { useCreateLocationMutation, useUpdateLocationMutation } from '@/hooks/useLocations'
import type { LocationResponse, LocationType } from '@quiver/types'
import { locationFormSchema } from '@quiver/types'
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
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'

type LocationFormValues = z.infer<typeof locationFormSchema>

function emptyDefaults(): LocationFormValues {
  return {
    name: '',
    type: 'physical',
    addressLine1: '',
    addressLine2: '',
    city: '',
    state: '',
    postalCode: '',
    country: 'US',
    phone: '',
    openedOn: '',
  }
}

function fromLocation(loc: LocationResponse): LocationFormValues {
  return {
    name: loc.name,
    type: loc.type,
    addressLine1: loc.addressLine1 ?? '',
    addressLine2: loc.addressLine2 ?? '',
    city: loc.city ?? '',
    state: loc.state ?? '',
    postalCode: loc.postalCode ?? '',
    country: loc.country,
    phone: loc.phone ?? '',
    openedOn: loc.openedOn ?? '',
  }
}

type LocationFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** When set, dialog edits this location; otherwise creates a new one. */
  location?: LocationResponse | null
}

function trimOrNull(s: string | undefined): string | null | undefined {
  if (s === undefined) {
    return undefined
  }
  const t = s.trim()
  return t.length === 0 ? null : t
}

export function LocationForm({ open, onOpenChange, location }: LocationFormProps) {
  const createMut = useCreateLocationMutation()
  const updateMut = useUpdateLocationMutation()
  const isEdit = location != null

  const form = useForm<LocationFormValues>({
    resolver: zodResolver(locationFormSchema),
    defaultValues: emptyDefaults(),
  })

  useEffect(() => {
    if (open) {
      form.reset(location != null ? fromLocation(location) : emptyDefaults())
    }
  }, [open, location, form])

  async function onSubmit(values: LocationFormValues) {
    const bodyBase = {
      name: values.name.trim(),
      type: values.type as LocationType,
      addressLine1: trimOrNull(values.addressLine1),
      addressLine2: trimOrNull(values.addressLine2),
      city: trimOrNull(values.city),
      state: trimOrNull(values.state),
      postalCode: trimOrNull(values.postalCode),
      country: values.country.trim().toUpperCase(),
      phone: trimOrNull(values.phone),
      openedOn: trimOrNull(values.openedOn),
    }
    try {
      if (isEdit) {
        await updateMut.mutateAsync({
          slug: location!.slug,
          body: bodyBase,
        })
        toast.success('Location updated.')
      } else {
        await createMut.mutateAsync(bodyBase)
        toast.success('Location created.')
      }
      onOpenChange(false)
    } catch {
      toast.error(isEdit ? 'Could not update location.' : 'Could not create location.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit location' : 'Add location'}</DialogTitle>
          <DialogDescription>
            Physical sites and virtual service areas can be assigned to users.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit)(e)
          }}
        >
          <FieldGroup className="max-h-[70vh] gap-4 overflow-y-auto py-2 pr-1">
            <Controller
              name="name"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="loc-name">Name</FieldLabel>
                  <Input {...field} id="loc-name" />
                  {fieldState.error ? (
                    <FieldDescription className="text-destructive">
                      {fieldState.error.message}
                    </FieldDescription>
                  ) : null}
                </Field>
              )}
            />
            <Controller
              name="openedOn"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="loc-opened-on">Opened on</FieldLabel>
                  <Input {...field} id="loc-opened-on" type="date" />
                  <FieldDescription>
                    Optional. Used for provider-hours history. When unset, the first scheduled
                    appointment month is used.
                  </FieldDescription>
                </Field>
              )}
            />
            <Controller
              name="type"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Type</FieldLabel>
                  <RadioGroup
                    value={field.value}
                    onValueChange={(v) => field.onChange(v as LocationType)}
                    className="flex gap-4 pt-1"
                  >
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="physical" id="loc-type-physical" />
                      <Label htmlFor="loc-type-physical" className="font-normal">
                        Physical
                      </Label>
                    </div>
                    <div className="flex items-center gap-2">
                      <RadioGroupItem value="virtual" id="loc-type-virtual" />
                      <Label htmlFor="loc-type-virtual" className="font-normal">
                        Virtual
                      </Label>
                    </div>
                  </RadioGroup>
                </Field>
              )}
            />
            <Field>
              <FieldLabel>Address details</FieldLabel>
              <FieldDescription>Optional metadata for this location.</FieldDescription>
              <div className="mt-2 grid gap-3">
                <Controller
                  name="addressLine1"
                  control={form.control}
                  render={({ field }) => (
                    <Input {...field} placeholder="Address line 1" autoComplete="street-address" />
                  )}
                />
                <Controller
                  name="addressLine2"
                  control={form.control}
                  render={({ field }) => <Input {...field} placeholder="Address line 2" />}
                />
                <div className="grid grid-cols-2 gap-2">
                  <Controller
                    name="city"
                    control={form.control}
                    render={({ field }) => <Input {...field} placeholder="City" />}
                  />
                  <Controller
                    name="state"
                    control={form.control}
                    render={({ field }) => <Input {...field} placeholder="State / region" />}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Controller
                    name="postalCode"
                    control={form.control}
                    render={({ field }) => <Input {...field} placeholder="Postal code" />}
                  />
                  <Controller
                    name="country"
                    control={form.control}
                    render={({ field }) => <Input {...field} placeholder="Country (ISO)" />}
                  />
                </div>
                <Controller
                  name="phone"
                  control={form.control}
                  render={({ field }) => <Input {...field} placeholder="Phone" type="tel" />}
                />
              </div>
            </Field>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMut.isPending || updateMut.isPending}>
              {createMut.isPending || updateMut.isPending
                ? 'Saving…'
                : isEdit
                  ? 'Save changes'
                  : 'Create location'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
