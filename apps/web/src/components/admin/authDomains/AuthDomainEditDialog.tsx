import { DiffList, type DiffEntry } from '@/components/common/DiffList'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  AuthDomainProviderTypeValue,
  AuthDomainResponse,
  EditAuthDomainFormValues,
} from '@quiver/types'
import {
  buildProviderConfig,
  DEFAULT_OIDC_AUTHORIZE_SCOPES,
  editAuthDomainFormSchema,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Separator } from '@quiver/core-ui/components/ui/separator'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { useEffect, useMemo } from 'react'
import { Controller, useForm, type UseFormReturn } from 'react-hook-form'
import { toast } from 'sonner'
import { isOidcProvider, isSamlProvider } from '@/lib/authDomainProviders'
import { ProviderConfigFields } from './ProviderConfigFields'

type AuthDomainEditDialogProps = {
  authDomain: AuthDomainResponse
  open: boolean
  onOpenChange: (open: boolean) => void
}

function asString(value: unknown): string {
  if (value == null) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  return String(value)
}

function defaultsFromDomain(d: AuthDomainResponse): EditAuthDomainFormValues {
  const cfg = d.providerConfig
  const providerType = d.providerType as AuthDomainProviderTypeValue
  return {
    providerType,
    clientId: asString(cfg.client_id),
    clientSecret: '',
    oidcIssuer: asString(cfg.oidc_issuer),
    authorizeScopes: asString(cfg.authorize_scopes) || DEFAULT_OIDC_AUTHORIZE_SCOPES,
    metadataUrl: asString(cfg.metadata_url),
    metadataXml: asString(cfg.metadata_xml),
    idpSignout: cfg.idp_signout === true,
    allowJitProvisioning: d.allowJitProvisioning,
    emailOtpLoginEnabled: d.emailOtpLoginEnabled ?? false,
  }
}

function diffEntries(
  before: EditAuthDomainFormValues,
  after: EditAuthDomainFormValues,
): DiffEntry[] {
  const isOidc = isOidcProvider(after.providerType)
  const isSaml = isSamlProvider(after.providerType)
  const entries: DiffEntry[] = []
  if (isOidc) {
    entries.push({
      label: 'Client ID',
      before: before.clientId ?? '',
      after: after.clientId ?? '',
    })
    entries.push({
      label: 'Client secret',
      before: before.clientSecret != null && before.clientSecret.length > 0 ? '••••' : '',
      after: after.clientSecret != null && after.clientSecret.length > 0 ? '•••• (rotated)' : '',
    })
    entries.push({
      label: 'OIDC issuer',
      before: before.oidcIssuer ?? '',
      after: after.oidcIssuer ?? '',
    })
    entries.push({
      label: 'Authorize scopes',
      before: before.authorizeScopes ?? '',
      after: after.authorizeScopes ?? '',
    })
  }
  if (isSaml) {
    entries.push({
      label: 'Metadata URL',
      before: before.metadataUrl ?? '',
      after: after.metadataUrl ?? '',
    })
    entries.push({
      label: 'Metadata XML',
      before: (before.metadataXml ?? '').length > 0 ? '<pasted>' : '',
      after: (after.metadataXml ?? '').length > 0 ? '<pasted>' : '',
    })
    entries.push({
      label: 'IdP-initiated sign-out',
      before: before.idpSignout === true ? 'enabled' : 'disabled',
      after: after.idpSignout === true ? 'enabled' : 'disabled',
    })
  }
  entries.push({
    label: 'JIT provisioning',
    before: before.allowJitProvisioning === true ? 'enabled' : 'disabled',
    after: after.allowJitProvisioning === true ? 'enabled' : 'disabled',
  })
  if (after.providerType === 'cognito_native') {
    entries.push({
      label: 'Email OTP sign-in',
      before: before.emailOtpLoginEnabled === true ? 'enabled' : 'disabled',
      after: after.emailOtpLoginEnabled === true ? 'enabled' : 'disabled',
    })
  }
  return entries
}

