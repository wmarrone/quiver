import { ContactSelect } from '@/components/operational/ContactSelect'
import { useOrgProfile, useUpdateOrgProfileMutation } from '@/hooks/useOrgProfile'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  EntityStructureKey,
  OrgOperationalProfileResponse,
  PatchOrgOperationalProfileRequest,
} from '@quiver/types'
import { ENTITY_STRUCTURES, isEntityStructureKey, orgProfileFormSchema } from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  FieldControlBind,
  FieldInput,
  FieldSelectTrigger,
  FieldTextarea,
} from '@/components/forms/fieldControls'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@quiver/core-ui/components/ui/field'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Controller, useFieldArray, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect } from 'react'
import type { z } from 'zod'

type OrgProfileFormValues = z.infer<typeof orgProfileFormSchema>

const UNSET = '__unset__'

function namesToRows(names: string[]): { value: string }[] {
  if (names.length === 0) {
    return [{ value: '' }]
  }
  return names.map((value) => ({ value }))
}

function rowsToNames(rows: { value: string }[]): string[] {
  return rows.map((r) => r.value.trim()).filter((v) => v.length > 0)
}

function trimOrNull(s: string | undefined): string | null {
  const t = (s ?? '').trim()
  return t.length === 0 ? null : t
}

function fromProfile(profile: OrgOperationalProfileResponse): OrgProfileFormValues {
  return {
    legalNames: namesToRows(profile.legalNames),
    dbaNames: namesToRows(profile.dbaNames),
    taxId: profile.taxId ?? '',
    entityStructure: profile.entityStructure ?? '',
    yearFounded: profile.yearFounded != null ? String(profile.yearFounded) : '',
    hqAddressLine1: profile.hqAddressLine1 ?? '',
    hqAddressLine2: profile.hqAddressLine2 ?? '',
    hqCity: profile.hqCity ?? '',
    hqState: profile.hqState ?? '',
    hqPostalCode: profile.hqPostalCode ?? '',
    hqCountry: profile.hqCountry || 'US',
    acquisitionDate: profile.acquisitionDate ?? '',
    notes: profile.notes ?? '',
    ownerContactSlug: profile.ownerContactSlug ?? '',
    primaryContactSlug: profile.primaryContactSlug ?? '',
  }
}

function emptyDefaults(): OrgProfileFormValues {
  return {
    legalNames: [{ value: '' }],
    dbaNames: [{ value: '' }],
    taxId: '',
    entityStructure: '',
    yearFounded: '',
    hqAddressLine1: '',
    hqAddressLine2: '',
    hqCity: '',
    hqState: '',
    hqPostalCode: '',
    hqCountry: 'US',
    acquisitionDate: '',
    notes: '',
    ownerContactSlug: '',
    primaryContactSlug: '',
  }
}

type OrgProfileFormProps = {
  /** When set, load/save that practice’s profile (portfolio). `null` waits for picker. */
  ownerPracticeSlug?: string | null
}

