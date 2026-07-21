import { AssigneeSelect, parseAssigneeSelection } from '@/components/operational/AssigneeSelect'
import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import { useUploadStagedDocuments } from '@/hooks/useDocuments'
import { useCreateEquipmentMutation, useUpdateEquipmentMutation } from '@/hooks/useEquipment'
import { notifyFormErrors } from '@/lib/formErrors'
import { useLocationsList } from '@/hooks/useLocations'
import { useEnsureUserFromEhrUserMutation } from '@/hooks/useUsers'
import type {
  AudiologyEquipmentTypeKey,
  BusinessEquipmentTypeKey,
  CreateEquipmentRequest,
  EquipmentCategoryKey,
  EquipmentConditionKey,
  EquipmentResponse,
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
import { Field, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Textarea } from '@quiver/core-ui/components/ui/textarea'
import { Controller, useForm, useWatch } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect, useMemo, useState } from 'react'
import type { z } from 'zod'

type EquipmentFormValues = z.infer<typeof equipmentFormSchema>

const UNSET = '__unset__'

type EquipmentFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  equipment: EquipmentResponse | null
  /** When set, category is preset and the category select is hidden. */
  lockedCategory?: EquipmentCategoryKey
}

function emptyDefaults(lockedCategory?: EquipmentCategoryKey): EquipmentFormValues {
  return {
    category: lockedCategory ?? 'audiology',
    equipmentType: '',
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
    locationSlugs: [],
  }
}

