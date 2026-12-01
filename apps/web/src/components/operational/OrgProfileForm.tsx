import { ContactSelect } from '@/components/operational/ContactSelect'
import type { AssignableSource } from '@/hooks/useAssignableMasterData'
import { contactLabel } from '@/components/operational/masterDataLabels'
import { useOrgProfile, useUpdateOrgProfileMutation } from '@/hooks/useOrgProfile'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  EntityStructureKey,
  OrgOperationalProfileResponse,
  PatchOrgOperationalProfileRequest,
} from '@quiver/types'
import {
  ENTITY_STRUCTURES,
  US_STATES,
  formatEin,
  isEntityStructureKey,
  orgProfileFormSchema,
} from '@quiver/types'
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
import { Controller, useFieldArray, useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect, useMemo } from 'react'
import type { z } from 'zod'

type OrgProfileFormInput = z.input<typeof orgProfileFormSchema>
type OrgProfileFormOutput = z.output<typeof orgProfileFormSchema>

const UNSET = '__unset__'

function isUsCountry(country: string | undefined): boolean {
  return (country ?? 'US').trim().toUpperCase() === 'US'
}

function namesToRows(names: string[]): { value: string }[] {
  if (names.length === 0) {
    return [{ value: '' }]
  }
  return names.map((value) => ({ value }))
}

function rowsToNames(rows: { value: string }[]): string[] {
  return rows.map((r) => r.value.trim()).filter((v) => v.length > 0)
}

function trimOrNull(s: string | null | undefined): string | null {
  const t = (s ?? '').trim()
  return t.length === 0 ? null : t
}

function asInputValue(value: unknown): string {
  if (value == null) return ''
  return typeof value === 'string' ? value : String(value)
}

function fromProfile(profile: OrgOperationalProfileResponse): OrgProfileFormInput {
  return {
    legalNames: namesToRows(profile.legalNames),
    dbaNames: namesToRows(profile.dbaNames),
    taxId: formatEin(profile.taxId),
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

function emptyDefaults(): OrgProfileFormInput {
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
  const profile = profileQuery.data
  const updateMut = useUpdateOrgProfileMutation(ownerPracticeSlug)
  const contactSource = useMemo(
    (): AssignableSource =>
      ownerPracticeSlug != null && ownerPracticeSlug.length > 0
        ? { kind: 'profile', ownerPracticeSlug }
        : { kind: 'profile' },
    [ownerPracticeSlug],
  )

  const form = useForm<OrgProfileFormInput, unknown, OrgProfileFormOutput>({
    resolver: zodResolver(orgProfileFormSchema) as Resolver<
      OrgProfileFormInput,
      unknown,
      OrgProfileFormOutput
    >,
    defaultValues: emptyDefaults(),
  })

  const legalNamesArray = useFieldArray({ control: form.control, name: 'legalNames' })
  const dbaNamesArray = useFieldArray({ control: form.control, name: 'dbaNames' })
  const hqCountry = useWatch({ control: form.control, name: 'hqCountry' })
  const isUs = isUsCountry(hqCountry)

  useEffect(() => {
    if (profileQuery.data != null) {
      form.reset(fromProfile(profileQuery.data))
    }
  }, [profileQuery.data, form])

  async function onSubmit(values: OrgProfileFormOutput) {
    const yearRaw = values.yearFounded == null ? '' : String(values.yearFounded).trim()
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
      taxId: values.taxId ?? null,
      entityStructure,
      yearFounded,
      hqAddressLine1: values.hqAddressLine1 ?? null,
      hqAddressLine2: values.hqAddressLine2 ?? null,
      hqCity: values.hqCity ?? null,
      hqState: values.hqState ?? null,
      hqPostalCode: values.hqPostalCode ?? null,
      hqCountry: values.hqCountry,
      acquisitionDate: trimOrNull(values.acquisitionDate),
      notes: values.notes ?? null,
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
        <FieldGroup>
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
                  <FieldInput {...field} value={asInputValue(field.value)} />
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
                      <SelectValue placeholder="None" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>None</SelectItem>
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
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    inputMode="numeric"
                    placeholder="e.g. 2012"
                  />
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
                  <FieldInput {...field} value={asInputValue(field.value)} type="date" />
                </Field>
              )}
            />
          </div>
        </FieldGroup>
      </FieldSet>

      <FieldSet>
        <FieldLegend>Headquarters</FieldLegend>
        <FieldDescription>Primary business address for the practice.</FieldDescription>
        <FieldGroup>
          <div className="grid gap-4 sm:grid-cols-2">
            <Controller
              name="hqAddressLine1"
              control={form.control}
              render={({ field }) => (
                <Field className="sm:col-span-2">
                  <FieldLabel>Address line 1</FieldLabel>
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    autoComplete="address-line1"
                  />
                </Field>
              )}
            />
            <Controller
              name="hqAddressLine2"
              control={form.control}
              render={({ field }) => (
                <Field className="sm:col-span-2">
                  <FieldLabel>Address line 2</FieldLabel>
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    autoComplete="address-line2"
                  />
                </Field>
              )}
            />
            <Controller
              name="hqCity"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>City</FieldLabel>
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    autoComplete="address-level2"
                  />
                </Field>
              )}
            />
            <Controller
              name="hqState"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>State / region</FieldLabel>
                  {isUs ? (
                    <Select
                      value={field.value && field.value.length > 0 ? field.value : UNSET}
                      onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                    >
                      <FieldSelectTrigger>
                        <SelectValue placeholder="Select state" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNSET}>None</SelectItem>
                        {US_STATES.map((s) => (
                          <SelectItem key={s.code} value={s.code}>
                            {s.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <FieldInput
                      {...field}
                      value={asInputValue(field.value)}
                      autoComplete="address-level1"
                    />
                  )}
                  <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                </Field>
              )}
            />
            <Controller
              name="hqPostalCode"
              control={form.control}
              render={({ field }) => (
                <Field>
                  <FieldLabel>Postal code</FieldLabel>
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    autoComplete="postal-code"
                  />
                </Field>
              )}
            />
            <Controller
              name="hqCountry"
              control={form.control}
              render={({ field, fieldState }) => (
                <Field data-invalid={fieldState.invalid}>
                  <FieldLabel>Country</FieldLabel>
                  <FieldInput
                    {...field}
                    value={asInputValue(field.value)}
                    maxLength={2}
                    autoComplete="country"
                  />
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
        <FieldGroup>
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
                        currentLabel={
                          profile != null && field.value === profile.ownerContactSlug
                            ? contactLabel(profile.ownerContactName, profile.ownerContactTitle)
                            : undefined
                        }
                        source={contactSource}
                        placeholder="None"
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
                        currentLabel={
                          profile != null && field.value === profile.primaryContactSlug
                            ? contactLabel(profile.primaryContactName, profile.primaryContactTitle)
                            : undefined
                        }
                        source={contactSource}
                        placeholder="None"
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
        <FieldGroup>
          <Controller
            name="notes"
            control={form.control}
            render={({ field }) => (
              <Field>
                <FieldLabel>Operational notes</FieldLabel>
                <FieldTextarea {...field} value={asInputValue(field.value)} rows={4} />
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