export function OrgProfileForm({ ownerPracticeSlug }: OrgProfileFormProps = {}) {
  const profileQuery = useOrgProfile(ownerPracticeSlug)
  const updateMut = useUpdateOrgProfileMutation(ownerPracticeSlug)

  const form = useForm<OrgProfileFormValues>({
    resolver: zodResolver(orgProfileFormSchema),
    defaultValues: emptyDefaults(),
  })

  const legalNamesArray = useFieldArray({ control: form.control, name: 'legalNames' })
  const dbaNamesArray = useFieldArray({ control: form.control, name: 'dbaNames' })

  useEffect(() => {
    if (profileQuery.data != null) {
      form.reset(fromProfile(profileQuery.data))
    }
  }, [profileQuery.data, form])

  async function onSubmit(values: OrgProfileFormValues) {
    const yearRaw = (values.yearFounded ?? '').trim()
    let yearFounded: number | null = null
    if (yearRaw.length > 0) {
      const n = Number.parseInt(yearRaw, 10)
      if (!Number.isFinite(n)) {
        form.setError('yearFounded', { message: 'Year founded must be a number' })
        return
      }
      yearFounded = n
    }

    const entityRaw = (values.entityStructure ?? '').trim()
    const entityStructure =
      entityRaw.length > 0 && isEntityStructureKey(entityRaw)
        ? (entityRaw as EntityStructureKey)
        : null

    const body: PatchOrgOperationalProfileRequest = {
      legalNames: rowsToNames(values.legalNames),
      dbaNames: rowsToNames(values.dbaNames),
      taxId: trimOrNull(values.taxId),
      entityStructure,
      yearFounded,
      hqAddressLine1: trimOrNull(values.hqAddressLine1),
      hqAddressLine2: trimOrNull(values.hqAddressLine2),
      hqCity: trimOrNull(values.hqCity),
      hqState: trimOrNull(values.hqState),
      hqPostalCode: trimOrNull(values.hqPostalCode),
      hqCountry: (values.hqCountry ?? 'US').trim().toUpperCase() || 'US',
      acquisitionDate: trimOrNull(values.acquisitionDate),
      notes: trimOrNull(values.notes),
      ownerContactSlug: trimOrNull(values.ownerContactSlug),
      primaryContactSlug: trimOrNull(values.primaryContactSlug),
    }

    try {
      await updateMut.mutateAsync(body)
      toast.success('Practice profile saved.')
    } catch {
      toast.error('Could not save practice profile.')
    }
  }

  if (profileQuery.isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }

  if (profileQuery.isError) {
    const detail =
      profileQuery.error instanceof Error && profileQuery.error.message.length > 0
        ? profileQuery.error.message
        : null
    return (
      <p className="text-destructive text-sm" role="alert">
        Could not load practice operational profile.
        {detail != null ? ` ${detail}` : null}
      </p>
    )
  }

  return (
    <form
      onSubmit={(e) => {
        void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
      }}
      className="space-y-8"
    >
      <FieldSet>
        <FieldLegend>Legal identity</FieldLegend>
        <FieldDescription>
          Registered names, tax identity, and entity structure for this practice.
        </FieldDescription>
        <FieldGroup className="gap-4">
          <div className="space-y-2">
            <FieldLabel>Legal names</FieldLabel>
            {legalNamesArray.fields.map((field, index) => (
              <div key={field.id} className="flex gap-2">
                <Field className="min-w-0 flex-1">
                  <FieldLabel className="sr-only">Legal name {index + 1}</FieldLabel>
                  <FieldInput
                    {...form.register(`legalNames.${index}.value`)}
                    placeholder="Legal entity name"
                    autoComplete="organization"
                  />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  disabled={legalNamesArray.fields.length <= 1}
                  onClick={() => legalNamesArray.remove(index)}
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => legalNamesArray.append({ value: '' })}
            >
              Add legal name
            </Button>
          </div>

          <div className="space-y-2">
            <FieldLabel>DBA names</FieldLabel>
            {dbaNamesArray.fields.map((field, index) => (
              <div key={field.id} className="flex gap-2">
                <Field className="min-w-0 flex-1">
                  <FieldLabel className="sr-only">DBA name {index + 1}</FieldLabel>
                  <FieldInput
                    {...form.register(`dbaNames.${index}.value`)}
                    placeholder="Doing-business-as name"
                    autoComplete="organization"
                  />
                </Field>
                <Button
                  type="button"
                  variant="outline"
                  disabled={dbaNamesArray.fields.length <= 1}
                  onClick={() => dbaNamesArray.remove(index)}
                >
                  Remove
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => dbaNamesArray.append({ value: '' })}
            >
              Add DBA name
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="taxId"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Tax ID (EIN)</FieldLabel>
                  <FieldInput {...field} />
                  <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                </Field>
              )}
            />

            <Controller
              name="entityStructure"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Entity structure</FieldLabel>
                  <Select
                    value={field.value && field.value.length > 0 ? field.value : UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <FieldSelectTrigger>
                      <SelectValue placeholder="Unset" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>Unset</SelectItem>
                      {ENTITY_STRUCTURES.map((t) => (
                        <SelectItem key={t.key} value={t.key}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />

            <Controller
              name="yearFounded"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Year founded</FieldLabel>
                  <FieldInput {...field} inputMode="numeric" placeholder="e.g. 2012" />
                  <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                </Field>
              )}
            />

            <Controller
              name="acquisitionDate"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Acquisition date</FieldLabel>
                  <FieldInput {...field} type="date" />
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend>Headquarters</FieldLegend>
        <FieldDescription>Primary business address for the practice.</FieldDescription>
        <FieldGroup className="gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="hqAddressLine1"
              control={form.control}
              render={({ field }) => (
                <Field className="sm:col-span-2">
                  <FieldLabel>Address line 1</FieldLabel>
                  <FieldInput {...field} autoComplete="address-line1" />
                </Field>
              )}
            />
            <Controller
              name="hqAddressLine2"
              control={form.control}
              render={({ field }) => (
                <Field className="sm:col-span-2">
                  <FieldLabel>Address line 2</FieldLabel>
                  <FieldInput {...field} autoComplete="address-line2" />
                </Field>
              )}
            />
            <Controller
              name="hqCity"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>City</FieldLabel>
                  <FieldInput {...field} autoComplete="address-level2" />
                </Field>
              )}
            />
            <Controller
              name="hqState"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>State / region</FieldLabel>
                  <FieldInput {...field} autoComplete="address-level1" />
                </Field>
              )}
            />
            <Controller
              name="hqPostalCode"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Postal code</FieldLabel>
                  <FieldInput {...field} autoComplete="postal-code" />
                </Field>
              )}
            />
            <Controller
              name="hqCountry"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Country</FieldLabel>
                  <FieldInput {...field} maxLength={2} autoComplete="country" />
                  <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend>Contacts</FieldLegend>
        <FieldDescription>
          Owner and day-to-day contacts. Search existing contacts or add a new one on the fly.
        </FieldDescription>
        <FieldGroup className="gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="ownerContactSlug"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Owner / principal contact</FieldLabel>
                  <FieldControlBind>
                    {(control) => (
                      <ContactSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Unset"
                      />
                    )}
                  </FieldControlBind>
                </Field>
              )}
            />

            <Controller
              name="primaryContactSlug"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Primary contact</FieldLabel>
                  <FieldControlBind>
                    {(control) => (
                      <ContactSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Unset"
                      />
                    )}
                  </FieldControlBind>
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend>Notes</FieldLegend>
        <FieldGroup className="gap-4">
          <Controller
            name="notes"
            control={form.control}
            render={({ field }) => (
              <Field>
                <FieldLabel>Operational notes</FieldLabel>
                <FieldTextarea {...field} rows={4} />
              </Field>
            )}
          />
        </FieldGroup>
      </FieldSet>

      <div className="flex justify-end">
        <Button type="submit" disabled={updateMut.isPending}>
          {updateMut.isPending ? 'Saving…' : 'Save practice profile'}
        </Button>
      </div>
    </form>
  )
}
