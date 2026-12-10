import {
  AddExternalCredentialTargetFields,
  type OtherHostType,
  type PracticeOrLocationOption,
  type TargetMode,
} from '@/components/operational/AddExternalCredentialTargetFields'
import { CredentialTypeSelect } from '@/components/operational/CredentialTypeSelect'
import {
  ExternalCredentialCreateTextFields,
  actionableCredentialError,
  emptyToNull,
} from '@/components/operational/ExternalCredentialFormFields'
import type { LinkedContractSelection } from '@/components/operational/LinkedContractSelect'
import { licenseTypeName } from '@/components/operational/catalogTypeName'
import { eligibleContractsForCredentialHost } from '@/components/operational/linkedContractOptions'
import { useEquipmentList } from '@/hooks/useEquipment'
import { useCreateExternalCredentialMutation } from '@/hooks/useExternalCredentials'
import { useLocationsList } from '@/hooks/useLocations'
import { useOpsLicensesList } from '@/hooks/useOpsLicenses'
import { useOpsScopePracticesQuery } from '@/hooks/useOpsScopePractices'
import { useSessionQuery } from '@/hooks/useSession'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { useVendorsList } from '@/hooks/useVendors'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { pickShell } from '@/shells/pickShell'
import type {
  CreateExternalCredentialRequest,
  CredentialTypeKey,
  EquipmentResponse,
  ExternalCredentialHostTypeKey,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  externalCredentialFormSchema,
} from '@quiver/types'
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
import { FieldGroup } from '@quiver/core-ui/components/ui/field'
import { useEffect, useMemo, useState } from 'react'
import { useForm, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import type { z } from 'zod'

type CreateFormInput = z.input<typeof externalCredentialFormSchema>
type CreateFormOutput = z.output<typeof externalCredentialFormSchema>

function equipmentLabel(e: EquipmentResponse): string {
  const typeName =
    e.category === 'audiology'
      ? (AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
      : (BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  const name = parts.length > 0 ? parts.join(' ') : typeName
  return e.serialNumber != null && e.serialNumber.length > 0 ? `${name} (${e.serialNumber})` : name
}

function emptyCreateDefaults(): CreateFormInput {
  return { credentialType: '', label: '', portalUrl: '', username: '', password: '', notes: '' }
}

type AddExternalCredentialDialogProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AddExternalCredentialDialog({
  open,
  onOpenChange,
}: AddExternalCredentialDialogProps) {
  const { data: session } = useSessionQuery()
  const principal = session?.principal
  const practiceContext =
    principal != null && pickShell(principal, session?.impersonation ?? null) === 'practice'
  const isUnitScoped = principal?.nonclinicalScopeKind === 'units'

  const createMut = useCreateExternalCredentialMutation()
  const practicesQuery = useOpsScopePracticesQuery(open && principal != null && !practiceContext)
  const locationsQuery = useLocationsList({ includeDeactivated: false }, open)
  const contractsQuery = useVendorContractsList({ includeDeactivated: false }, { enabled: open })
  const equipmentQuery = useEquipmentList({ includeDeactivated: false })
  const licensesQuery = useOpsLicensesList({ includeDeactivated: false })
  const vendorsQuery = useVendorsList({ includeDeactivated: false })

  const [mode, setMode] = useState<TargetMode>('practice_or_location')
  const [practiceOrLocValue, setPracticeOrLocValue] = useState('')
  const [otherHostType, setOtherHostType] = useState<OtherHostType>('vendor')
  const [otherHostSlug, setOtherHostSlug] = useState('')
  const [linkedSelection, setLinkedSelection] = useState<LinkedContractSelection>({ kind: 'none' })
  const [showPassword, setShowPassword] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<CreateFormInput, unknown, CreateFormOutput>({
    resolver: zodResolver(externalCredentialFormSchema) as Resolver<
      CreateFormInput,
      unknown,
      CreateFormOutput
    >,
    defaultValues: emptyCreateDefaults(),
  })

  const practiceOrLocationOptions = useMemo((): PracticeOrLocationOption[] => {
    const out: PracticeOrLocationOption[] = []
    if (!isUnitScoped) {
      if (practiceContext && principal != null) {
        out.push({
          value: `org:${principal.orgSlug}`,
          hostType: 'org',
          hostSlug: principal.orgSlug,
          orgId: principal.orgId,
          label: 'Practice (all locations)',
        })
      } else {
        for (const p of practicesQuery.data?.practices ?? []) {
          out.push({
            value: `org:${p.orgSlug}`,
            hostType: 'org',
            hostSlug: p.orgSlug,
            orgId: p.orgId,
            label: `${p.name} (Practice)`,
          })
        }
      }
    }
    for (const l of locationsQuery.data ?? []) {
      out.push({
        value: `location:${l.slug}`,
        hostType: 'location',
        hostSlug: l.slug,
        orgId: l.orgId,
        label: `${l.name} (Location)`,
      })
    }
    return out
  }, [
    isUnitScoped,
    practiceContext,
    principal,
    practicesQuery.data?.practices,
    locationsQuery.data,
  ])

  const selectedPracticeOrLoc =
    practiceOrLocationOptions.find((o) => o.value === practiceOrLocValue) ?? null

  const otherHostOptions = useMemo(() => {
    if (otherHostType === 'equipment') {
      return (equipmentQuery.data ?? []).map((e) => ({ slug: e.slug, label: equipmentLabel(e) }))
    }
    if (otherHostType === 'ops_license') {
      return (licensesQuery.data ?? []).map((l) => ({
        slug: l.slug,
        label: `${licenseTypeName(l.licenseType, l.licenseTypeUnknown)} — ${l.licenseNumber}`,
      }))
    }
    return (vendorsQuery.data ?? []).map((v) => ({ slug: v.slug, label: v.name }))
  }, [otherHostType, equipmentQuery.data, licensesQuery.data, vendorsQuery.data])

  const eligibleContracts = useMemo(() => {
    if (mode !== 'practice_or_location' || selectedPracticeOrLoc == null) return []
    return eligibleContractsForCredentialHost(
      contractsQuery.data ?? [],
      selectedPracticeOrLoc.orgId,
      selectedPracticeOrLoc.hostType,
      selectedPracticeOrLoc.hostType === 'location' ? selectedPracticeOrLoc.hostSlug : null,
    )
  }, [mode, selectedPracticeOrLoc, contractsQuery.data])

  useEffect(() => {
    if (!open) return
    form.reset(emptyCreateDefaults())
    setMode('practice_or_location')
    setLinkedSelection({ kind: 'none' })
    setShowPassword(false)
    setSubmitError(null)
  }, [open, form])

  useEffect(() => {
    if (!open || mode !== 'practice_or_location') return
    if (
      practiceOrLocValue !== '' &&
      practiceOrLocationOptions.some((o) => o.value === practiceOrLocValue)
    ) {
      return
    }
    setPracticeOrLocValue(practiceOrLocationOptions[0]?.value ?? '')
  }, [open, mode, practiceOrLocValue, practiceOrLocationOptions])

  useEffect(() => {
    if (
      linkedSelection.kind === 'slug' &&
      !eligibleContracts.some((c) => c.slug === linkedSelection.slug)
    ) {
      setLinkedSelection({ kind: 'none' })
    }
  }, [eligibleContracts, linkedSelection])

  useEffect(() => {
    if (!open || mode !== 'other_record') return
    if (otherHostSlug !== '' && otherHostOptions.some((o) => o.slug === otherHostSlug)) return
    setOtherHostSlug(otherHostOptions.length === 1 ? otherHostOptions[0]!.slug : '')
  }, [open, mode, otherHostSlug, otherHostOptions])

  const resolvedHostType: ExternalCredentialHostTypeKey =
    mode === 'practice_or_location' ? (selectedPracticeOrLoc?.hostType ?? 'org') : otherHostType
  const resolvedHostSlug =
    mode === 'practice_or_location' ? (selectedPracticeOrLoc?.hostSlug ?? '') : otherHostSlug

  async function onSubmit(values: CreateFormOutput) {
    setSubmitError(null)
    if (resolvedHostSlug.length === 0) {
      toast.error('Choose what this credential is associated with.')
      return
    }
    const linkedSlug =
      mode === 'practice_or_location' && linkedSelection.kind === 'slug'
        ? linkedSelection.slug
        : null
    const body: CreateExternalCredentialRequest = {
      hostType: resolvedHostType,
      hostSlug: resolvedHostSlug,
      credentialType: values.credentialType as CredentialTypeKey,
      ...(linkedSlug != null ? { linkedContractSlug: linkedSlug } : {}),
      label: values.label.trim(),
      portalUrl: emptyToNull(values.portalUrl),
      username: emptyToNull(values.username),
      password: values.password,
      notes: emptyToNull(values.notes),
    }
    try {
      await createMut.mutateAsync(body)
      toast.success('Credential saved.')
      onOpenChange(false)
    } catch (e) {
      const msg = actionableCredentialError(e, 'Could not save credential.')
      setSubmitError(msg)
      toast.error(msg)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add external credential</DialogTitle>
          <DialogDescription>
            Store a portal username and password securely for a practice, location, or operational
            record.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <AddExternalCredentialTargetFields
            mode={mode}
            onModeChange={setMode}
            practiceOrLocationOptions={practiceOrLocationOptions}
            practiceOrLocValue={practiceOrLocValue}
            onPracticeOrLocChange={setPracticeOrLocValue}
            eligibleContracts={eligibleContracts}
            linkedSelection={linkedSelection}
            onLinkedSelectionChange={setLinkedSelection}
            hasSelectedPracticeOrLoc={selectedPracticeOrLoc != null}
            otherHostType={otherHostType}
            onOtherHostTypeChange={setOtherHostType}
            otherHostOptions={otherHostOptions}
            otherHostSlug={otherHostSlug}
            onOtherHostSlugChange={setOtherHostSlug}
          />

          <FieldGroup>
            <CredentialTypeSelect
              id="cred-type-dialog"
              value={form.watch('credentialType')}
              onChange={(next) => form.setValue('credentialType', next, { shouldValidate: true })}
              errorMessage={form.formState.errors.credentialType?.message}
            />
            <ExternalCredentialCreateTextFields
              register={form.register}
              errors={form.formState.errors}
              showPassword={showPassword}
              onTogglePassword={() => setShowPassword((v) => !v)}
            />
          </FieldGroup>

          {submitError != null ? (
            <p className="text-destructive text-sm" role="alert">
              {submitError}
            </p>
          ) : null}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={createMut.isPending || resolvedHostSlug.length === 0}>
              {createMut.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
