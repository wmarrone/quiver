import { ContactSelect } from '@/components/operational/ContactSelect'
import { contactLabel } from '@/components/operational/masterDataLabels'
import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import {
  AppliesToPracticesPicker,
  isExplicitOwnerChosen,
  OwnerPracticePicker,
} from '@/components/operational/OwnerPracticePicker'
import { useLocationsList } from '@/hooks/useLocations'
import { useUploadStagedDocuments } from '@/hooks/useDocuments'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import {
  isOutsideOwnerList,
  recordOwnerChanged,
  recordOwnerSource,
  useAssignableMasterData,
} from '@/hooks/useAssignableMasterData'
import { useCreateOpsLicenseMutation, useUpdateOpsLicenseMutation } from '@/hooks/useOpsLicenses'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  CreateOpsLicenseRequest,
  LicenseStatusKey,
  LicenseTypeKey,
  OpsLicenseResponse,
  OpsScopeKey,
  PatchOpsLicenseRequest,
} from '@quiver/types'
import {
  LICENSE_STATUSES,
  LICENSE_TYPES,
  OPS_SCOPES,
  isLicenseStatusKey,
  isLicenseTypeKey,
  isOpsScopeKey,
  opsLicenseFormSchema,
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
} from '@quiver/core-ui/components/ui/field'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect, useMemo, useState } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type FormValues = z.infer<typeof opsLicenseFormSchema>

const UNSET = '__unset__'

type OpsLicenseFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  license: OpsLicenseResponse | null
  initialOwnerPracticeSlug?: string
  initialLocationSlug?: string
}

function emptyDefaults(prefill?: {
  ownerPracticeSlug?: string
  locationSlug?: string
}): FormValues {
  const locationSlug = prefill?.locationSlug?.trim() ?? ''
  const ownerPracticeSlug = prefill?.ownerPracticeSlug?.trim() ?? ''
  return {
    scope: locationSlug.length > 0 ? 'location' : 'practice',
    ownerPracticeSlug,
    locationSlug,
    licenseType: '',
    issuingAuthority: '',
    licenseNumber: '',
    issuedDate: '',
    expirationDate: '',
    renewalDate: '',
    status: '',
    contactSlug: '',
    portalUrl: '',
    notes: '',
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
  }
}

function fromLicense(l: OpsLicenseResponse): FormValues {
  return {
    scope: l.scope,
    ownerPracticeSlug: l.scope === 'network' ? '' : l.ownerOrgSlug,
    locationSlug: l.locationSlug ?? '',
    licenseType: l.licenseType ?? '',
    issuingAuthority: l.issuingAuthority ?? '',
    licenseNumber: l.licenseNumber,
    issuedDate: l.issuedDate ?? '',
    expirationDate: l.expirationDate ?? '',
    renewalDate: l.renewalDate ?? '',
    status: l.status ?? '',
    contactSlug: l.contactSlug ?? '',
    portalUrl: l.portalUrl ?? '',
    notes: l.notes ?? '',
    appliesToLocationSlugs: l.appliesToLocationSlugs,
    appliesToPracticeSlugs: l.appliesToPracticeSlugs,
  }
}

