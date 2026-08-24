import { AssigneeSelect, parseAssigneeSelection } from '@/components/operational/AssigneeSelect'
import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import {
  isExplicitOwnerChosen,
  OwnerPracticePicker,
} from '@/components/operational/OwnerPracticePicker'
import { useUploadStagedDocuments } from '@/hooks/useDocuments'
import { useCreateEquipmentMutation, useUpdateEquipmentMutation } from '@/hooks/useEquipment'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { centsToDollarsInput, parseOptionalDollarsToCents } from '@/lib/money'
import { useLocationsList } from '@/hooks/useLocations'
import { useEnsureUserFromEhrUserMutation } from '@/hooks/useUsers'
import type {
  AudiologyEquipmentTypeKey,
  BusinessEquipmentTypeKey,
  CreateEquipmentRequest,
  EquipmentCategoryKey,
  EquipmentConditionKey,
  EquipmentResponse,
  LocationResponse,
  PatchEquipmentRequest,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPES,
  BUSINESS_EQUIPMENT_TYPES,
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_CONDITIONS,
  equipmentFormSchema,
  isAudiologyEquipmentTypeKey,
  isBusinessEquipmentTypeKey,
  isEquipmentCategoryKey,
  isEquipmentConditionKey,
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
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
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

type EquipmentFormValues = z.infer<typeof equipmentFormSchema>

const UNSET = '__unset__'

type EquipmentFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  equipment: EquipmentResponse | null
  /** When set, category is preset and the category select is hidden. */
  lockedCategory?: EquipmentCategoryKey
  initialOwnerPracticeSlug?: string
  initialLocationSlugs?: string[]
}

function emptyDefaults(
  lockedCategory?: EquipmentCategoryKey,
  prefill?: { ownerPracticeSlug?: string; locationSlugs?: string[] },
): EquipmentFormValues {
  return {
    category: lockedCategory ?? 'audiology',
    equipmentType: '',
    ownerPracticeSlug: prefill?.ownerPracticeSlug?.trim() ?? '',
    make: '',
    model: '',
    serialNumber: '',
    purchaseCost: '',
    currentValue: '',
    purchaseDate: '',
    warrantyExpiration: '',
    condition: '',
    isSpare: false,
    notes: '',
    calibrationDate: '',
    calibrationDueDate: '',
    assignedToUserSlug: '',
    locationSlugs: prefill?.locationSlugs ?? [],
  }
}

function fromEquipment(
  e: EquipmentResponse,
  practiceSlugs: ReadonlySet<string>,
): EquipmentFormValues {
  const practiceOwned = practiceSlugs.has(e.ownerOrgSlug)
  return {
    category: e.category,
    equipmentType: e.equipmentType,
    ownerPracticeSlug: practiceOwned ? e.ownerOrgSlug : '',
    make: e.make ?? '',
    model: e.model ?? '',
    serialNumber: e.serialNumber ?? '',
    purchaseCost: centsToDollarsInput(e.purchaseCostCents),
    currentValue: centsToDollarsInput(e.currentValueCents),
    purchaseDate: e.purchaseDate ?? '',
    warrantyExpiration: e.warrantyExpiration ?? '',
    condition: e.condition ?? '',
    isSpare: e.isSpare,
    notes: e.notes ?? '',
    calibrationDate: e.calibrationDate ?? '',
    calibrationDueDate: e.calibrationDueDate ?? '',
    assignedToUserSlug: e.assignedToUserSlug ?? '',
    locationSlugs: e.locationSlugs,
  }
}

