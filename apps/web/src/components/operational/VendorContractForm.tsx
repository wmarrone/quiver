import { ContactSelect } from '@/components/operational/ContactSelect'
import { contactLabel, vendorLabel } from '@/components/operational/masterDataLabels'
import { DocumentsStager, type StagedDocument } from '@/components/operational/DocumentsStager'
import {
  AppliesToPracticesPicker,
  isExplicitOwnerChosen,
  OwnerPracticePicker,
} from '@/components/operational/OwnerPracticePicker'
import { VendorSelect } from '@/components/operational/VendorSelect'
import { VendorContractFormRentHint } from '@/components/operational/VendorContractRentFacts'
import { VendorContractRentStepsEditor } from '@/components/operational/VendorContractRentStepsEditor'
import {
  contractSaveError,
  draftsFromContract,
  rentStepsForSubmit,
  type RentStepDraft,
} from '@/components/operational/vendorContractRentStepDrafts'
import {
  isOutsideOwnerList,
  recordOwnerChanged,
  recordOwnerSource,
  useAssignableMasterData,
} from '@/hooks/useAssignableMasterData'
import { useUploadStagedDocuments } from '@/hooks/useDocuments'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { centsToDollarsInput, parseOptionalDollarsToCents } from '@/lib/money'
import { useLocationsList } from '@/hooks/useLocations'
import {
  useCreateVendorContractMutation,
  useUpdateVendorContractMutation,
} from '@/hooks/useVendorContracts'
import type {
  BillingFrequencyKey,
  ContractStatusKey,
  ContractTypeKey,
  CreateVendorContractRequest,
  InsuranceTypeKey,
  OpsScopeKey,
  PatchVendorContractRequest,
  VendorContractResponse,
} from '@quiver/types'
import {
  BILLING_FREQUENCIES,
  RENT_STEP_FREQUENCY_REFUSAL,
  RENT_STEP_TYPE_REFUSAL,
  CONTRACT_STATUSES,
  CONTRACT_TYPES,
  INSURANCE_TYPES,
  OPS_SCOPES,
  isBillingFrequencyKey,
  isContractStatusKey,
  isContractTypeKey,
  isInsuranceTypeKey,
  isOpsScopeKey,
  vendorContractFormSchema,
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

type FormValues = z.infer<typeof vendorContractFormSchema>

const UNSET = '__unset__'

type VendorContractFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  contract: VendorContractResponse | null
  /** Prefill owning practice when creating from a practice detail page. */
  initialOwnerPracticeSlug?: string
  /** Prefill location scope when creating from a location detail page. */
  initialLocationSlug?: string
  /** Pinned clock for current rent. Production omits it. */
  now?: Date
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
    vendorSlug: '',
    contractType: '',
    insuranceType: '',
    description: '',
    amount: '',
    billingFrequency: '',
    startDate: '',
    endDate: '',
    renewalDate: '',
    autoRenew: false,
    cancellationNoticeDays: '',
    accountNumber: '',
    contactSlug: '',
    portalUrl: '',
    status: '',
    notes: '',
    appliesToLocationSlugs: [],
    appliesToPracticeSlugs: [],
  }
}

function fromContract(c: VendorContractResponse): FormValues {
  return {
    scope: c.scope,
    ownerPracticeSlug: c.scope === 'network' ? '' : c.ownerOrgSlug,
    locationSlug: c.locationSlug ?? '',
    vendorSlug: c.vendorSlug,
    contractType: c.contractType ?? '',
    insuranceType: c.insuranceType ?? '',
    description: c.description ?? '',
    amount: centsToDollarsInput(c.amountCents),
    billingFrequency: c.billingFrequency ?? '',
    startDate: c.startDate ?? '',
    endDate: c.endDate ?? '',
    renewalDate: c.renewalDate ?? '',
    autoRenew: c.autoRenew,
    cancellationNoticeDays:
      c.cancellationNoticeDays != null ? String(c.cancellationNoticeDays) : '',
    accountNumber: c.accountNumber ?? '',
    contactSlug: c.contactSlug ?? '',
    portalUrl: c.portalUrl ?? '',
    status: c.status ?? '',
    notes: c.notes ?? '',
    appliesToLocationSlugs: c.appliesToLocationSlugs,
    appliesToPracticeSlugs: c.appliesToPracticeSlugs,
  }
}

function parseOptionalString(raw: string | null | undefined): string | null {
  const t = raw?.trim() ?? ''
  return t.length > 0 ? t : null
}

function parseOptionalInt(raw: string | undefined): number | null {
  const t = raw?.trim() ?? ''
  if (t.length === 0) return null
  const n = Number.parseInt(t, 10)
  return Number.isFinite(n) ? n : null
}

