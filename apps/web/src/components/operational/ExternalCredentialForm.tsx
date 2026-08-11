import {
  useCreateExternalCredentialMutation,
  usePatchExternalCredentialMutation,
} from '@/hooks/useExternalCredentials'
import { createNotifyFormErrors } from '@/lib/formErrors'
import type {
  CreateExternalCredentialRequest,
  ExternalCredentialHostTypeKey,
  ExternalCredentialResponse,
  PatchExternalCredentialRequest,
} from '@quiver/types'
import {
  externalCredentialFormSchema,
  externalCredentialMetadataFormSchema,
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
import { FieldControlBind, FieldInput, FieldTextarea } from '@/components/forms/fieldControls'
import { Field, FieldError, FieldGroup, FieldLabel } from '@quiver/core-ui/components/ui/field'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from '@quiver/core-ui/components/ui/input-group'
import { Eye, EyeOff } from 'lucide-react'
import { useForm, type Resolver } from 'react-hook-form'
import { toast } from 'sonner'
import { useEffect, useState } from 'react'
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

function fromCredential(c: ExternalCredentialResponse): EditFormInput {
  return {
    label: c.label,
    portalUrl: c.portalUrl ?? '',
    username: c.username ?? '',
    notes: c.notes ?? '',
  }
}

function toCreateBody(
  hostType: ExternalCredentialHostTypeKey,
  hostSlug: string,
  values: CreateFormOutput,
): CreateExternalCredentialRequest {
  return {
    hostType,
    hostSlug,
    label: values.label.trim(),
    portalUrl: emptyToNull(values.portalUrl),
    username: emptyToNull(values.username),
    password: values.password,
    notes: emptyToNull(values.notes),
  }
}

function toPatchBody(values: EditFormOutput): PatchExternalCredentialRequest {
  return {
    label: values.label.trim(),
    portalUrl: emptyToNull(values.portalUrl),
    username: emptyToNull(values.username),
    notes: emptyToNull(values.notes),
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
  const createMut = useCreateExternalCredentialMutation()
  const [showPassword, setShowPassword] = useState(false)
  const form = useForm<CreateFormInput, unknown, CreateFormOutput>({
    resolver: zodResolver(externalCredentialFormSchema) as Resolver<
      CreateFormInput,
      unknown,
      CreateFormOutput
    >,
    defaultValues: emptyCreateDefaults(),
  })

  useEffect(() => {
    if (!open) return
    form.reset(emptyCreateDefaults())
    setShowPassword(false)
  }, [open, form])

  async function onSubmit(values: CreateFormOutput) {
    try {
      await createMut.mutateAsync(toCreateBody(hostType, hostSlug, values))
      toast.success('Credential saved.')
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof ApiError ? (e.detail ?? e.title) : 'Could not save credential.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add external credential</DialogTitle>
          <DialogDescription>
            Store a portal username and password securely. Update Quiver after changing the
            password on the vendor site.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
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
  const patchMut = usePatchExternalCredentialMutation()
  const form = useForm<EditFormInput, unknown, EditFormOutput>({
    resolver: zodResolver(externalCredentialMetadataFormSchema) as Resolver<
      EditFormInput,
      unknown,
      EditFormOutput
    >,
    defaultValues: fromCredential(credential),
  })

  useEffect(() => {
    if (!open) return
    form.reset(fromCredential(credential))
  }, [open, credential, form])

  async function onSubmit(values: EditFormOutput) {
    try {
      await patchMut.mutateAsync({ slug: credential.slug, body: toPatchBody(values) })
      toast.success('Credential updated.')
      onOpenChange(false)
    } catch (e) {
      toast.error(e instanceof ApiError ? (e.detail ?? e.title) : 'Could not update credential.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Edit credential</DialogTitle>
          <DialogDescription>
            Update label, portal URL, username, or notes. Use Rotate to change the password.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)}
          className="space-y-4"
        >
          <FieldGroup>
            <Field data-invalid={form.formState.errors.label != null}>
              <FieldLabel>Label</FieldLabel>
              <FieldInput autoComplete="off" {...form.register('label')} />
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
            <Field>
              <FieldLabel>Notes</FieldLabel>
              <FieldTextarea rows={2} {...form.register('notes')} />
            </Field>
          </FieldGroup>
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
    return (
      <EditCredentialForm open={open} onOpenChange={onOpenChange} credential={credential} />
    )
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