function fromEquipment(e: EquipmentResponse): EquipmentFormValues {
  return {
    category: e.category,
    equipmentType: e.equipmentType,
    make: e.make ?? '',
    model: e.model ?? '',
    serialNumber: e.serialNumber ?? '',
    purchaseCost: e.purchaseCost != null ? String(e.purchaseCost) : '',
    currentValue: e.currentValue != null ? String(e.currentValue) : '',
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

function parseOptionalMoney(raw: string | undefined): number | null {
  const t = raw?.trim() ?? ''
  if (t.length === 0) return null
  const n = Number(t)
  return Number.isFinite(n) ? n : null
}

function parseOptionalDate(raw: string | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function parseOptionalString(raw: string | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function toCreateBody(values: EquipmentFormValues): CreateEquipmentRequest | null {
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
    make: parseOptionalString(values.make),
    model: parseOptionalString(values.model),
    serialNumber: parseOptionalString(values.serialNumber),
    purchaseCost: parseOptionalMoney(values.purchaseCost),
    currentValue: parseOptionalMoney(values.currentValue),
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

function toPatchBody(values: EquipmentFormValues): PatchEquipmentRequest | null {
  const create = toCreateBody(values)
  if (create == null) return null
  return { ...create }
}

export function EquipmentForm({
  open,
  onOpenChange,
  equipment,
  lockedCategory,
}: EquipmentFormProps) {
  const createMut = useCreateEquipmentMutation()
  const updateMut = useUpdateEquipmentMutation()
  const ensureUserMut = useEnsureUserFromEhrUserMutation()
  const uploadStaged = useUploadStagedDocuments()
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const [staged, setStaged] = useState<StagedDocument[]>([])
  const [uploadingDocs, setUploadingDocs] = useState(false)

  const form = useForm<EquipmentFormValues>({
    resolver: zodResolver(equipmentFormSchema),
    defaultValues: emptyDefaults(lockedCategory),
  })

  const category = useWatch({ control: form.control, name: 'category' })
  const locationSlugs = useWatch({ control: form.control, name: 'locationSlugs' }) ?? []

  const typeOptions = useMemo(() => {
    return category === 'business' ? BUSINESS_EQUIPMENT_TYPES : AUDIOLOGY_EQUIPMENT_TYPES
  }, [category])

  useEffect(() => {
    if (!open) return
    form.reset(equipment != null ? fromEquipment(equipment) : emptyDefaults(lockedCategory))
    setStaged([])
  }, [open, equipment, form, lockedCategory])

  useEffect(() => {
    const current = form.getValues('equipmentType')
    const valid = typeOptions.some((t) => t.key === current)
    if (!valid) {
      form.setValue('equipmentType', '')
    }
  }, [category, typeOptions, form])

  async function resolveAssignedUserSlug(raw: string | undefined): Promise<string | null> {
    const parsed = parseAssigneeSelection(raw?.trim() ?? '')
    if (parsed.kind === 'none') return null
    if (parsed.kind === 'user') return parsed.slug
    const created = await ensureUserMut.mutateAsync({ ehrUserSlug: parsed.slug })
    return created.slug
  }

  async function onSubmit(values: EquipmentFormValues) {
    try {
      const assignedToUserSlug = await resolveAssignedUserSlug(values.assignedToUserSlug)
      if (equipment == null) {
        const body = toCreateBody(values)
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
        const body = toPatchBody(values)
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
  const locations = locationsQuery.data ?? []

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
          onSubmit={(e) => void form.handleSubmit(onSubmit, notifyFormErrors)(e)}
        >
          <FieldGroup>
            {lockedCategory == null ? (
              <Field>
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
                      <SelectTrigger>
                        <SelectValue placeholder="Category" />
                      </SelectTrigger>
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
              </Field>
            ) : null}
            <Field>
              <FieldLabel>Type</FieldLabel>
              <Controller
                control={form.control}
                name="equipmentType"
                render={({ field }) => (
                  <Select
                    value={field.value || UNSET}
                    onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Type" />
                    </SelectTrigger>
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
              {form.formState.errors.equipmentType != null ? (
                <p className="text-destructive text-sm">
                  {form.formState.errors.equipmentType.message}
                </p>
              ) : null}
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Make</FieldLabel>
                <Input {...form.register('make')} />
              </Field>
              <Field>
                <FieldLabel>Model</FieldLabel>
                <Input {...form.register('model')} />
              </Field>
            </div>
            <Field>
              <FieldLabel>Serial number</FieldLabel>
              <Input {...form.register('serialNumber')} />
            </Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Purchase cost</FieldLabel>
                <Input type="number" step="0.01" min="0" {...form.register('purchaseCost')} />
              </Field>
              <Field>
                <FieldLabel>Current value</FieldLabel>
                <Input type="number" step="0.01" min="0" {...form.register('currentValue')} />
              </Field>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Purchase date</FieldLabel>
                <Input type="date" {...form.register('purchaseDate')} />
              </Field>
              <Field>
                <FieldLabel>Warranty expires</FieldLabel>
                <Input type="date" {...form.register('warrantyExpiration')} />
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
                    <SelectTrigger>
                      <SelectValue placeholder="Condition" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={UNSET}>Unset</SelectItem>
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
                  <Input type="date" {...form.register('calibrationDate')} />
                </Field>
                <Field>
                  <FieldLabel>Calibration due</FieldLabel>
                  <Input type="date" {...form.register('calibrationDueDate')} />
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
              <FieldLabel htmlFor="equip-assignee">Assigned to</FieldLabel>
              <Controller
                control={form.control}
                name="assignedToUserSlug"
                render={({ field }) => (
                  <AssigneeSelect
                    id="equip-assignee"
                    value={field.value ?? ''}
                    onChange={field.onChange}
                    placeholder="Optional staff assignee"
                  />
                )}
              />
            </Field>
            <Field>
              <FieldLabel>Locations</FieldLabel>
              <div className="max-h-40 space-y-2 overflow-y-auto rounded-md border p-3">
                {locations.length === 0 ? (
                  <p className="text-muted-foreground text-sm">No active locations.</p>
                ) : (
                  locations.map((loc) => {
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
                        <Label
                          htmlFor={`equip-loc-${loc.slug}`}
                          className="cursor-pointer font-normal"
                        >
                          {loc.name}
                        </Label>
                      </div>
                    )
                  })
                )}
              </div>
            </Field>
            <Field>
              <FieldLabel>Notes</FieldLabel>
              <Textarea rows={3} {...form.register('notes')} />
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
                  ? 'Saving…'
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
