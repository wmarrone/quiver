import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import {
  OwnerPracticePicker,
  usePracticeOwnerAvailability,
} from '@/components/operational/OwnerPracticePicker'
import {
  LocationOperatingUnitField,
  locationUnitSubmitBlockMessage,
  readLocationUnitListStatus,
  readLocationUnitSessionStatus,
} from '@/components/locations/LocationOperatingUnitField'
import { useUploadStagedDocuments } from '@/hooks/useDocuments'
import { useLocationTagsList } from '@/hooks/useLocationTags'
import { useCreateLocationMutation, useUpdateLocationMutation } from '@/hooks/useLocations'
import { useOperatingUnitsList } from '@/hooks/useOperatingUnits'
import { useSessionQuery } from '@/hooks/useSession'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  ClinicTypeKey,
  LocationHoursEntry,
  LocationResponse,
  LocationTenureKey,
  LocationType,
  OperatingScheduleKey,
  OperationalStatusKey,
  PhoneTypeKey,
  UsTimeZoneId,
} from '@quiver/types'
import {
  CLINIC_TYPES,
  DAYS_OF_WEEK,
  LOCATION_TENURES,
  OPERATING_SCHEDULES,
  OPERATIONAL_STATUSES,
  PHONE_TYPES,
  US_STATES,
  US_TIME_ZONES,
  formatEin,
  formatUsPhone,
  isClinicTypeKey,
  isLocationTenureKey,
  isOperatingScheduleKey,
  isOperationalStatusKey,
  isPhoneTypeKey,
  isUsTimeZoneId,
  locationFormSchema,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Checkbox } from '@quiver/core-ui/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { FieldInput, FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@quiver/core-ui/components/ui/radio-group'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Controller, useFieldArray, useForm, useWatch, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useCallback, useEffect, useMemo, useState } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

/** RHF field state (strings); schema output is normalized (nulls / E.164 / etc.). */
type LocationFormInput = z.input<typeof locationFormSchema>
type LocationFormOutput = z.output<typeof locationFormSchema>

const UNSET = '__unset__'

function isUsCountry(country: string | undefined): boolean {
  return (country ?? 'US').trim().toUpperCase() === 'US'
}

function emptyHours(): NonNullable<LocationFormInput['hours']> {
  return DAYS_OF_WEEK.map((d) => ({
    dayOfWeek: d.code,
    opensAt: '09:00',
    closesAt: '17:00',
    isClosed: d.code === 0 || d.code === 6,
  }))
}

function emptyDefaults(ownerPracticeSlug = ''): LocationFormInput {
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
    phoneExt: '',
    phoneType: '',
    email: '',
    openedOn: '',
    clinicType: '',
    fax: '',
    website: '',
    taxId: '',
    squareFootage: '',
    treatmentRoomCount: '',
    internalCode: '',
    timeZone: '',
    tenure: '',
    hasMortgage: false,
    occupiedSince: '',
    operatingSchedule: '',
    operationalStatus: '',
    acquiredDate: '',
    ownerPracticeSlug: ownerPracticeSlug.trim(),
    operatingUnitSlug: '',
    tagSlugs: [],
    hours: emptyHours(),
  }
}

function hoursFromLocation(loc: LocationResponse): NonNullable<LocationFormInput['hours']> {
  const byDay = new Map<number, LocationHoursEntry[]>()
  for (const h of loc.hours) {
    const list = byDay.get(h.dayOfWeek) ?? []
    list.push(h)
    byDay.set(h.dayOfWeek, list)
  }
  const rows: NonNullable<LocationFormInput['hours']> = []
  for (const d of DAYS_OF_WEEK) {
    const existing = byDay.get(d.code)
    if (existing == null || existing.length === 0) {
      rows.push({
        dayOfWeek: d.code,
        opensAt: '09:00',
        closesAt: '17:00',
        isClosed: true,
      })
      continue
    }
    for (const h of existing) {
      rows.push({
        dayOfWeek: d.code,
        opensAt: h.opensAt ?? '09:00',
        closesAt: h.closesAt ?? '17:00',
        isClosed: h.isClosed,
      })
    }
  }
  return rows
}

