import { suggestClientSlug } from '@/lib/clientSlug'
import { getAppEnv } from '@/lib/env'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { useApiClient } from '@/providers/ApiClientProvider'
import type {
  AuthDomainProviderTypeValue,
  AuthDomainResponse,
  CreateAuthDomainFormValues,
  CreateAuthDomainRequest,
  OrgResponse,
} from '@quiver/types'
import {
  buildProviderConfig,
  createAuthDomainFormSchema,
  DEFAULT_OIDC_AUTHORIZE_SCOPES,
  isImpersonationOnlyAuthDomain,
} from '@quiver/types'
import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { Input } from '@quiver/core-ui/components/ui/input'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { Controller, useForm } from 'react-hook-form'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import { isOidcProvider, PROVIDER_OPTIONS } from '@/lib/authDomainProviders'
import { DnsVerificationStep } from './DnsVerificationStep'
import { ProviderConfigFields } from './ProviderConfigFields'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type Step = 'meta' | 'provider' | 'verify' | 'done'

type AuthDomainCreateWizardProps = {
  onCancel: () => void
  onComplete: (authDomain: AuthDomainResponse) => void
  /** Pre-fill org. */
  initialOrgSlug?: string
}

export function AuthDomainCreateWizard({
  onCancel,
  onComplete,
  initialOrgSlug,
}: AuthDomainCreateWizardProps) {
  const client = useApiClient()
  const qc = useQueryClient()
  const [step, setStep] = useState<Step>('meta')
  const [orgSlug, setOrgSlug] = useState<string | null>(initialOrgSlug ?? null)
  const [created, setCreated] = useState<AuthDomainResponse | null>(null)

  const orgsQuery = useQuery({
    queryKey: ['orgs', 'directory', { includeDeactivated: false }],
    queryFn: () => client.orgs.list(),
    staleTime: 30_000,
  })
  const orgs = orgsQuery.data ?? []

  const form = useForm<CreateAuthDomainFormValues>({
    resolver: zodResolver(createAuthDomainFormSchema),
    defaultValues: {
      domain: '',
      providerType: 'cognito_native',
      slug: '',
      allowJitProvisioning: false,
      emailOtpLoginEnabled: false,
      authorizeScopes: DEFAULT_OIDC_AUTHORIZE_SCOPES,
    },
  })

  const domainValue = form.watch('domain') ?? ''
  const providerType = form.watch('providerType') ?? 'cognito_native'
  const isNativeProvider = providerType === 'cognito_native'
  const nonProdEnv = getAppEnv() === 'dev' || getAppEnv() === 'test'
  const impersonationPath = nonProdEnv && isImpersonationOnlyAuthDomain(domainValue.trim())

  useEffect(() => {
    if (impersonationPath) {
      form.setValue('providerType', 'cognito_native')
      form.setValue('allowJitProvisioning', false)
      form.setValue('emailOtpLoginEnabled', false)
    }
  }, [impersonationPath, form])

  useEffect(() => {
    if (!isOidcProvider(providerType)) {
      return
    }
    const current = form.getValues('authorizeScopes')?.trim() ?? ''
    if (current.length === 0) {
      form.setValue('authorizeScopes', DEFAULT_OIDC_AUTHORIZE_SCOPES)
    }
  }, [providerType, form])

  const createMut = useMutation({
    mutationFn: ({ slug, body }: { slug: string; body: CreateAuthDomainRequest }) =>
      client.authDomains.createForOrg(slug, body),
    onSuccess: async (resp) => {
      await qc.invalidateQueries({ queryKey: ['auth-domains'] })
      setCreated(resp)
      if (resp.verificationRecord != null) {
        setStep('verify')
        toast.success('Auth domain created. Add the TXT record to verify.')
      } else {
        setStep('done')
        onComplete(resp)
        toast.success(
          resp.impersonationOnly
            ? 'Impersonation-only auth domain created — you can add users now.'
            : 'Auth domain created.',
        )
      }
    },
    onError: () => {
      toast.error('Could not create auth domain.')
    },
  })

  function onSubmit(values: CreateAuthDomainFormValues) {
    if (orgSlug == null) {
      form.setError('domain', { message: 'Choose an organization first.' })
      return
    }
    const body: CreateAuthDomainRequest = {
      domain: values.domain,
      providerType: values.providerType,
      providerConfig: buildProviderConfig(values),
      allowJitProvisioning: values.allowJitProvisioning ?? false,
      ...(values.providerType === 'cognito_native' && values.emailOtpLoginEnabled === true
        ? { emailOtpLoginEnabled: true }
        : {}),
      ...(values.slug != null && values.slug.length > 0 ? { slug: values.slug } : {}),
    }
    createMut.mutate({ slug: orgSlug, body })
  }

  if (step === 'verify' && created != null) {
    return (
      <div className="flex flex-col gap-6">
        <StepHeader step={3} total={3} title="Verify domain ownership" />
        <DnsVerificationStep
          authDomain={created}
          verificationRecord={created.verificationRecord}
          onVerified={(next) => {
            setCreated(next)
            setStep('done')
            onComplete(next)
          }}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onComplete(created)}>
            Verify later
          </Button>
        </div>
      </div>
    )
  }

  return (
    <form
      className="flex flex-col gap-6"
      onSubmit={form.handleSubmit(onSubmit, createNotifyFormErrors(form))}
    >
      {step === 'meta' ? (
        <>
          <StepHeader step={1} total={3} title="Organization, domain, and provider" />
          <FieldGroup>
            <Field data-invalid={orgSlug == null && createMut.isError}>
              <FieldLabel>Organization</FieldLabel>
              <Select
                value={orgSlug ?? ''}
                onValueChange={(v) => setOrgSlug(v.length > 0 ? v : null)}
              >
                <FieldSelectTrigger className="w-full">
                  <SelectValue placeholder="Select an organization" />
                </FieldSelectTrigger>
                <SelectContent>
                  {orgs.map((o: OrgResponse) => (
                    <SelectItem key={o.id} value={o.slug}>
                      {o.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <FieldDescription>
                The organization whose users will sign in via this domain.
              </FieldDescription>
            </Field>
            <Field data-invalid={form.formState.errors.domain != null}>
              <FieldLabel htmlFor="auth-domain-domain">Email domain</FieldLabel>
              <Input
                id="auth-domain-domain"
                placeholder="example.com"
                autoComplete="off"
                {...form.register('domain')}
              />
              <FieldError
                errors={form.formState.errors.domain ? [form.formState.errors.domain] : []}
              />
              {nonProdEnv ? (
                <FieldDescription>
                  Use a subdomain of <strong>example.com</strong> (e.g.{' '}
                  <span className="font-mono">my-clinic.example.com</span>) for impersonation-only
                  users — skips DNS and Cognito. Those users cannot sign in.
                </FieldDescription>
              ) : null}
            </Field>
            <Field data-invalid={form.formState.errors.providerType != null}>
              <FieldLabel>Provider type</FieldLabel>
              <Controller
                control={form.control}
                name="providerType"
                render={({ field }) => (
                  <Select
                    value={field.value}
                    disabled={impersonationPath}
                    onValueChange={(v) => {
                      field.onChange(v as AuthDomainProviderTypeValue)
                      if (v === 'cognito_native') {
                        form.setValue('allowJitProvisioning', false)
                      } else {
                        form.setValue('emailOtpLoginEnabled', false)
                      }
                    }}
                  >
                    <FieldSelectTrigger className="w-full">
                      <SelectValue />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {PROVIDER_OPTIONS.map((opt) => (
                        <SelectItem key={opt.code} value={opt.code}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                )}
              />
              <FieldError
                errors={
                  form.formState.errors.providerType ? [form.formState.errors.providerType] : []
                }
              />
            </Field>
            {impersonationPath ? null : (
              <>
                <Field data-invalid={form.formState.errors.allowJitProvisioning != null}>
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <FieldLabel htmlFor="auth-domain-jit">
                        Allow just-in-time user provisioning
                      </FieldLabel>
                      <FieldDescription>
                        {isNativeProvider
                          ? 'Not available for Cognito native (invite-only).'
                          : 'Users from this domain will get a Quiver account on their first SSO login.'}
                      </FieldDescription>
                    </div>
                    <Controller
                      control={form.control}
                      name="allowJitProvisioning"
                      render={({ field }) => (
                        <Switch
                          id="auth-domain-jit"
                          checked={field.value ?? false}
                          onCheckedChange={field.onChange}
                          disabled={isNativeProvider}
                          aria-label="Allow just-in-time user provisioning"
                        />
                      )}
                    />
                  </div>
                  <FieldError
                    errors={
                      form.formState.errors.allowJitProvisioning
                        ? [form.formState.errors.allowJitProvisioning]
                        : []
                    }
                  />
                </Field>
                <Field data-invalid={form.formState.errors.emailOtpLoginEnabled != null}>
                  <div className="flex items-center justify-between gap-4">
                    <div className="space-y-1">
                      <FieldLabel htmlFor="auth-domain-email-otp">
                        Email one-time passcode sign-in
                      </FieldLabel>
                      <FieldDescription>
                        {isNativeProvider
                          ? 'Optional: users can sign in with a code sent to email (requires Cognito OTP Lambdas and SES).'
                          : 'Only available for Quiver (Cognito native) auth domains.'}
                      </FieldDescription>
                    </div>
                    <Controller
                      control={form.control}
                      name="emailOtpLoginEnabled"
                      render={({ field }) => (
                        <Switch
                          id="auth-domain-email-otp"
                          checked={field.value ?? false}
                          onCheckedChange={field.onChange}
                          disabled={!isNativeProvider}
                          aria-label="Allow email one-time passcode sign-in"
                        />
                      )}
                    />
                  </div>
                  <FieldError
                    errors={
                      form.formState.errors.emailOtpLoginEnabled
                        ? [form.formState.errors.emailOtpLoginEnabled]
                        : []
                    }
                  />
                </Field>
              </>
            )}
            <Field data-invalid={form.formState.errors.slug != null}>
              <FieldLabel htmlFor="auth-domain-slug">Slug (optional)</FieldLabel>
              <div className="flex gap-2">
                <Input
                  id="auth-domain-slug"
                  placeholder="Optional — generated if empty"
                  {...form.register('slug')}
                />
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => form.setValue('slug', suggestClientSlug(12))}
                >
                  Generate
                </Button>
              </div>
              <FieldDescription>1–24 letters or numbers.</FieldDescription>
              <FieldError errors={form.formState.errors.slug ? [form.formState.errors.slug] : []} />
            </Field>
          </FieldGroup>
          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              onClick={() => {
                void form.trigger(['domain', 'providerType']).then((ok) => {
                  if (!ok) {
                    return
                  }
                  if (orgSlug == null) {
                    toast.error('Select an organization to continue.')
                    return
                  }
                  if (impersonationPath) {
                    void form.handleSubmit(onSubmit, createNotifyFormErrors(form))()
                    return
                  }
                  setStep('provider')
                })
              }}
            >
              {impersonationPath ? (createMut.isPending ? 'Creating…' : 'Create') : 'Next'}
            </Button>
          </div>
        </>
      ) : null}

      {step === 'provider' ? (
        <>
          <StepHeader
            step={2}
            total={3}
            title="Provider configuration"
            subtitle={`Provider: ${PROVIDER_OPTIONS.find((p) => p.code === providerType)?.label ?? providerType}`}
          />
          <ProviderConfigFields
            providerType={providerType}
            register={form.register}
            control={form.control}
            errors={form.formState.errors}
            clientSecretMode="required"
            idPrefix="create"
          />
          <div className="flex justify-between gap-2">
            <Button type="button" variant="outline" onClick={() => setStep('meta')}>
              Back
            </Button>
            <Button type="submit" disabled={createMut.isPending}>
              {createMut.isPending ? PENDING_ACTION.create : 'Create'}
            </Button>
          </div>
        </>
      ) : null}
    </form>
  )
}

function StepHeader({
  step,
  total,
  title,
  subtitle,
}: {
  step: number
  total: number
  title: string
  subtitle?: string
}) {
  return (
    <div className="space-y-1">
      <p className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
        Step {step} of {total}
      </p>
      <h3 className="text-base font-semibold">{title}</h3>
      {subtitle != null ? <p className="text-muted-foreground text-sm">{subtitle}</p> : null}
    </div>
  )
}
