import { CredentialTypeSelect } from '@/components/operational/CredentialTypeSelect'
import {
  ExternalCredentialCreateTextFields,
  ExternalCredentialEditTextFields,
  actionableCredentialError,
  emptyToNull,
} from '@/components/operational/ExternalCredentialFormFields'
import {
  LinkedContractSelect,
  type LinkedContractSelection,
} from '@/components/operational/LinkedContractSelect'
import { eligibleContractsForCredentialHost } from '@/components/operational/linkedContractOptions'
import {
  useCreateExternalCredentialMutation,
  usePatchExternalCredentialMutation,
} from '@/hooks/useExternalCredentials'
import { useLocationsList } from '@/hooks/useLocations'
import { useSessionQuery } from '@/hooks/useSession'
import { useVendorContractsList } from '@/hooks/useVendorContracts'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  CreateExternalCredentialRequest,
  CredentialTypeKey,
  ExternalCredentialHostTypeKey,
  ExternalCredentialResponse,
  PatchExternalCredentialRequest,
} from '@quiver/types'
import { externalCredentialFormSchema, externalCredentialMetadataFormSchema } from '@quiver/types'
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
type EditFormInput = z.input<typeof externalCredentialMetadataFormSchema>
type EditFormOutput = z.output<typeof externalCredentialMetadataFormSchema>

type ExternalCredentialFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
  /** When set, edit-metadata mode; otherwise create. */
  credential: ExternalCredentialResponse | null
}

function emptyCreateDefaults(): CreateFormInput {
  return { credentialType: '', label: '', portalUrl: '', username: '', password: '', notes: '' }
}

function fromCredential(c: ExternalCredentialResponse): EditFormInput {
  return {
    credentialType: c.credentialType ?? '',
    label: c.label,
    portalUrl: c.portalUrl ?? '',
    username: c.username ?? '',
    notes: c.notes ?? '',
  }
}