/** A stored tinyint 1 is checked. null stays unchecked. */
export function mortgageChecked(value: boolean | number | null | undefined): boolean {
  return value === true || value === 1
}

function fromLocation(loc: LocationResponse): LocationFormInput {
  return {
    name: loc.name,
    type: loc.type,
    addressLine1: loc.addressLine1 ?? '',
    addressLine2: loc.addressLine2 ?? '',
    city: loc.city ?? '',
    state: loc.state ?? '',
    postalCode: loc.postalCode ?? '',
    country: loc.country,
    phone: formatUsPhone(loc.phone),
    phoneExt: loc.phoneExt ?? '',
    phoneType: loc.phoneType ?? '',
    email: loc.email ?? '',
    openedOn: loc.openedOn ?? '',
    clinicType: loc.clinicType ?? '',
    fax: formatUsPhone(loc.fax),
    website: loc.website ?? '',
    taxId: formatEin(loc.taxId),
    squareFootage: loc.squareFootage != null ? String(loc.squareFootage) : '',
    treatmentRoomCount: loc.treatmentRoomCount != null ? String(loc.treatmentRoomCount) : '',
    internalCode: loc.internalCode ?? '',
    timeZone: loc.timeZone ?? '',
    tenure: loc.tenure ?? '',
    hasMortgage: mortgageChecked(loc.hasMortgage),
    occupiedSince: loc.occupiedSince ?? '',
    operatingSchedule: loc.operatingSchedule ?? '',
    operationalStatus: loc.operationalStatus ?? '',
    acquiredDate: loc.acquiredDate ?? '',
    ownerPracticeSlug: loc.ownerOrgSlug ?? '',
    operatingUnitSlug: loc.operatingUnitSlug ?? '',
    tagSlugs: [...(loc.tagSlugs ?? [])],
    hours: hoursFromLocation(loc),
  }
}

export type LocationFormVariant = 'admin' | 'facilities'

type LocationFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** When set, dialog edits this location; otherwise creates a new one. */
  location?: LocationResponse | null
  /**
   * `admin` — practice-admin form (hours, opened-on, time zone).
   * `facilities` — IWMS portfolio lens; omits scheduling fields on submit.
   */
  variant?: LocationFormVariant
  /** Prefill owning practice when creating from a practice detail page. */
  initialOwnerPracticeSlug?: string
}

function trimOrNull(s: string | null | undefined): string | null | undefined {
  if (s === undefined) {
    return undefined
  }
  if (s === null) {
    return null
  }
  const t = s.trim()
  return t.length === 0 ? null : t
}

function asInputValue(value: unknown): string {
  if (value == null) return ''
  return typeof value === 'string' ? value : String(value)
}

function optionalEnumOrNull<T extends string>(
  value: string | undefined,
  guard: (v: string) => v is T,
): T | null {
  if (value == null || value.trim() === '') return null
  return guard(value) ? value : null
}

function optionalNonNegInt(s: string | undefined): number | null {
  if (s == null || s.trim() === '') return null
  const n = Number(s)
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n)) return null
  return n
}