function parseOptionalString(raw: string | null | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function toCreateBody(values: FormValues): CreateOpsLicenseRequest | null {
  if (!isOpsScopeKey(values.scope) || !isLicenseTypeKey(values.licenseType)) return null
  const licenseNumber = values.licenseNumber.trim()
  if (licenseNumber.length === 0) return null

  const body: CreateOpsLicenseRequest = {
    scope: values.scope as OpsScopeKey,
    ownerPracticeSlug:
      values.scope === 'network' ? null : (parseOptionalString(values.ownerPracticeSlug) ?? null),
    licenseType: values.licenseType as LicenseTypeKey,
    licenseNumber,
    issuingAuthority: parseOptionalString(values.issuingAuthority),
    issuedDate: parseOptionalString(values.issuedDate),
    expirationDate: parseOptionalString(values.expirationDate),
    renewalDate: parseOptionalString(values.renewalDate),
    status: isLicenseStatusKey(values.status ?? '') ? (values.status as LicenseStatusKey) : null,
    contactSlug: parseOptionalString(values.contactSlug),
    portalUrl: parseOptionalString(values.portalUrl),
    notes: parseOptionalString(values.notes),
  }

  if (values.scope === 'location') {
    const loc = parseOptionalString(values.locationSlug)
    if (loc == null) return null
    body.locationSlug = loc
    body.appliesToLocationSlugs = []
    body.appliesToPracticeSlugs = []
  } else if (values.scope === 'network') {
    body.locationSlug = null
    body.appliesToLocationSlugs = []
    body.appliesToPracticeSlugs = values.appliesToPracticeSlugs
  } else {
    body.locationSlug = null
    body.appliesToLocationSlugs = values.appliesToLocationSlugs
    body.appliesToPracticeSlugs = []
  }

  return body
}

function toPatchBody(values: FormValues): PatchOpsLicenseRequest | null {
  const create = toCreateBody(values)
  if (create == null) return null
  return { ...create }
}

export function OpsLicenseForm({
  open,
  onOpenChange,
  license,
  initialOwnerPracticeSlug,
  initialLocationSlug,
}: OpsLicenseFormProps) {
  const createMut = useCreateOpsLicenseMutation()
  const updateMut = useUpdateOpsLicenseMutation()
  const uploadStaged = useUploadStagedDocuments()
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const scopePracticesQuery = useOpsScopePracticesQuery()
  const [staged, setStaged] = useState<StagedDocument[]>([])
  const [uploadingDocs, setUploadingDocs] = useState(false)

  const form = useForm<FormValues>({
    resolver: zodResolver(opsLicenseFormSchema),
    defaultValues: emptyDefaults({
      ownerPracticeSlug: initialOwnerPracticeSlug,
      locationSlug: initialLocationSlug,
    }),
  })

  const scope = useWatch({ control: form.control, name: 'scope' })
  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' }) ?? ''
  const appliesTo = useWatch({ control: form.control, name: 'appliesToLocationSlugs' }) ?? []
  const appliesToPractices =
    useWatch({ control: form.control, name: 'appliesToPracticeSlugs' }) ?? []

  const canOwnNetworkScope = scopePracticesQuery.data?.canOwnNetworkScope ?? false
  const networkWide = scope === 'network'
  const practiceSelected = ownerPracticeSlug.trim().length > 0

  const ownerSource = useMemo(
    () => recordOwnerSource(networkWide, ownerPracticeSlug, scopePracticesQuery.data?.practices),
    [networkWide, ownerPracticeSlug, scopePracticesQuery.data],
  )
  const ownerQuery = useAssignableMasterData(ownerSource)
  const contactSlugValue = useWatch({ control: form.control, name: 'contactSlug' })
  const contactOutsideOwner =
    recordOwnerChanged(license, networkWide, ownerPracticeSlug) &&
    isOutsideOwnerList(ownerQuery, 'contacts', contactSlugValue)

  const scopeOptions = useMemo(() => {
    if (networkWide) {
      return OPS_SCOPES.filter((s) => s.key === 'network')
    }
    if (practiceSelected) {
      return OPS_SCOPES.filter((s) => s.key === 'location' || s.key === 'practice')
    }
    return OPS_SCOPES.filter((s) => s.key !== 'network' || canOwnNetworkScope)
  }, [networkWide, practiceSelected, canOwnNetworkScope])

  const locations = useMemo(() => {
    const all = locationsQuery.data ?? []
    if (!practiceSelected) return all
    return all.filter((l) => l.ownerOrgSlug === ownerPracticeSlug)
  }, [locationsQuery.data, practiceSelected, ownerPracticeSlug])

  useEffect(() => {
    if (!open) return
    form.reset(
      license != null
        ? fromLicense(license)
        : emptyDefaults({
            ownerPracticeSlug: initialOwnerPracticeSlug,
            locationSlug: initialLocationSlug,
          }),
    )
    setStaged([])
  }, [open, license, form, initialOwnerPracticeSlug, initialLocationSlug])

  async function onSubmit(values: FormValues) {
    if (contactOutsideOwner) return
    try {
      if (license == null) {
        if (
          !isExplicitOwnerChosen({
            networkWide: values.scope === 'network',
            ownerPracticeSlug: values.ownerPracticeSlug,
          })
        ) {
          toast.error('Select a practice owner, or choose Network-wide.')
          return
        }
        const body = toCreateBody(values)
        if (body == null) {
          toast.error('Scope, license type, and license number are required.')
          return
        }
        const created = await createMut.mutateAsync(body)
        if (staged.length > 0) {
          setUploadingDocs(true)
          try {
            const { failures } = await uploadStaged('ops_license', created.slug, staged)
            if (failures > 0) {
              toast.warning(
                `License saved, but ${failures} document(s) failed to upload. Re-add them via Docs.`,
              )
            } else {
              toast.success('License created.')
            }
          } finally {
            setUploadingDocs(false)
          }
        } else {
          toast.success('License created.')
        }
      } else {
        const body = toPatchBody(values)
        if (body == null) {
          toast.error('Scope, license type, and license number are required.')
          return
        }
        await updateMut.mutateAsync({ slug: license.slug, body })
        toast.success('License updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(license == null ? 'Could not create license.' : 'Could not update license.')
    }
  }

  const pending = createMut.isPending || updateMut.isPending || uploadingDocs

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{license == null ? 'Add license' : 'Edit license'}</DialogTitle>
          <DialogDescription>
            Business and facility operating permits, registrations, and related licenses.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <OwnerPracticePicker
              value={networkWide ? null : ownerPracticeSlug || undefined}
              allowNetworkWide={canOwnNetworkScope}
              disabled={pending}
              onChange={({ practiceSlug, networkWide: nextNetwork }) => {
                if (nextNetwork) {
                  form.setValue('scope', 'network')
                  form.setValue('ownerPracticeSlug', '')
                  form.setValue('locationSlug', '')
                  form.setValue('appliesToLocationSlugs', [])
                  return
                }
                if (practiceSlug != null && practiceSlug.length > 0) {
                  if (form.getValues('scope') === 'network') {
                    form.setValue('scope', 'practice')
                  }
                  form.setValue('ownerPracticeSlug', practiceSlug)
                  form.setValue('appliesToPracticeSlugs', [])
                  form.setValue('locationSlug', '')
                  form.setValue('appliesToLocationSlugs', [])
                  return
                }
                form.setValue('ownerPracticeSlug', '')
              }}
            />

            {networkWide ? (
              <AppliesToPracticesPicker
                value={appliesToPractices}
                disabled={pending}
                onChange={(slugs) => form.setValue('appliesToPracticeSlugs', slugs)}
              />
            ) : null}

            <Field data-invalid={form.formState.errors.scope != null}>
              <FieldLabel>Scope</FieldLabel>
              <Controller
                control={form.control}
                name="scope"
                render={({ field }) => (
                  <Select value={field.value} disabled={networkWide} onValueChange={field.onChange}>
                    <FieldSelectTrigger>
                      <SelectValue placeholder="Scope" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {scopeOptions.map((s) => (
                        <SelectItem key={s.key} value={s.key}>
                          {s.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError
                errors={form.formState.errors.scope ? [form.formState.errors.scope] : []}
              />
            </Field>

            {networkWide ? null : scope === 'location' ? (
              <Field data-invalid={form.formState.errors.locationSlug != null}>
                <FieldLabel>Location</FieldLabel>
                <Controller
                  control={form.control}
                  name="locationSlug"
                  render={({ field }) => (
                    <Select
                      value={field.value || UNSET}
                      onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                    >
                      <FieldSelectTrigger>
                        <SelectValue placeholder="Select location" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNSET}>Select location</SelectItem>
                        {locations.map((l) => (
                          <SelectItem key={l.slug} value={l.slug}>
                            {l.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError
                  errors={
                    form.formState.errors.locationSlug ? [form.formState.errors.locationSlug] : []
                  }
                />
              </Field>
            ) : (
              <Field>
                <FieldLabel>Applies to locations (empty = all)</FieldLabel>
                <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3">
                  {locations.length === 0 ? (
                    <p className="text-muted-foreground text-sm">No locations available.</p>
                  ) : (
                    locations.map((l) => {
                      const checked = appliesTo.includes(l.slug)
                      return (
                        <div key={l.slug} className="flex items-center gap-2">
                          <Checkbox
                            id={`ol-loc-${l.slug}`}
                            checked={checked}
                            onCheckedChange={(v) => {
                              const next =
                                v === true
                                  ? [...appliesTo, l.slug]
                                  : appliesTo.filter((s) => s !== l.slug)
                              form.setValue('appliesToLocationSlugs', next)
                            }}
                          />
                          <Label htmlFor={`ol-loc-${l.slug}`} className="font-normal">
                            {l.name}
                          </Label>
                        </div>
                      )
                    })
                  )}
                </div>
              </Field>
            )}

            <Field data-invalid={form.formState.errors.licenseType != null}>
              <FieldLabel>License type</FieldLabel>
              <Controller
                control={form.control}
                name="licenseType"
                render={({ field }) => (
                  <Select
                    value={field.value || UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <FieldSelectTrigger>
                      <SelectValue placeholder="Type" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>Select type</SelectItem>
                      {LICENSE_TYPES.map((t) => (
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
              {license?.licenseTypeUnknown != null ? (
                <FieldDescription>{license.licenseTypeUnknown}</FieldDescription>
              ) : null}
            </Field>

            <Field data-invalid={form.formState.errors.licenseNumber != null}>
              <FieldLabel>License number</FieldLabel>
              <FieldInput {...form.register('licenseNumber')} />
              <FieldError
                errors={
                  form.formState.errors.licenseNumber ? [form.formState.errors.licenseNumber] : []
                }
              />
            </Field>

            <Field>
              <FieldLabel>Issuing authority</FieldLabel>
              <FieldInput {...form.register('issuingAuthority')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel>Issued date</FieldLabel>
                <FieldInput type="date" {...form.register('issuedDate')} />
              </Field>
              <Field>
                <FieldLabel>Expiration date</FieldLabel>
                <FieldInput type="date" {...form.register('expirationDate')} />
              </Field>
              <Field>
                <FieldLabel>Renewal date</FieldLabel>
                <FieldInput type="date" {...form.register('renewalDate')} />
              </Field>
            </div>

            <Field>
              <FieldLabel>Status</FieldLabel>
              <Controller
                control={form.control}
                name="status"
                render={({ field }) => (
                  <Select
                    value={field.value || UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <FieldSelectTrigger>
                      <SelectValue placeholder="Status" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>None</SelectItem>
                      {LICENSE_STATUSES.map((t) => (
                        <SelectItem key={t.key} value={t.key}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>

            <Field data-invalid={contactOutsideOwner}>
              <FieldLabel>Contact</FieldLabel>
              <Controller
                control={form.control}
                name="contactSlug"
                render={({ field }) => (
                  <FieldControlBind>
                    {(control) => (
                      <ContactSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        currentLabel={
                          license != null && field.value === license.contactSlug
                            ? contactLabel(
                                license.contactName,
                                license.contactTitle,
                                license.contactDeactivated,
                              )
                            : undefined
                        }
                        source={ownerSource}
                        disabled={ownerSource == null}
                        placeholder={
                          ownerSource == null ? 'Choose a practice first' : 'Optional contact'
                        }
                      />
                    )}
                  </FieldControlBind>
                )}
              />
              <FieldError
                errors={
                  contactOutsideOwner ? [{ message: 'Choose a contact for this practice' }] : []
                }
              />
            </Field>

            <Field>
              <FieldLabel>Portal URL</FieldLabel>
              <FieldInput type="url" {...form.register('portalUrl')} />
            </Field>

            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
            </Field>

            {license == null ? (
              <DocumentsStager
                value={staged}
                onChange={setStaged}
                disabled={pending}
                defaultDocumentType="license"
              />
            ) : null}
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
              {uploadingDocs
                ? 'Uploading documents…'
                : pending
                  ? license == null
                    ? PENDING_ACTION.create
                    : PENDING_ACTION.save
                  : license == null
                    ? 'Create license'
                    : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