function parseOptionalDate(raw: string | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function parseOptionalString(raw: string | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function toCreateBody(
  values: EquipmentFormValues,
  networkOwned: boolean,
  money: { purchaseCostCents: string | null; currentValueCents: string | null },
): CreateEquipmentRequest | null {
  if (!isEquipmentCategoryKey(values.category)) return null
  if (
    !(
      isAudiologyEquipmentTypeKey(values.equipmentType) ||
      isBusinessEquipmentTypeKey(values.equipmentType)
    )
  ) {
    return null
  }
  const body: CreateEquipmentRequest = {
    category: values.category,
    equipmentType: values.equipmentType as AudiologyEquipmentTypeKey | BusinessEquipmentTypeKey,
    ownerPracticeSlug: networkOwned
      ? null
      : (parseOptionalString(values.ownerPracticeSlug) ?? null),
    make: parseOptionalString(values.make),
    model: parseOptionalString(values.model),
    serialNumber: parseOptionalString(values.serialNumber),
    purchaseCostCents: money.purchaseCostCents,
    currentValueCents: money.currentValueCents,
    purchaseDate: parseOptionalDate(values.purchaseDate),
    warrantyExpiration: parseOptionalDate(values.warrantyExpiration),
    condition: isEquipmentConditionKey(values.condition ?? '')
      ? (values.condition as EquipmentConditionKey)
      : null,
    isSpare: values.isSpare,
    notes: parseOptionalString(values.notes),
    locationSlugs: values.locationSlugs,
  }
  if (values.category === 'audiology') {
    body.calibrationDate = parseOptionalDate(values.calibrationDate)
    body.calibrationDueDate = parseOptionalDate(values.calibrationDueDate)
  }
  // assignedToUserSlug resolved by submit handler (may need EHR provisioning first)
  return body
}

function toPatchBody(
  values: EquipmentFormValues,
  networkOwned: boolean,
  money: { purchaseCostCents: string | null; currentValueCents: string | null },
): PatchEquipmentRequest | null {
  const create = toCreateBody(values, networkOwned, money)
  if (create == null) return null
  return { ...create }
}

function groupLocationsByOwner(locations: LocationResponse[]): Array<{
  ownerName: string
  ownerOrgSlug: string
  locations: LocationResponse[]
}> {
  const map = new Map<string, LocationResponse[]>()
  for (const loc of locations) {
    const key = loc.ownerOrgSlug
    const list = map.get(key)
    if (list != null) list.push(loc)
    else map.set(key, [loc])
  }
  return [...map.entries()]
    .map(([ownerOrgSlug, locs]) => ({
      ownerOrgSlug,
      ownerName: locs[0]?.ownerName?.trim() || '—',
      locations: locs,
    }))
    .sort((a, b) => a.ownerName.localeCompare(b.ownerName))
}

export function EquipmentForm({
  open,
  onOpenChange,
  equipment,
  lockedCategory,
  initialOwnerPracticeSlug,
  initialLocationSlugs,
}: EquipmentFormProps) {
  const createMut = useCreateEquipmentMutation()
  const updateMut = useUpdateEquipmentMutation()
  const ensureUserMut = useEnsureUserFromEhrUserMutation()
  const uploadStaged = useUploadStagedDocuments()
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const scopePracticesQuery = useOpsScopePracticesQuery()
  const [staged, setStaged] = useState<StagedDocument[]>([])
  const [uploadingDocs, setUploadingDocs] = useState(false)
  const [networkOwned, setNetworkOwned] = useState(false)

  const form = useForm<EquipmentFormValues>({
    resolver: zodResolver(equipmentFormSchema),
    defaultValues: emptyDefaults(lockedCategory, {
      ownerPracticeSlug: initialOwnerPracticeSlug,
      locationSlugs: initialLocationSlugs,
    }),
  })

  const category = useWatch({ control: form.control, name: 'category' })
  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' }) ?? ''
  const locationSlugs = useWatch({ control: form.control, name: 'locationSlugs' }) ?? []

  const canOwnNetworkScope = scopePracticesQuery.data?.canOwnNetworkScope ?? false
  const practiceSlugs = useMemo(() => {
    return new Set((scopePracticesQuery.data?.practices ?? []).map((p) => p.orgSlug))
  }, [scopePracticesQuery.data?.practices])

  const typeOptions = useMemo(() => {
    return category === 'business' ? BUSINESS_EQUIPMENT_TYPES : AUDIOLOGY_EQUIPMENT_TYPES
  }, [category])

  const practiceSelected = ownerPracticeSlug.trim().length > 0

  const locations = useMemo(() => {
    const all = locationsQuery.data ?? []
    if (practiceSelected) {
      return all.filter((l) => l.ownerOrgSlug === ownerPracticeSlug)
    }
    return all
  }, [locationsQuery.data, practiceSelected, ownerPracticeSlug])

  const locationGroups = useMemo(() => {
    if (practiceSelected) return null
    return groupLocationsByOwner(locations)
  }, [locations, practiceSelected])

  useEffect(() => {
    if (!open) return
    if (equipment != null) {
      const practiceOwned = practiceSlugs.has(equipment.ownerOrgSlug)
      // While practices are still loading, keep current owner slug; treat as network only when
      // we know the owner is not a portfolio practice.
      const isNetwork = canOwnNetworkScope && scopePracticesQuery.data != null && !practiceOwned
      form.reset(fromEquipment(equipment, practiceSlugs))
      setNetworkOwned(isNetwork)
    } else {
      form.reset(
        emptyDefaults(lockedCategory, {
          ownerPracticeSlug: initialOwnerPracticeSlug,
          locationSlugs: initialLocationSlugs,
        }),
      )
      setNetworkOwned(false)
    }
    setStaged([])
  }, [
    open,
    equipment,
    form,
    lockedCategory,
    practiceSlugs,
    canOwnNetworkScope,
    scopePracticesQuery.data,
    initialOwnerPracticeSlug,
    initialLocationSlugs,
  ])

  useEffect(() => {
    const current = form.getValues('equipmentType')
    const valid = typeOptions.some((t) => t.key === current)
    if (!valid) {
      form.setValue('equipmentType', '')
    }
  }, [category, typeOptions, form])

  useEffect(() => {
    const allowed = new Set(locations.map((l) => l.slug))
    const current = form.getValues('locationSlugs')
    const pruned = current.filter((s) => allowed.has(s))
    if (pruned.length !== current.length) {
      form.setValue('locationSlugs', pruned)
    }
  }, [locations, form])

  async function resolveAssignedUserSlug(raw: string | undefined): Promise<string | null> {
    const parsed = parseAssigneeSelection(raw?.trim() ?? '')
    if (parsed.kind === 'none') return null
    if (parsed.kind === 'user') return parsed.slug
    const created = await ensureUserMut.mutateAsync({ ehrUserSlug: parsed.slug })
    return created.slug
  }

  async function onSubmit(values: EquipmentFormValues) {
    const purchase = parseOptionalDollarsToCents(values.purchaseCost)
    if (!purchase.ok) {
      form.setError('purchaseCost', { type: 'manual', message: purchase.message })
      return
    }
    const current = parseOptionalDollarsToCents(values.currentValue)
    if (!current.ok) {
      form.setError('currentValue', { type: 'manual', message: current.message })
      return
    }
    const money = {
      purchaseCostCents: purchase.cents,
      currentValueCents: current.cents,
    }

    try {
      if (equipment == null) {
        if (
          !isExplicitOwnerChosen({
            networkWide: networkOwned,
            ownerPracticeSlug: values.ownerPracticeSlug,
          })
        ) {
          toast.error('Select a practice owner, or choose Network-wide.')
          return
        }
      }
      const assignedToUserSlug = await resolveAssignedUserSlug(values.assignedToUserSlug)
      if (equipment == null) {
        const body = toCreateBody(values, networkOwned, money)
        if (body == null) {
          toast.error('Category and type are required.')
          return
        }
        body.assignedToUserSlug = assignedToUserSlug
        const created = await createMut.mutateAsync(body)
        if (staged.length > 0) {
          setUploadingDocs(true)
          try {
            const { failures } = await uploadStaged('equipment', created.slug, staged)
            if (failures > 0) {
              toast.warning(
                `Equipment saved, but ${failures} document(s) failed to upload. Re-add them via Docs.`,
              )
            } else {
              toast.success('Equipment created.')
            }
          } finally {
            setUploadingDocs(false)
          }
        } else {
          toast.success('Equipment created.')
        }
      } else {
        const body = toPatchBody(values, networkOwned, money)
        if (body == null) {
          toast.error('Category and type are required.')
          return
        }
        body.assignedToUserSlug = assignedToUserSlug
        await updateMut.mutateAsync({ slug: equipment.slug, body })
        toast.success('Equipment updated.')
      }
      onOpenChange(false)
    } catch {
      toast.error(equipment == null ? 'Could not create equipment.' : 'Could not update equipment.')
    }
  }

  const pending =
    createMut.isPending || updateMut.isPending || ensureUserMut.isPending || uploadingDocs

  function renderLocationCheckbox(loc: LocationResponse) {
    const checked = locationSlugs.includes(loc.slug)
    return (
      <div key={loc.slug} className="flex items-center gap-2">
        <Checkbox
          id={`equip-loc-${loc.slug}`}
          checked={checked}
          onCheckedChange={(c) => {
            const next = new Set(locationSlugs)
            if (c === true) next.add(loc.slug)
            else next.delete(loc.slug)
            form.setValue('locationSlugs', [...next])
          }}
        />
        <Label htmlFor={`equip-loc-${loc.slug}`} className="cursor-pointer font-normal">
          {loc.name}
        </Label>
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{equipment == null ? 'Add equipment' : 'Edit equipment'}</DialogTitle>
          <DialogDescription>
            Practice-owned equipment allocated to one or more locations.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
        >
          <FieldGroup>
            <OwnerPracticePicker
              value={networkOwned ? null : ownerPracticeSlug || undefined}
              allowNetworkWide={canOwnNetworkScope}
              disabled={pending}
              onChange={({ practiceSlug, networkWide }) => {
                if (networkWide) {
                  setNetworkOwned(true)
                  form.setValue('ownerPracticeSlug', '')
                  return
                }
                setNetworkOwned(false)
                if (practiceSlug != null && practiceSlug.length > 0) {
                  form.setValue('ownerPracticeSlug', practiceSlug)
                  return
                }
                form.setValue('ownerPracticeSlug', '')
              }}
            />
            {lockedCategory == null ? (
              <Field data-invalid={form.formState.errors.category != null}>
                <FieldLabel>Category</FieldLabel>
                <Controller
                  control={form.control}
                  name="category"
                  render={({ field }) => (
                    <Select
                      value={field.value}
                      onValueChange={(v) => {
                        if (isEquipmentCategoryKey(v)) {
                          field.onChange(v as EquipmentCategoryKey)
                        }
                      }}
                    >
                      <FieldSelectTrigger>
                        <SelectValue placeholder="Category" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        {EQUIPMENT_CATEGORIES.map((c) => (
                          <SelectItem key={c.key} value={c.key}>
                            {c.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
                <FieldError
                  errors={form.formState.errors.category ? [form.formState.errors.category] : []}
                />
              </Field>
            ) : null}
            <Field data-invalid={form.formState.errors.equipmentType != null}>
              <FieldLabel>Type</FieldLabel>
              <Controller
                control={form.control}
                name="equipmentType"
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
                      {typeOptions.map((t) => (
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
                  form.formState.errors.equipmentType ? [form.formState.errors.equipmentType] : []
                }
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Make</FieldLabel>
                <FieldInput {...form.register('make')} />
              </Field>
              <Field>
                <FieldLabel>Model</FieldLabel>
                <FieldInput {...form.register('model')} />
              </Field>
            </div>
            <Field>
              <FieldLabel>Serial number</FieldLabel>
              <FieldInput {...form.register('serialNumber')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Purchase cost</FieldLabel>
                <FieldInput type="number" step="0.01" {...form.register('purchaseCost')} />
                <FieldError errors={[form.formState.errors.purchaseCost]} />
              </Field>
              <Field>
                <FieldLabel>Current value</FieldLabel>
                <FieldInput type="number" step="0.01" {...form.register('currentValue')} />
                <FieldError errors={[form.formState.errors.currentValue]} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Purchase date</FieldLabel>
                <FieldInput type="date" {...form.register('purchaseDate')} />
              </Field>
              <Field>
                <FieldLabel>Warranty expires</FieldLabel>
                <FieldInput type="date" {...form.register('warrantyExpiration')} />
              </Field>
            </div>
            <Field>
              <FieldLabel>Condition</FieldLabel>
              <Controller
                control={form.control}
                name="condition"
                render={({ field }) => (
                  <Select
                    value={field.value && field.value.length > 0 ? field.value : UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <FieldSelectTrigger>
                      <SelectValue placeholder="Condition" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>None</SelectItem>
                      {EQUIPMENT_CONDITIONS.map((c) => (
                        <SelectItem key={c.key} value={c.key}>
                          {c.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>
            {category === 'audiology' ? (
              <div className="grid gap-4 sm:grid-cols-2">
                <Field>
                  <FieldLabel>Last calibrated</FieldLabel>
                  <FieldInput type="date" {...form.register('calibrationDate')} />
                </Field>
                <Field>
                  <FieldLabel>Calibration due</FieldLabel>
                  <FieldInput type="date" {...form.register('calibrationDueDate')} />
                </Field>
              </div>
            ) : null}
            <div className="flex items-center gap-2">
              <Controller
                control={form.control}
                name="isSpare"
                render={({ field }) => (
                  <Checkbox
                    id="equipment-is-spare"
                    checked={field.value}
                    onCheckedChange={(c) => field.onChange(c === true)}
                  />
                )}
              />
              <Label htmlFor="equipment-is-spare" className="cursor-pointer font-normal">
                Spare
              </Label>
            </div>
            <Field>
              <FieldLabel>Assigned to</FieldLabel>
              <Controller
                control={form.control}
                name="assignedToUserSlug"
                render={({ field }) => (
                  <FieldControlBind>
                    {(control) => (
                      <AssigneeSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        placeholder="Optional staff assignee"
                      />
                    )}
                  </FieldControlBind>
                )}
              />
            </Field>
            <Field>
              <FieldLabel>Locations</FieldLabel>
              <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3">
                {locations.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No active locations.</p>
                ) : locationGroups != null && locationGroups.length > 1 ? (
                  locationGroups.map((group) => (
                    <div
                      key={group.ownerOrgSlug}
                      className="space-y-2"
                      data-slug={group.ownerOrgSlug}
                    >
                      <p className="text-muted-foreground text-xs font-medium">{group.ownerName}</p>
                      {group.locations.map(renderLocationCheckbox)}
                    </div>
                  ))
                ) : (
                  locations.map(renderLocationCheckbox)
                )}
              </div>
            </Field>
            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
            </Field>

            {equipment == null ? (
              <DocumentsStager
                value={staged}
                onChange={setStaged}
                disabled={pending}
                defaultDocumentType="manual"
              />
            ) : null}
          </FieldGroup>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              onClick={() => onOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={pending}>
              {uploadingDocs
                ? 'Uploading documents…'
                : pending
                  ? equipment == null
                    ? PENDING_ACTION.create
                    : PENDING_ACTION.save
                  : equipment == null
                    ? 'Create'
                    : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
