import { useContactsList, useOrgProfile, useUpdateOrgProfileMutation } from '@/hooks/useOrgProfile'
import type {
  EntityStructureKey,
  OrgOperationalProfileResponse,
  PatchOrgOperationalProfileRequest,
} from '@quiver/types'
import { ENTITY_STRUCTURES, isEntityStructureKey, orgProfileFormSchema } from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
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

export function OrgProfileForm() {
  const profileQuery = useOrgProfile()
  const contactsQuery = useContactsList()
  const updateMut = useUpdateOrgProfileMutation()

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
    return <p className="text-destructive text-sm">Could not load practice operational profile.</p>
  }

  const contacts = contactsQuery.data ?? []

  return (
    <form
      onSubmit={(e) => {
        void form.handleSubmit(onSubmit)(e)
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
                <Input
                  {...form.register(`legalNames.${index}.value`)}
                  placeholder="Legal entity name"
                />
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
                <Input
                  {...form.register(`dbaNames.${index}.value`)}
                  placeholder="Doing-business-as name"
                />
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
                  <FieldLabel htmlFor="org-tax-id">Tax ID (EIN)</FieldLabel>
                  <Input {...field} id="org-tax-id" />
                  {fieldState.error ? (
                    <FieldDescription className="text-destructive">
                      {fieldState.error.message}
                    </FieldDescription>
                  ) : null}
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
                    <SelectTrigger>
                      <SelectValue placeholder="Unset" />
                    </SelectTrigger>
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
                  <FieldLabel htmlFor="org-year-founded">Year founded</FieldLabel>
                  <Input
                    {...field}
                    id="org-year-founded"
                    inputMode="numeric"
                    placeholder="e.g. 2012"
                  />
                  {fieldState.error ? (
                    <FieldDescription className="text-destructive">
                      {fieldState.error.message}
                    </FieldDescription>
                  ) : null}
                </Field>
              )}
            />

            <Controller
              name="acquisitionDate"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="org-acquisition-date">Acquisition date</FieldLabel>
                  <Input {...field} id="org-acquisition-date" type="date" />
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
                  <FieldLabel htmlFor="org-hq-line1">Address line 1</FieldLabel>
                  <Input {...field} id="org-hq-line1" />
                </Field>
              )}
            />
            <Controller
              name="hqAddressLine2"
              control={form.control}
              render={({ field }) => (
                <Field className="sm:col-span-2">
                  <FieldLabel htmlFor="org-hq-line2">Address line 2</FieldLabel>
                  <Input {...field} id="org-hq-line2" />
                </Field>
              )}
            />
            <Controller
              name="hqCity"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="org-hq-city">City</FieldLabel>
                  <Input {...field} id="org-hq-city" />
                </Field>
              )}
            />
            <Controller
              name="hqState"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="org-hq-state">State / region</FieldLabel>
                  <Input {...field} id="org-hq-state" />
                </Field>
              )}
            />
            <Controller
              name="hqPostalCode"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel htmlFor="org-hq-postal">Postal code</FieldLabel>
                  <Input {...field} id="org-hq-postal" />
                </Field>
              )}
            />
            <Controller
              name="hqCountry"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel htmlFor="org-hq-country">Country</FieldLabel>
                  <Input {...field} id="org-hq-country" maxLength={2} />
                  {fieldState.error ? (
                    <FieldDescription className="text-destructive">
                      {fieldState.error.message}
                    </FieldDescription>
                  ) : null}
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend>Contacts</FieldLegend>
        <FieldDescription>
          Owner and day-to-day contacts. Create contacts before assigning them here.
        </FieldDescription>
        <FieldGroup className="gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="ownerContactSlug"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Owner / principal contact</FieldLabel>
                  <Select
                    value={field.value && field.value.length > 0 ? field.value : UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Unset" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>Unset</SelectItem>
                      {contacts.map((c) => (
                        <SelectItem key={c.slug} value={c.slug}>
                          {c.name}
                          {c.title ? ` — ${c.title}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </Field>
              )}
            />

            <Controller
              name="primaryContactSlug"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Primary contact</FieldLabel>
                  <Select
                    value={field.value && field.value.length > 0 ? field.value : UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Unset" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>Unset</SelectItem>
                      {contacts.map((c) => (
                        <SelectItem key={c.slug} value={c.slug}>
                          {c.name}
                          {c.title ? ` — ${c.title}` : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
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
                <FieldLabel htmlFor="org-notes">Operational notes</FieldLabel>
                <Textarea {...field} id="org-notes" rows={4} />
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