export function AuthDomainEditDialog({
  authDomain,
  open,
  onOpenChange,
}: AuthDomainEditDialogProps) {
  const initial = useMemo(() => defaultsFromDomain(authDomain), [authDomain])
  const form: UseFormReturn<EditAuthDomainFormValues> = useForm<EditAuthDomainFormValues>({
    resolver: zodResolver(editAuthDomainFormSchema),
    defaultValues: initial,
  })

  useEffect(() => {
    if (open) {
      form.reset(initial)
    }
  }, [open, initial, form])

  const watched = form.watch()
  const entries = useMemo(() => diffEntries(initial, watched), [initial, watched])

  const client = useApiClient()
  const qc = useQueryClient()

  const editMut = useMutation({
    mutationFn: (values: EditAuthDomainFormValues) =>
      client.authDomains.patch(authDomain.slug, {
        providerConfig: buildProviderConfig(values),
        allowJitProvisioning: values.allowJitProvisioning ?? false,
        ...(authDomain.providerType === 'cognito_native'
          ? { emailOtpLoginEnabled: values.emailOtpLoginEnabled ?? false }
          : {}),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['auth-domains'] })
      await qc.invalidateQueries({ queryKey: ['auth-domain', authDomain.slug] })
      toast.success('Auth domain updated.')
      onOpenChange(false)
    },
    onError: () => {
      toast.error('Could not update auth domain.')
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(90vh,900px)] max-w-[min(96vw,960px)] overflow-y-auto sm:max-w-4xl">
        <DialogHeader>
          <DialogTitle>Edit auth domain</DialogTitle>
          <DialogDescription>
            Changes are written to the local row and synced to the corresponding Cognito identity
            provider.
          </DialogDescription>
        </DialogHeader>
        <form
          className="flex flex-col gap-4"
          onSubmit={form.handleSubmit(
            (values) => editMut.mutate(values),
            createNotifyFormErrors(form),
          )}
        >
          <ProviderConfigFields
            providerType={watched.providerType}
            register={
              form.register as unknown as Parameters<typeof ProviderConfigFields>[0]['register']
            }
            control={
              form.control as unknown as Parameters<typeof ProviderConfigFields>[0]['control']
            }
            errors={
              form.formState.errors as unknown as Parameters<
                typeof ProviderConfigFields
              >[0]['errors']
            }
            clientSecretMode="optional"
            idPrefix="edit"
          />
          <div className="flex items-center justify-between gap-4 rounded-md border px-4 py-3">
            <div className="space-y-1">
              <p className="text-sm font-medium leading-none">
                Allow just-in-time user provisioning
              </p>
              <p className="text-muted-foreground text-xs">
                {authDomain.providerType === 'cognito_native'
                  ? 'Not available for Cognito native providers (invite-only).'
                  : 'Users from this domain will get a Quiver account on their first SSO login.'}
              </p>
            </div>
            <Controller
              control={form.control}
              name="allowJitProvisioning"
              render={({ field }) => (
                <Switch
                  id="edit-auth-domain-jit"
                  checked={field.value ?? false}
                  onCheckedChange={field.onChange}
                  disabled={authDomain.providerType === 'cognito_native'}
                  aria-label="Allow just-in-time user provisioning"
                />
              )}
            />
          </div>
          {authDomain.providerType === 'cognito_native' ? (
            <div className="flex items-center justify-between gap-4 rounded-md border px-4 py-3">
              <div className="space-y-1">
                <p className="text-sm font-medium leading-none">Email one-time passcode sign-in</p>
                <p className="text-muted-foreground text-xs">
                  Users can request a short code by email in addition to the hosted sign-in page
                  (requires Cognito OTP Lambdas and SES).
                </p>
              </div>
              <Controller
                control={form.control}
                name="emailOtpLoginEnabled"
                render={({ field }) => (
                  <Switch
                    id="edit-auth-domain-email-otp"
                    checked={field.value ?? false}
                    onCheckedChange={field.onChange}
                    aria-label="Allow email one-time passcode sign-in"
                  />
                )}
              />
            </div>
          ) : null}
          <Separator />
          <div className="space-y-2">
            <h4 className="text-sm font-medium">Diff preview</h4>
            <DiffList entries={entries} />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={editMut.isPending}>
              {editMut.isPending ? 'Saving…' : 'Save changes'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