function CreateCredentialForm({
  open,
  onOpenChange,
  hostType,
  hostSlug,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  hostType: ExternalCredentialHostTypeKey
  hostSlug: string
}) {
  const canLinkContract = hostType === 'org' || hostType === 'location'
  const { data: session } = useSessionQuery()
  const locationsQuery = useLocationsList(
    { includeDeactivated: false },
    open && hostType === 'location',
  )
  const contractsQuery = useVendorContractsList(
    { includeDeactivated: false },
    { enabled: open && canLinkContract },
  )
  const createMut = useCreateExternalCredentialMutation()
  const [showPassword, setShowPassword] = useState(false)
  const [linkedSelection, setLinkedSelection] = useState<LinkedContractSelection>({ kind: 'none' })
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<CreateFormInput, unknown, CreateFormOutput>({
    resolver: zodResolver(externalCredentialFormSchema) as Resolver<
      CreateFormInput,
      unknown,
      CreateFormOutput
    >,
    defaultValues: emptyCreateDefaults(),
  })

  const targetOrgId = useMemo(() => {
    if (hostType === 'location') {
      return (locationsQuery.data ?? []).find((l) => l.slug === hostSlug)?.orgId ?? null
    }
    return session?.principal.orgId ?? null
  }, [hostType, hostSlug, locationsQuery.data, session?.principal.orgId])

  const eligibleContracts = useMemo(() => {
    if (!canLinkContract) return []
    return eligibleContractsForCredentialHost(
      contractsQuery.data ?? [],
      targetOrgId,
      hostType,
      hostType === 'location' ? hostSlug : null,
    )
  }, [canLinkContract, contractsQuery.data, targetOrgId, hostType, hostSlug])

  useEffect(() => {
    if (!open) return
    form.reset(emptyCreateDefaults())
    setShowPassword(false)
    setLinkedSelection({ kind: 'none' })
    setSubmitError(null)
  }, [open, form])

  async function onSubmit(values: CreateFormOutput) {
    setSubmitError(null)
    const body: CreateExternalCredentialRequest = {
      hostType,
      hostSlug,
      credentialType: values.credentialType as CredentialTypeKey,
      ...(canLinkContract && linkedSelection.kind === 'slug'
        ? { linkedContractSlug: linkedSelection.slug }
        : {}),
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
            Store a portal username and password securely. Update Quiver after changing the password
            on the vendor site.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          {hostType === 'vendor_contract' ? (
            <p className="text-muted-foreground text-xs">
              This credential is hosted on this contract.
            </p>
          ) : null}
          <FieldGroup>
            <CredentialTypeSelect
              id="ec-create-type"
              value={form.watch('credentialType')}
              onChange={(next) => form.setValue('credentialType', next, { shouldValidate: true })}
              errorMessage={form.formState.errors.credentialType?.message}
            />
            {canLinkContract ? (
              <LinkedContractSelect
                id="ec-create-linked-contract"
                eligibleContracts={eligibleContracts}
                selection={linkedSelection}
                onChange={setLinkedSelection}
              />
            ) : null}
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
            <Button type="submit" disabled={createMut.isPending}>
              {createMut.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

function EditCredentialForm({
  open,
  onOpenChange,
  credential,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
  credential: ExternalCredentialResponse
}) {
  const canLinkContract = credential.hostType === 'org' || credential.hostType === 'location'
  const contractsQuery = useVendorContractsList(
    { includeDeactivated: true },
    { enabled: open && canLinkContract },
  )
  const patchMut = usePatchExternalCredentialMutation()
  const [linkedSelection, setLinkedSelection] = useState<LinkedContractSelection>({
    kind: 'unchanged',
  })
  const [submitError, setSubmitError] = useState<string | null>(null)

  const form = useForm<EditFormInput, unknown, EditFormOutput>({
    resolver: zodResolver(externalCredentialMetadataFormSchema) as Resolver<
      EditFormInput,
      unknown,
      EditFormOutput
    >,
    defaultValues: fromCredential(credential),
  })

  const allContractsBySlug = useMemo(
    () => new Map((contractsQuery.data ?? []).map((c) => [c.slug, c])),
    [contractsQuery.data],
  )
  const eligibleContracts = useMemo(() => {
    if (!canLinkContract) return []
    return eligibleContractsForCredentialHost(
      contractsQuery.data ?? [],
      credential.orgId,
      credential.hostType === 'location' ? 'location' : 'org',
      credential.hostType === 'location' ? credential.hostSlug : null,
    )
  }, [
    canLinkContract,
    contractsQuery.data,
    credential.orgId,
    credential.hostType,
    credential.hostSlug,
  ])

  useEffect(() => {
    if (!open) return
    form.reset(fromCredential(credential))
    setLinkedSelection({ kind: 'unchanged' })
    setSubmitError(null)
  }, [open, credential, form])

  async function onSubmit(values: EditFormOutput) {
    setSubmitError(null)
    const body: PatchExternalCredentialRequest = {
      label: values.label.trim(),
      portalUrl: emptyToNull(values.portalUrl),
      username: emptyToNull(values.username),
      notes: emptyToNull(values.notes),
    }
    const nextType = values.credentialType ?? ''
    if (nextType !== '' && nextType !== (credential.credentialType ?? '')) {
      body.credentialType = nextType as CredentialTypeKey
    }
    if (canLinkContract) {
      if (linkedSelection.kind === 'none' && credential.linkedContract != null) {
        body.linkedContractSlug = null
      } else if (
        linkedSelection.kind === 'slug' &&
        (credential.linkedContract?.visible !== true ||
          linkedSelection.slug !== credential.linkedContract.slug)
      ) {
        body.linkedContractSlug = linkedSelection.slug
      }
    }
    try {
      await patchMut.mutateAsync({ slug: credential.slug, body })
      toast.success('Credential updated.')
      onOpenChange(false)
    } catch (e) {
      const msg = actionableCredentialError(e, 'Could not update credential.')
      setSubmitError(msg)
      toast.error(msg)
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit credential</DialogTitle>
          <DialogDescription>
            Update type, contract link, label, portal URL, username, or notes. Use Rotate to change
            the password.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <CredentialTypeSelect
              id="ec-edit-type"
              value={form.watch('credentialType') ?? ''}
              onChange={(next) => form.setValue('credentialType', next, { shouldValidate: true })}
              unknownLabel={credential.credentialTypeUnknown}
              required={false}
              errorMessage={form.formState.errors.credentialType?.message}
            />
            {canLinkContract ? (
              <LinkedContractSelect
                id="ec-edit-linked-contract"
                eligibleContracts={eligibleContracts}
                allContractsBySlug={allContractsBySlug}
                existingLink={credential.linkedContract}
                selection={linkedSelection}
                onChange={setLinkedSelection}
              />
            ) : null}
            <ExternalCredentialEditTextFields
              register={form.register}
              errors={form.formState.errors}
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
            <Button type="submit" disabled={patchMut.isPending}>
              {patchMut.isPending ? 'Saving…' : 'Save'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

/**
 * Create or edit-metadata dialog for an external credential on a host.
 */
export function ExternalCredentialForm({
  open,
  onOpenChange,
  hostType,
  hostSlug,
  credential,
}: ExternalCredentialFormProps) {
  if (credential != null) {
    return <EditCredentialForm open={open} onOpenChange={onOpenChange} credential={credential} />
  }
  return (
    <CreateCredentialForm
      open={open}
      onOpenChange={onOpenChange}
      hostType={hostType}
      hostSlug={hostSlug}
    />
  )
}
