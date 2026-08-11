import { FieldControlBind, FieldInput, FieldTextarea } from '@/components/forms/fieldControls'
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
  EquipmentResponse,
  ExternalCredentialHostTypeKey,
} from '@quiver/types'
import {
  AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY,
  BUSINESS_EQUIPMENT_TYPE_BY_KEY,
  CONTRACT_TYPE_BY_KEY,
  EXTERNAL_CREDENTIAL_HOST_TYPES,
  externalCredentialFormSchema,
  LICENSE_TYPE_BY_KEY,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { ApiError } from '@quiver/api-client'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@quiver/core-ui/components/ui/input-group'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { useForm, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import type { z } from 'zod'

type CreateFormInput = z.input<typeof externalCredentialFormSchema>
type CreateFormOutput = z.output<typeof externalCredentialFormSchema>

type HostOption = { slug: string; label: string }

function equipmentLabel(e: EquipmentResponse): string {
  const typeName =
    e.category === 'audiology'
      ? (AUDIOLOGY_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
      : (BUSINESS_EQUIPMENT_TYPE_BY_KEY.get(e.equipmentType)?.name ?? e.equipmentType)
  const parts = [e.make, e.model].filter((p): p is string => p != null && p.length > 0)
  const name = parts.length > 0 ? parts.join(' ') : typeName
  return e.serialNumber != null && e.serialNumber.length > 0 ? `${name} (${e.serialNumber})` : name
}

function hostTypeLabel(hostType: ExternalCredentialHostTypeKey, practiceContext: boolean): string {
  if (hostType === 'org') return practiceContext ? 'Practice' : 'Organization'
  return EXTERNAL_CREDENTIAL_HOST_TYPES.find((t) => t.key === hostType)?.name ?? hostType
}

function emptyToNull(s: string | null | undefined): string | null {
  if (s == null) return null
  const t = s.trim()
  return t.length === 0 ? null : t
}

function emptyCreateDefaults(): CreateFormInput {
  return {
    label: '',
    portalUrl: '',
    username: '',
    password: '',
    notes: '',
  }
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
  const currentOrgSlug = principal?.orgSlug ?? ''

  const createMut = useCreateExternalCredentialMutation()
  const practicesQuery = useOpsScopePracticesQuery(open && !practiceContext)
  const locationsQuery = useLocationsList({ includeDeactivated: false })
  const equipmentQuery = useEquipmentList({ includeDeactivated: false })
  const contractsQuery = useVendorContractsList({ includeDeactivated: false })
  const licensesQuery = useOpsLicensesList({ includeDeactivated: false })
  const vendorsQuery = useVendorsList({ includeDeactivated: false })

  const [hostType, setHostType] = useState<ExternalCredentialHostTypeKey>('org')
  const [hostSlug, setHostSlug] = useState('')
  const [showPassword, setShowPassword] = useState(false)

  const showHostPicker = !(practiceContext && hostType === 'org')

  const form = useForm<CreateFormInput, unknown, CreateFormOutput>({
    resolver: zodResolver(externalCredentialFormSchema) as Resolver<
      CreateFormInput,
      unknown,
      CreateFormOutput
    >,
    defaultValues: emptyCreateDefaults(),
  })

  const vendorNameBySlug = useMemo(() => {
    const map = new Map<string, string>()
    for (const v of vendorsQuery.data ?? []) {
      map.set(v.slug, v.name)
    }
    return map
  }, [vendorsQuery.data])

  const hostOptions = useMemo((): HostOption[] => {
    switch (hostType) {
      case 'org':
        if (practiceContext) {
          return currentOrgSlug.length > 0 ? [{ slug: currentOrgSlug, label: currentOrgSlug }] : []
        }
        return (practicesQuery.data?.practices ?? []).map((p) => ({
          slug: p.orgSlug,
          label: p.name,
        }))
      case 'location':
        return (locationsQuery.data ?? []).map((l) => ({ slug: l.slug, label: l.name }))
      case 'equipment':
        return (equipmentQuery.data ?? []).map((e) => ({
          slug: e.slug,
          label: equipmentLabel(e),
        }))
      case 'vendor_contract':
        return (contractsQuery.data ?? []).map((c) => {
          const typeName = CONTRACT_TYPE_BY_KEY.get(c.contractType)?.name ?? c.contractType
          const vendor = vendorNameBySlug.get(c.vendorSlug) ?? c.vendorSlug
          return { slug: c.slug, label: `${typeName} — ${vendor}` }
        })
      case 'ops_license':
        return (licensesQuery.data ?? []).map((l) => {
          const typeName = LICENSE_TYPE_BY_KEY.get(l.licenseType)?.name ?? l.licenseType
          return { slug: l.slug, label: `${typeName} — ${l.licenseNumber}` }
        })
      case 'vendor':
        return (vendorsQuery.data ?? []).map((v) => ({ slug: v.slug, label: v.name }))
      default:
        return []
    }
  }, [
    hostType,
    practiceContext,
    currentOrgSlug,
    practicesQuery.data?.practices,
    locationsQuery.data,
    equipmentQuery.data,
    contractsQuery.data,
    licensesQuery.data,
    vendorsQuery.data,
    vendorNameBySlug,
  ])

  const resolvedHostSlug =
    practiceContext && hostType === 'org' ? currentOrgSlug : hostSlug

  useEffect(() => {
    if (!open) return
    form.reset(emptyCreateDefaults())
    setShowPassword(false)
  }, [open, form])

  useEffect(() => {
    if (!open) return
    if (practiceContext && hostType === 'org') {
      setHostSlug(currentOrgSlug)
      return
    }
    if (hostOptions.length === 1) {
      setHostSlug(hostOptions[0]!.slug)
      return
    }
    if (hostSlug !== '' && hostOptions.some((o) => o.slug === hostSlug)) return
    setHostSlug('')
  }, [open, hostOptions, hostSlug, practiceContext, hostType, currentOrgSlug])

  function resetHost() {
    setHostType('org')
    setHostSlug(practiceContext ? currentOrgSlug : '')
  }

  async function onSubmit(values: CreateFormOutput) {
    if (resolvedHostSlug.length === 0) {
      toast.error('Choose what this credential is associated with.')
      return
    }
    const body: CreateExternalCredentialRequest = {
      hostType,
      hostSlug: resolvedHostSlug,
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
      resetHost()
    } catch (e) {
      toast.error(e instanceof ApiError ? (e.detail ?? e.title) : 'Could not save credential.')
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) resetHost()
      }}
    >
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add external credential</DialogTitle>
          <DialogDescription>
            Store a portal username and password securely. Choose what the login is associated
            with.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <div className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="cred-host-type">Associated with</Label>
              <Select
                value={hostType}
                onValueChange={(v) => {
                  setHostType(v as ExternalCredentialHostTypeKey)
                  setHostSlug('')
                }}
              >
                <SelectTrigger id="cred-host-type">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {EXTERNAL_CREDENTIAL_HOST_TYPES.map((t) => (
                    <SelectItem key={t.key} value={t.key}>
                      {hostTypeLabel(t.key, practiceContext)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {showHostPicker ? (
              <div className="grid gap-2">
                <Label htmlFor="cred-host">{hostTypeLabel(hostType, practiceContext)}</Label>
                <Select value={hostSlug === '' ? undefined : hostSlug} onValueChange={setHostSlug}>
                  <SelectTrigger id="cred-host">
                    <SelectValue
                      placeholder={hostOptions.length === 0 ? 'No options available' : 'Select…'}
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {hostOptions.map((o) => (
                      <SelectItem key={o.slug} value={o.slug}>
                        {o.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          <FieldGroup>
            <Field data-invalid={form.formState.errors.label != null}>
              <FieldLabel>Description</FieldLabel>
              <FieldInput
                placeholder="Warranty portal"
                autoComplete="off"
                {...form.register('label')}
              />
              <FieldError
                errors={form.formState.errors.label ? [form.formState.errors.label] : []}
              />
            </Field>
            <Field>
              <FieldLabel>Portal URL</FieldLabel>
              <FieldInput
                placeholder="https://"
                autoComplete="off"
                {...form.register('portalUrl')}
              />
            </Field>
            <Field>
              <FieldLabel>Username</FieldLabel>
              <FieldInput autoComplete="off" {...form.register('username')} />
            </Field>
            <Field data-invalid={form.formState.errors.password != null}>
              <FieldLabel>Password</FieldLabel>
              <FieldControlBind>
                {(control) => (
                  <InputGroup>
                    <InputGroupInput
                      {...control}
                      type={showPassword ? 'text' : 'password'}
                      autoComplete="new-password"
                      {...form.register('password')}
                    />
                    <InputGroupAddon align="inline-end">
                      <InputGroupButton
                        type="button"
                        size="icon-xs"
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        aria-pressed={showPassword}
                        onClick={() => setShowPassword((v) => !v)}
                      >
                        {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                      </InputGroupButton>
                    </InputGroupAddon>
                  </InputGroup>
                )}
              </FieldControlBind>
              <FieldError
                errors={form.formState.errors.password ? [form.formState.errors.password] : []}
              />
            </Field>
            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={2} {...form.register('notes')} />
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={createMut.isPending || resolvedHostSlug.length === 0}
            >
              {createMut.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