export function LocationForm({
  open,
  onOpenChange,
  location,
  variant = 'admin',
  initialOwnerPracticeSlug,
}: LocationFormProps) {
  const createMut = useCreateLocationMutation()
  const updateMut = useUpdateLocationMutation()
  const uploadStaged = useUploadStagedDocuments()
  const unitsQuery = useOperatingUnitsList({})
  const sessionQuery = useSessionQuery()
  const tagsQuery = useLocationTagsList({})
  const isEdit = location != null
  const isFacilities = variant === 'facilities'
  const ownerAvail = usePracticeOwnerAvailability(false)
  const blockCreate = !isEdit && ownerAvail.noAttachableOwner
  const [staged, setStaged] = useState<StagedDocument[]>([])
  const [uploadingDocs, setUploadingDocs] = useState(false)
  const [queuedVisitDates, setQueuedVisitDates] = useState(false)

  const form = useForm<LocationFormInput, unknown, LocationFormOutput>({
    resolver: zodResolver(locationFormSchema) as Resolver<
      LocationFormInput,
      unknown,
      LocationFormOutput
    >,
    defaultValues: emptyDefaults(),
  })

  const {
    fields: hourFields,
    append,
    remove,
    replace,
  } = useFieldArray({
    control: form.control,
    name: 'hours',
  })

  const hoursWatch = useWatch({ control: form.control, name: 'hours' })

  const hoursByDay = useMemo(() => {
    const map = new Map<number, { fieldIndex: number; isClosed: boolean }[]>()
    ;(hoursWatch ?? []).forEach((h, fieldIndex) => {
      const list = map.get(h.dayOfWeek) ?? []
      list.push({ fieldIndex, isClosed: h.isClosed })
      map.set(h.dayOfWeek, list)
    })
    return map
  }, [hoursWatch])

  function setDayClosed(dayOfWeek: number, closed: boolean) {
    const current = form.getValues('hours') ?? []
    const without = current.filter((h) => h.dayOfWeek !== dayOfWeek)
    if (closed) {
      replace(
        [
          ...without,
          {
            dayOfWeek,
            opensAt: '09:00',
            closesAt: '17:00',
            isClosed: true,
          },
        ].sort((a, b) => a.dayOfWeek - b.dayOfWeek),
      )
      return
    }
    replace(
      [
        ...without,
        {
          dayOfWeek,
          opensAt: '09:00',
          closesAt: '17:00',
          isClosed: false,
        },
      ].sort((a, b) => a.dayOfWeek - b.dayOfWeek),
    )
  }

  function addInterval(dayOfWeek: number) {
    const dayRows = (form.getValues('hours') ?? []).filter((h) => h.dayOfWeek === dayOfWeek)
    if (dayRows.length >= 3 || dayRows.some((h) => h.isClosed)) return
    append({
      dayOfWeek,
      opensAt: '13:00',
      closesAt: '17:00',
      isClosed: false,
    })
  }

  function removeInterval(fieldIndex: number, dayOfWeek: number) {
    const dayRows = (form.getValues('hours') ?? []).filter((h) => h.dayOfWeek === dayOfWeek)
    if (dayRows.length <= 1) {
      setDayClosed(dayOfWeek, true)
      return
    }
    remove(fieldIndex)
  }

  const tenureValue = useWatch({ control: form.control, name: 'tenure' })
  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' })
  const tagSlugsWatch = useWatch({ control: form.control, name: 'tagSlugs' })
  const country = useWatch({ control: form.control, name: 'country' })
  const isUs = isUsCountry(country)
  const isOwned = tenureValue === 'owned'

  const practiceSlugForGrouping = isEdit
    ? (location?.ownerOrgSlug ?? '')
    : (ownerPracticeSlug?.trim() ?? '')

  const operatingUnitsForPractice = useMemo(() => {
    const list = unitsQuery.data ?? []
    const filtered = list.filter(
      (u) =>
        u.kind !== 'group' &&
        (practiceSlugForGrouping.length === 0 || u.ownerOrgSlug === practiceSlugForGrouping),
    )
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
  }, [unitsQuery.data, practiceSlugForGrouping])

  const tagsForPractice = useMemo(() => {
    const list = tagsQuery.data ?? []
    const filtered =
      practiceSlugForGrouping.length > 0
        ? list.filter((t) => t.ownerOrgSlug === practiceSlugForGrouping)
        : list
    return [...filtered].sort((a, b) => a.name.localeCompare(b.name))
  }, [tagsQuery.data, practiceSlugForGrouping])

  useEffect(() => {
    if (open) {
      form.reset(
        location != null ? fromLocation(location) : emptyDefaults(initialOwnerPracticeSlug ?? ''),
      )
      setStaged([])
      setQueuedVisitDates(false)
    }
  }, [open, location, form, initialOwnerPracticeSlug])

  useEffect(() => {
    if (!isOwned) {
      form.setValue('hasMortgage', false)
    }
  }, [isOwned, form])

  useEffect(() => {
    if (isEdit) return
    const ou = form.getValues('operatingUnitSlug')
    if (ou != null && ou.length > 0 && !operatingUnitsForPractice.some((u) => u.slug === ou)) {
      form.setValue('operatingUnitSlug', '')
    }
    const tags = form.getValues('tagSlugs') ?? []
    const allowed = new Set(tagsForPractice.map((t) => t.slug))
    const next = tags.filter((s) => allowed.has(s))
    if (next.length !== tags.length) {
      form.setValue('tagSlugs', next)
    }
  }, [isEdit, operatingUnitsForPractice, tagsForPractice, form])

  const sessionStatus = readLocationUnitSessionStatus(sessionQuery)
  const unitsStatus = readLocationUnitListStatus(unitsQuery)
  const scopeKind = sessionQuery.data?.principal?.nonclinicalScopeKind

  const onOwnerPracticeChange = useCallback(
    ({ practiceSlug }: { practiceSlug: string | null; networkWide: boolean }) => {
      form.setValue(
        'ownerPracticeSlug',
        practiceSlug != null && practiceSlug.length > 0 ? practiceSlug : '',
        { shouldDirty: true, shouldValidate: true },
      )
    },
    [form],
  )

  async function onSubmit(values: LocationFormOutput) {
    const unitBlock = locationUnitSubmitBlockMessage({
      sessionStatus,
      scopeKind,
      unitsStatus,
      slug: values.operatingUnitSlug,
      grantedSlugs: operatingUnitsForPractice.map((unit) => unit.slug),
      practiceSelected: practiceSlugForGrouping.length > 0,
    })
    if (unitBlock != null) {
      form.setError(
        'operatingUnitSlug',
        { type: 'manual', message: unitBlock },
        { shouldFocus: true },
      )
      return
    }
    form.clearErrors('operatingUnitSlug')
    if (!isEdit) {
      const ownerSlug = values.ownerPracticeSlug?.trim() ?? ''
      if (ownerSlug.length === 0) {
        form.setError('ownerPracticeSlug', {
          type: 'manual',
          message: 'Select the practice that owns this location.',
        })
        toast.error('Select the practice that owns this location.')
        return
      }
    }

    const hoursPayload: LocationHoursEntry[] = (values.hours ?? emptyHours()).map((h) => ({
      dayOfWeek: h.dayOfWeek,
      opensAt: h.isClosed ? null : h.opensAt || null,
      closesAt: h.isClosed ? null : h.closesAt || null,
      isClosed: h.isClosed,
    }))

    const bodyBase = {
      name: values.name,
      type: values.type as LocationType,
      addressLine1: values.addressLine1 ?? null,
      addressLine2: values.addressLine2 ?? null,
      city: values.city ?? null,
      state: values.state ?? null,
      postalCode: values.postalCode ?? null,
      country: values.country,
      phone: values.phone ?? null,
      phoneExt: values.phoneExt ?? null,
      phoneType:
        values.phoneType != null && values.phoneType !== '' && isPhoneTypeKey(values.phoneType)
          ? (values.phoneType as PhoneTypeKey)
          : null,
      email: values.email ?? null,
      clinicType: optionalEnumOrNull(values.clinicType, isClinicTypeKey) as ClinicTypeKey | null,
      fax: values.fax ?? null,
      website: values.website ?? null,
      taxId: values.taxId ?? null,
      squareFootage: optionalNonNegInt(values.squareFootage),
      treatmentRoomCount: optionalNonNegInt(values.treatmentRoomCount),
      internalCode: values.internalCode ?? null,
      tenure: optionalEnumOrNull(values.tenure, isLocationTenureKey) as LocationTenureKey | null,
      hasMortgage: values.tenure === 'owned' ? values.hasMortgage === true : null,
      occupiedSince: trimOrNull(values.occupiedSince),
      operatingSchedule: optionalEnumOrNull(
        values.operatingSchedule,
        isOperatingScheduleKey,
      ) as OperatingScheduleKey | null,
      operationalStatus: optionalEnumOrNull(
        values.operationalStatus,
        isOperationalStatusKey,
      ) as OperationalStatusKey | null,
      acquiredDate: trimOrNull(values.acquiredDate),
      operatingUnitSlug:
        values.operatingUnitSlug != null && values.operatingUnitSlug.trim().length > 0
          ? values.operatingUnitSlug.trim()
          : null,
      tagSlugs: values.tagSlugs ?? [],
      // Facilities lens does not edit scheduling fields; omit so PATCH leaves them unchanged
      // and CREATE does not invent default hours/opened-on/time-zone.
      ...(isFacilities
        ? {}
        : {
            openedOn: trimOrNull(values.openedOn),
            timeZone: optionalEnumOrNull(values.timeZone, isUsTimeZoneId) as UsTimeZoneId | null,
            hours: hoursPayload,
          }),
    }
    try {
      if (isEdit) {
        const updated = await updateMut.mutateAsync({
          slug: location!.slug,
          body: bodyBase,
        })
        toast.success('Location updated.')
        if (updated.backgroundWork != null) {
          setQueuedVisitDates(true)
        } else {
          onOpenChange(false)
        }
      } else {
        const ownerSlug = values.ownerPracticeSlug!.trim()
        const created = await createMut.mutateAsync({
          ...bodyBase,
          ownerPracticeSlug: ownerSlug,
        })
        if (staged.length > 0) {
          setUploadingDocs(true)
          try {
            const { failures } = await uploadStaged('location', created.slug, staged)
            if (failures > 0) {
              toast.warning(
                `Location saved, but ${failures} document(s) failed to upload. Re-add them via Docs.`,
              )
            } else {
              toast.success('Location created.')
            }
          } finally {
            setUploadingDocs(false)
          }
        } else {
          toast.success('Location created.')
        }
        onOpenChange(false)
      }
    } catch {
      toast.error(isEdit ? 'Could not update location.' : 'Could not create location.')
    }
  }

  const pending = createMut.isPending || updateMut.isPending || uploadingDocs

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-5xl sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>{isEdit ? 'Edit location' : 'Add location'}</DialogTitle>
          <DialogDescription>
            {isFacilities
              ? 'Physical location for facilities, leases, and equipment. Scheduling fields are managed by the practice.'
              : 'Physical locations and virtual service areas can be assigned to users.'}
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="scrollbar-gutter-stable max-h-[70vh] overflow-y-auto px-2 py-3">
            {!isEdit ? (
              <OwnerPracticePicker
                value={ownerPracticeSlug || undefined}
                allowNetworkWide={false}
                label="Practice"
                disabled={pending}
                onChange={onOwnerPracticeChange}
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
                        value={asInputValue(field.value)}
                        autoComplete="organization"
                      />
                      <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                    </Field>
                  )}
                />

                <div className="grid gap-4">
                  <Controller
                    name="addressLine1"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Address line 1</FieldLabel>
                        <FieldInput
                          {...field}
                          value={asInputValue(field.value)}
                          placeholder="123 Main St"
                          autoComplete="address-line1"
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="addressLine2"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Address line 2</FieldLabel>
                        <FieldInput
                          {...field}
                          value={asInputValue(field.value)}
                          placeholder="Suite 100"
                          autoComplete="address-line2"
                        />
                      </Field>
                    )}
                  />
                  <div className="grid grid-cols-2 gap-4">
                    <Controller
                      name="city"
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
                      name="state"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel>State / region</FieldLabel>
                          {isUs ? (
                            <Select
                              value={field.value && field.value.length > 0 ? field.value : UNSET}
                              onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                            >
                              <FieldSelectTrigger className="w-full">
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
                  </div>
                  <div className="grid grid-cols-2 gap-4">
                    <Controller
                      name="postalCode"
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
                      name="country"
                      control={form.control}
                      render={({ field }) => (
                        <Field>
                          <FieldLabel>Country</FieldLabel>
                          <FieldInput
                            {...field}
                            value={asInputValue(field.value)}
                            placeholder="US"
                            maxLength={2}
                            autoComplete="country"
                          />
                        </Field>
                      )}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <Controller
                      name="phone"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel>Phone</FieldLabel>
                          <FieldInput
                            {...field}
                            value={asInputValue(field.value)}
                            type="tel"
                            autoComplete="tel"
                          />
                          <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                        </Field>
                      )}
                    />
                    <Controller
                      name="phoneExt"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel>Ext</FieldLabel>
                          <FieldInput
                            {...field}
                            value={asInputValue(field.value)}
                            inputMode="numeric"
                            maxLength={10}
                            placeholder="Optional"
                            autoComplete="tel-extension"
                          />
                          <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                        </Field>
                      )}
                    />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Controller
                      name="phoneType"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel>Phone type</FieldLabel>
                          <Select
                            value={field.value && field.value.length > 0 ? field.value : UNSET}
                            onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                          >
                            <FieldSelectTrigger className="w-full">
                              <SelectValue placeholder="None" />
                            </FieldSelectTrigger>
                            <SelectContent>
                              <SelectItem value={UNSET}>None</SelectItem>
                              {PHONE_TYPES.map((t) => (
                                <SelectItem key={t.key} value={t.key}>
                                  {t.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                          <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                        </Field>
                      )}
                    />
                    <Controller
                      name="email"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <Field data-invalid={fieldState.invalid}>
                          <FieldLabel>Email</FieldLabel>
                          <FieldInput
                            {...field}
                            value={asInputValue(field.value)}
                            type="email"
                            autoComplete="email"
                          />
                          <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                        </Field>
                      )}
                    />
                  </div>
                  <Controller
                    name="fax"
                    control={form.control}
                    render={({ field, fieldState }) => (
                      <Field data-invalid={fieldState.invalid}>
                        <FieldLabel>Fax</FieldLabel>
                        <FieldInput
                          {...field}
                          value={asInputValue(field.value)}
                          type="tel"
                          autoComplete="tel"
                        />
                        <FieldError errors={fieldState.error ? [fieldState.error] : []} />
                      </Field>
                    )}
                  />
                </div>

                {!isFacilities ? (
                  <Controller
                    name="openedOn"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-opened-on">Opened on</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-opened-on"
                          type="date"
                        />
                        <FieldDescription>
                          Optional. Used for provider-hours history. When unset, the first scheduled
                          appointment month is used.
                        </FieldDescription>
                      </Field>
                    )}
                  />
                ) : null}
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

                <div className="grid gap-4 sm:grid-cols-2">
                  <Controller
                    name="clinicType"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Clinic type</FieldLabel>
                        <Select
                          value={field.value && field.value.length > 0 ? field.value : UNSET}
                          onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                        >
                          <FieldSelectTrigger className="w-full">
                            <SelectValue placeholder="None" />
                          </FieldSelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNSET}>None</SelectItem>
                            {CLINIC_TYPES.map((t) => (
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
                    name="operationalStatus"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Operational status</FieldLabel>
                        <Select
                          value={field.value && field.value.length > 0 ? field.value : UNSET}
                          onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                        >
                          <FieldSelectTrigger className="w-full">
                            <SelectValue placeholder="None" />
                          </FieldSelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNSET}>None</SelectItem>
                            {OPERATIONAL_STATUSES.map((t) => (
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
                    name="operatingSchedule"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Operating schedule</FieldLabel>
                        <Select
                          value={field.value && field.value.length > 0 ? field.value : UNSET}
                          onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                        >
                          <FieldSelectTrigger className="w-full">
                            <SelectValue placeholder="None" />
                          </FieldSelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNSET}>None</SelectItem>
                            {OPERATING_SCHEDULES.map((t) => (
                              <SelectItem key={t.key} value={t.key}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                  />
                  {!isFacilities ? (
                    <Controller
                      name="timeZone"
                      control={form.control}
                      render={({ field }) => (
                        <Field>
                          <FieldLabel>Time zone</FieldLabel>
                          <Select
                            value={field.value && field.value.length > 0 ? field.value : UNSET}
                            onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                          >
                            <FieldSelectTrigger className="w-full">
                              <SelectValue placeholder="None" />
                            </FieldSelectTrigger>
                            <SelectContent>
                              <SelectItem value={UNSET}>None</SelectItem>
                              {US_TIME_ZONES.map((t) => (
                                <SelectItem key={t.id} value={t.id}>
                                  {t.label}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </Field>
                      )}
                    />
                  ) : null}
                  <Controller
                    name="tenure"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel>Tenure</FieldLabel>
                        <Select
                          value={field.value && field.value.length > 0 ? field.value : UNSET}
                          onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                        >
                          <FieldSelectTrigger className="w-full">
                            <SelectValue placeholder="None" />
                          </FieldSelectTrigger>
                          <SelectContent>
                            <SelectItem value={UNSET}>None</SelectItem>
                            {LOCATION_TENURES.map((t) => (
                              <SelectItem key={t.key} value={t.key}>
                                {t.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </Field>
                    )}
                  />
                  <LocationOperatingUnitField
                    control={form.control}
                    disabled={pending || practiceSlugForGrouping.length === 0}
                    sessionStatus={sessionStatus}
                    scopeKind={scopeKind}
                    unitsStatus={unitsStatus}
                    practiceSelected={practiceSlugForGrouping.length > 0}
                    units={operatingUnitsForPractice.map((unit) => ({
                      slug: unit.slug,
                      name: unit.name,
                    }))}
                  />
                  <Field orientation="horizontal" className="items-center pt-6">
                    <Controller
                      name="hasMortgage"
                      control={form.control}
                      render={({ field }) => (
                        <Checkbox
                          id="loc-has-mortgage"
                          checked={field.value === true}
                          disabled={!isOwned}
                          onCheckedChange={(c) => field.onChange(c === true)}
                        />
                      )}
                    />
                    <FieldLabel htmlFor="loc-has-mortgage" className="font-normal">
                      Has mortgage
                    </FieldLabel>
                  </Field>
                </div>

                <Field>
                  <FieldLabel>Location tags</FieldLabel>
                  <FieldDescription>
                    Overlapping labels (region, market, pilot). Used for filters only — not a
                    reconciling rollup.
                  </FieldDescription>
                  {tagsForPractice.length === 0 ? (
                    <p className="text-muted-foreground mt-2 text-sm">
                      {practiceSlugForGrouping.length === 0
                        ? 'Select a practice to assign tags.'
                        : 'No tags defined for this practice yet.'}
                    </p>
                  ) : (
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      {tagsForPractice.map((tag) => {
                        const checked = (tagSlugsWatch ?? []).includes(tag.slug)
                        return (
                          <label
                            key={tag.slug}
                            className="flex items-center gap-2 text-sm font-normal"
                          >
                            <Checkbox
                              checked={checked}
                              disabled={pending}
                              onCheckedChange={(c) => {
                                const current = form.getValues('tagSlugs') ?? []
                                if (c === true) {
                                  if (!current.includes(tag.slug)) {
                                    form.setValue('tagSlugs', [...current, tag.slug], {
                                      shouldDirty: true,
                                    })
                                  }
                                } else {
                                  form.setValue(
                                    'tagSlugs',
                                    current.filter((s) => s !== tag.slug),
                                    { shouldDirty: true },
                                  )
                                }
                              }}
                            />
                            <span>{tag.name}</span>
                          </label>
                        )
                      })}
                    </div>
                  )}
                </Field>

                <div className="grid gap-3 sm:grid-cols-2">
                  <Controller
                    name="occupiedSince"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-occupied-since">Occupied since</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-occupied-since"
                          type="date"
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="acquiredDate"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-acquired-date">Acquired on</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-acquired-date"
                          type="date"
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="squareFootage"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-sqft">Square footage</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-sqft"
                          type="number"
                          min={0}
                          step={1}
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="treatmentRoomCount"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-rooms">Treatment rooms</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-rooms"
                          type="number"
                          min={0}
                          step={1}
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="internalCode"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-internal-code">Internal code</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-internal-code"
                        />
                      </Field>
                    )}
                  />
                  <Controller
                    name="taxId"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-tax-id">Location tax ID</FieldLabel>
                        <Input {...field} value={asInputValue(field.value)} id="loc-tax-id" />
                      </Field>
                    )}
                  />
                  <Controller
                    name="website"
                    control={form.control}
                    render={({ field }) => (
                      <Field>
                        <FieldLabel htmlFor="loc-website">Website</FieldLabel>
                        <Input
                          {...field}
                          value={asInputValue(field.value)}
                          id="loc-website"
                          type="url"
                          placeholder="https://"
                        />
                      </Field>
                    )}
                  />
                </div>

                {!isFacilities ? (
                  <Field>
                    <FieldLabel>Hours of operation</FieldLabel>
                    <FieldDescription>
                      Weekly schedule. Add up to three intervals per day for split shifts. Closed
                      days ignore open/close times.
                    </FieldDescription>
                    <div className="mt-2 space-y-3">
                      {DAYS_OF_WEEK.map((day) => {
                        const dayEntries = hoursByDay.get(day.code) ?? []
                        const isClosed =
                          dayEntries.length === 0 || dayEntries.every((e) => e.isClosed)
                        const openEntries = dayEntries.filter((e) => !e.isClosed)
                        return (
                          <div key={day.code} className="space-y-2 rounded-md border p-2">
                            <div className="flex flex-wrap items-center gap-3">
                              <span className="w-12 text-sm font-medium">{day.shortName}</span>
                              <label className="flex items-center gap-1.5 text-sm">
                                <Checkbox
                                  checked={isClosed}
                                  onCheckedChange={(c) => setDayClosed(day.code, c === true)}
                                />
                                Closed
                              </label>
                              {!isClosed && openEntries.length < 3 ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-7 px-2"
                                  onClick={() => addInterval(day.code)}
                                >
                                  Add interval
                                </Button>
                              ) : null}
                            </div>
                            {!isClosed
                              ? openEntries.map((entry) => {
                                  const index = entry.fieldIndex
                                  const field = hourFields[index]
                                  if (field == null) return null
                                  return (
                                    <div
                                      key={field.id}
                                      className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 pl-12"
                                    >
                                      <Controller
                                        name={`hours.${index}.opensAt`}
                                        control={form.control}
                                        render={({ field: f }) => (
                                          <Input
                                            {...f}
                                            type="time"
                                            aria-label={`${day.name} opens at`}
                                          />
                                        )}
                                      />
                                      <Controller
                                        name={`hours.${index}.closesAt`}
                                        control={form.control}
                                        render={({ field: f }) => (
                                          <Input
                                            {...f}
                                            type="time"
                                            aria-label={`${day.name} closes at`}
                                          />
                                        )}
                                      />
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="sm"
                                        className="h-8 px-2"
                                        onClick={() => removeInterval(index, day.code)}
                                      >
                                        Remove
                                      </Button>
                                    </div>
                                  )
                                })
                              : null}
                          </div>
                        )
                      })}
                    </div>
                  </Field>
                ) : null}
                {!isEdit ? (
                  <DocumentsStager
                    value={staged}
                    onChange={setStaged}
                    disabled={pending}
                    defaultDocumentType="other"
                  />
                ) : null}
              </>
            )}
          </FieldGroup>
          {queuedVisitDates ? (
            <p className="text-sm">
              Visit dates for this location are queued and will update on the next background pass.
            </p>
          ) : null}
          <DialogFooter className="gap-2 sm:gap-0">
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
                {uploadingDocs
                  ? 'Uploading documents…'
                  : pending
                    ? isEdit
                      ? PENDING_ACTION.save
                      : PENDING_ACTION.create
                    : isEdit
                      ? 'Save changes'
                      : 'Create location'}
              </Button>
            )}
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