function toCreateBody(
  values: FormValues,
  amountCents: string | null,
  steps: CreateVendorContractRequest['steps'] | undefined,
): CreateVendorContractRequest | null {
  if (!isOpsScopeKey(values.scope) || !isContractTypeKey(values.contractType)) return null
  if (values.vendorSlug.trim().length === 0) return null

  const body: CreateVendorContractRequest = {
    scope: values.scope as OpsScopeKey,
    ownerPracticeSlug:
      values.scope === 'network' ? null : (parseOptionalString(values.ownerPracticeSlug) ?? null),
    vendorSlug: values.vendorSlug,
    contractType: values.contractType as ContractTypeKey,
    description: parseOptionalString(values.description),
    amountCents,
    billingFrequency: isBillingFrequencyKey(values.billingFrequency ?? '')
      ? (values.billingFrequency as BillingFrequencyKey)
      : null,
    startDate: parseOptionalString(values.startDate),
    endDate: parseOptionalString(values.endDate),
    renewalDate: parseOptionalString(values.renewalDate),
    autoRenew: values.autoRenew,
    cancellationNoticeDays: parseOptionalInt(values.cancellationNoticeDays),
    accountNumber: parseOptionalString(values.accountNumber),
    contactSlug: parseOptionalString(values.contactSlug),
    portalUrl: parseOptionalString(values.portalUrl),
    status: isContractStatusKey(values.status ?? '') ? (values.status as ContractStatusKey) : null,
    notes: parseOptionalString(values.notes),
    ...(steps != null ? { steps } : {}),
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

  if (values.contractType === 'insurance') {
    body.insuranceType = isInsuranceTypeKey(values.insuranceType ?? '')
      ? (values.insuranceType as InsuranceTypeKey)
      : null
  } else {
    body.insuranceType = null
  }

  return body
}

function toPatchBody(
  values: FormValues,
  amountCents: string | null,
  steps: PatchVendorContractRequest['steps'] | undefined,
): PatchVendorContractRequest | null {
  const create = toCreateBody(values, amountCents, steps)
  if (create == null) return null
  return { ...create }
}

export function VendorContractForm({
  open,
  onOpenChange,
  contract,
  initialOwnerPracticeSlug,
  initialLocationSlug,
  now,
}: VendorContractFormProps) {
  const createMut = useCreateVendorContractMutation()
  const updateMut = useUpdateVendorContractMutation()
  const uploadStaged = useUploadStagedDocuments()
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const scopePracticesQuery = useOpsScopePracticesQuery()
  const [staged, setStaged] = useState<StagedDocument[]>([])
  const [uploadingDocs, setUploadingDocs] = useState(false)
  const [stepDrafts, setStepDrafts] = useState<RentStepDraft[]>([])
  const [stepsLoaded, setStepsLoaded] = useState(false)

  const form = useForm<FormValues>({
    resolver: zodResolver(vendorContractFormSchema),
    defaultValues: emptyDefaults({
      ownerPracticeSlug: initialOwnerPracticeSlug,
      locationSlug: initialLocationSlug,
    }),
  })

  const scope = useWatch({ control: form.control, name: 'scope' })
  const ownerPracticeSlug = useWatch({ control: form.control, name: 'ownerPracticeSlug' }) ?? ''
  const contractType = useWatch({ control: form.control, name: 'contractType' })
  const billingFrequency = useWatch({ control: form.control, name: 'billingFrequency' })
  const amountValue = useWatch({ control: form.control, name: 'amount' })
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
  const vendorSlugValue = useWatch({ control: form.control, name: 'vendorSlug' })
  const contactSlugValue = useWatch({ control: form.control, name: 'contactSlug' })
  const ownerChanged = recordOwnerChanged(contract, networkWide, ownerPracticeSlug)
  const vendorOutsideOwner =
    ownerChanged && isOutsideOwnerList(ownerQuery, 'vendors', vendorSlugValue)
  const contactOutsideOwner =
    ownerChanged && isOutsideOwnerList(ownerQuery, 'contacts', contactSlugValue)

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
      contract != null
        ? fromContract(contract)
        : emptyDefaults({
            ownerPracticeSlug: initialOwnerPracticeSlug,
            locationSlug: initialLocationSlug,
          }),
    )
    setStaged([])
    const drafts = draftsFromContract(contract)
    setStepDrafts(drafts.steps)
    setStepsLoaded(drafts.loaded)
  }, [open, contract, form, initialOwnerPracticeSlug, initialLocationSlug])

  async function onSubmit(values: FormValues) {
    const amount = parseOptionalDollarsToCents(values.amount)
    if (!amount.ok) {
      form.setError('amount', { type: 'manual', message: amount.message })
      return
    }
    if (vendorOutsideOwner || contactOutsideOwner) return
    const prepared = rentStepsForSubmit(stepDrafts, stepsLoaded)
    if (!prepared.ok) return void toast.error(prepared.message)
    const sendSteps = prepared.steps
    try {
      if (contract == null) {
        if (
          !isExplicitOwnerChosen({
            networkWide: values.scope === 'network',
            ownerPracticeSlug: values.ownerPracticeSlug,
          })
        ) {
          toast.error('Select a practice owner, or choose Network-wide.')
          return
        }
        const body = toCreateBody(values, amount.cents, sendSteps)
        if (body == null) {
          toast.error('Scope, vendor, and contract type are required.')
          return
        }
        const created = await createMut.mutateAsync(body)
        if (staged.length > 0) {
          setUploadingDocs(true)
          try {
            const { failures } = await uploadStaged('vendor_contract', created.slug, staged)
            if (failures > 0) {
              toast.warning(
                `Contract saved, but ${failures} document(s) failed to upload. Re-add them via Docs.`,
              )
            } else {
              toast.success('Contract created.')
            }
          } finally {
            setUploadingDocs(false)
          }
        } else {
          toast.success('Contract created.')
        }
      } else {
        const body = toPatchBody(values, amount.cents, sendSteps)
        if (body == null) {
          toast.error('Scope, vendor, and contract type are required.')
          return
        }
        await updateMut.mutateAsync({ slug: contract.slug, body })
        toast.success('Contract updated.')
      }
      onOpenChange(false)
    } catch (err) {
      toast.error(contractSaveError(err, contract == null))
    }
  }

  const pending = createMut.isPending || updateMut.isPending || uploadingDocs

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{contract == null ? 'Add contract' : 'Edit contract'}</DialogTitle>
          <DialogDescription>
            Vendor contracts for facilities, utilities, insurance, and related services.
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
                            id={`vc-loc-${l.slug}`}
                            checked={checked}
                            onCheckedChange={(v) => {
                              const next =
                                v === true
                                  ? [...appliesTo, l.slug]
                                  : appliesTo.filter((s) => s !== l.slug)
                              form.setValue('appliesToLocationSlugs', next)
                            }}
                          />
                          <Label htmlFor={`vc-loc-${l.slug}`} className="font-normal">
                            {l.name}
                          </Label>
                        </div>
                      )
                    })
                  )}
                </div>
              </Field>
            )}

            <Field data-invalid={form.formState.errors.vendorSlug != null || vendorOutsideOwner}>
              <FieldLabel>Vendor</FieldLabel>
              <Controller
                control={form.control}
                name="vendorSlug"
                render={({ field }) => (
                  <FieldControlBind>
                    {(control) => (
                      <VendorSelect
                        id={control.id}
                        value={field.value ?? ''}
                        onChange={field.onChange}
                        currentLabel={
                          contract != null && field.value === contract.vendorSlug
                            ? vendorLabel(contract.vendorName, contract.vendorDeactivated)
                            : undefined
                        }
                        source={ownerSource}
                        disabled={ownerSource == null}
                        placeholder={
                          ownerSource == null ? 'Choose a practice first' : 'Select vendor'
                        }
                      />
                    )}
                  </FieldControlBind>
                )}
              />
              <FieldError
                errors={
                  form.formState.errors.vendorSlug
                    ? [form.formState.errors.vendorSlug]
                    : vendorOutsideOwner
                      ? [{ message: 'Choose a vendor for this practice' }]
                      : []
                }
              />
            </Field>

            <Field data-invalid={form.formState.errors.contractType != null}>
              <FieldLabel>Contract type</FieldLabel>
              <Controller
                control={form.control}
                name="contractType"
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
                      {CONTRACT_TYPES.map((t) => (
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
                  form.formState.errors.contractType ? [form.formState.errors.contractType] : []
                }
              />
              {contract?.contractTypeUnknown != null ? (
                <FieldDescription>{contract.contractTypeUnknown}</FieldDescription>
              ) : null}
              {contractType !== 'insurance' && contract?.insuranceTypeUnknown != null ? (
                <FieldDescription>{contract.insuranceTypeUnknown}</FieldDescription>
              ) : null}
            </Field>

            {contractType === 'insurance' ? (
              <Field data-invalid={form.formState.errors.insuranceType != null}>
                <FieldLabel>Insurance type</FieldLabel>
                <Controller
                  control={form.control}
                  name="insuranceType"
                  render={({ field }) => (
                    <Select
                      value={field.value || UNSET}
                      onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                    >
                      <FieldSelectTrigger>
                        <SelectValue placeholder="Insurance type" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNSET}>Select insurance type</SelectItem>
                        {INSURANCE_TYPES.map((t) => (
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
                    form.formState.errors.insuranceType ? [form.formState.errors.insuranceType] : []
                  }
                />
                {contract?.insuranceTypeUnknown != null ? (
                  <FieldDescription>{contract.insuranceTypeUnknown}</FieldDescription>
                ) : null}
              </Field>
            ) : null}

            <Field>
              <FieldLabel>Description</FieldLabel>
              <FieldInput {...form.register('description')} />
            </Field>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>
                  {contractType === 'rent' && stepDrafts.length > 0 ? 'Base rent' : 'Amount'}
                </FieldLabel>
                <FieldInput type="number" step="0.01" {...form.register('amount')} />
                {contractType === 'rent' && stepDrafts.length > 0 ? (
                  <VendorContractFormRentHint
                    amountDollars={amountValue}
                    billingFrequency={billingFrequency ?? null}
                    steps={stepDrafts}
                    now={now}
                  />
                ) : null}
                <FieldError errors={[form.formState.errors.amount]} />
              </Field>
              <Field>
                <FieldLabel>Billing frequency</FieldLabel>
                <Controller
                  control={form.control}
                  name="billingFrequency"
                  render={({ field }) => (
                    <Select
                      value={field.value || UNSET}
                      onValueChange={(v) => field.onChange(v === UNSET ? '' : v)}
                    >
                      <FieldSelectTrigger>
                        <SelectValue placeholder="Frequency" />
                      </FieldSelectTrigger>
                      <SelectContent>
                        <SelectItem value={UNSET}>None</SelectItem>
                        {BILLING_FREQUENCIES.map((t) => (
                          <SelectItem key={t.key} value={t.key}>
                            {t.name}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                />
              </Field>
            </div>

            {contractType === 'rent' || stepDrafts.length > 0 ? (
              <VendorContractRentStepsEditor
                steps={stepDrafts}
                onChange={setStepDrafts}
                typeNote={
                  contractType !== 'rent' && stepDrafts.length > 0 ? RENT_STEP_TYPE_REFUSAL : null
                }
                frequencyNote={
                  contract != null &&
                  (billingFrequency ?? '') !== (contract.billingFrequency ?? '') &&
                  stepDrafts.length > 0
                    ? RENT_STEP_FREQUENCY_REFUSAL
                    : null
                }
              />
            ) : null}

            <div className="grid gap-4 sm:grid-cols-3">
              <Field>
                <FieldLabel>Start date</FieldLabel>
                <FieldInput type="date" {...form.register('startDate')} />
              </Field>
              <Field>
                <FieldLabel>End date</FieldLabel>
                <FieldInput type="date" {...form.register('endDate')} />
              </Field>
              <Field>
                <FieldLabel>Renewal date</FieldLabel>
                <FieldInput type="date" {...form.register('renewalDate')} />
              </Field>
            </div>

            <div className="flex items-center gap-2">
              <Controller
                control={form.control}
                name="autoRenew"
                render={({ field }) => (
                  <Checkbox
                    id="vc-auto-renew"
                    checked={field.value}
                    onCheckedChange={(v) => field.onChange(v === true)}
                  />
                )}
              />
              <Label htmlFor="vc-auto-renew" className="font-normal">
                Auto-renew
              </Label>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <Field>
                <FieldLabel>Cancellation notice (days)</FieldLabel>
                <FieldInput type="number" min="0" {...form.register('cancellationNoticeDays')} />
              </Field>
              <Field>
                <FieldLabel>Account number</FieldLabel>
                <FieldInput {...form.register('accountNumber')} />
              </Field>
            </div>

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
                          contract != null && field.value === contract.contactSlug
                            ? contactLabel(
                                contract.contactName,
                                contract.contactTitle,
                                contract.contactDeactivated,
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
                      {CONTRACT_STATUSES.map((t) => (
                        <SelectItem key={t.key} value={t.key}>
                          {t.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
            </Field>

            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={3} {...form.register('notes')} />
            </Field>

            {contract == null ? (
              <DocumentsStager
                value={staged}
                onChange={setStaged}
                disabled={pending}
                defaultDocumentType="contract"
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
                  ? contract == null
                    ? PENDING_ACTION.create
                    : PENDING_ACTION.save
                  : contract == null
                    ? 'Create contract'
                    : 'Save changes'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
