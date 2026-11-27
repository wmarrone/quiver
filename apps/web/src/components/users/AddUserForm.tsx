import { QueryError } from '@/components/common/QueryError'
import { NonclinicalAccessFields } from '@/components/users/NonclinicalAccessFields'
import { UserWorkLocationsField } from '@/components/users/UserWorkLocationsField'
import { useOrgContext } from '@/hooks/useOrgContext'
import { useCreateUserMutation } from '@/hooks/useUsers'
import { createNotifyFormErrors } from '@/lib/formErrors'
import { useApiClient } from '@/providers/ApiClientProvider'
import type { AuthDomainEligibleOrgResponse, LocationResponse } from '@quiver/types'
import { addUserFormSchema, composeAddUserEmail } from '@quiver/types'
import { ApiError } from '@quiver/api-client'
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
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
} from '@quiver/core-ui/components/ui/field'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
  InputGroupText,
} from '@quiver/core-ui/components/ui/input-group'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Controller, useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import type { z } from 'zod'
import { PENDING_ACTION } from '@/lib/actionVerbs'

type AddUserFormValues = z.infer<typeof addUserFormSchema>

function defaultHomeOrgSlug(
  orgs: AuthDomainEligibleOrgResponse[],
  routeOrgSlug: string | undefined,
): string | undefined {
  if (orgs.length === 1) {
    return orgs[0]!.orgSlug
  }
  if (orgs.length > 1) {
    const primary = orgs.find((o) => o.isPrimaryForJit)
    const inRoute = routeOrgSlug != null ? orgs.find((o) => o.orgSlug === routeOrgSlug) : undefined
    return (primary ?? inRoute)?.orgSlug
  }
  return undefined
}

type AddUserFormProps = {
  open: boolean
  onOpenChange: (open: boolean) => void
  locationOptions: LocationResponse[]
  /** When true, show Manager and Provider controls (practice and practice-group orgs). */
  showPracticeRoles: boolean
  /** When true, scope non-clinical grants to the practice group and group operating units. */
  isPracticeGroup?: boolean
  /** When true, show non-clinical operating-unit grants (practice or practice group). */
  showNonclinicalGrants?: boolean
}

function isDomainNotAllowed(err: unknown): boolean {
  return (
    err instanceof ApiError &&
    err.status === 422 &&
    (err.type === '/problems/domain-not-allowed' || err.type.includes('domain-not-allowed'))
  )
}

const emptyDefaults: AddUserFormValues = {
  splitEmail: false,
  localPart: '',
  emailDomain: '',
  email: '',
  isAdmin: false,
  isProvider: false,
  locationIds: [],
  nonclinicalScope: 'none',
  operatingUnitSlugs: [],
}

export function AddUserForm({
  open,
  onOpenChange,
  locationOptions,
  showPracticeRoles,
  isPracticeGroup = false,
  showNonclinicalGrants = showPracticeRoles,
}: AddUserFormProps) {
  const client = useApiClient()
  const { xOrgContext } = useOrgContext()
  const createMut = useCreateUserMutation()
  const [inviteOrgSlugOverride, setInviteOrgSlugOverride] = useState<string | undefined>(undefined)
  const [homeOrgError, setHomeOrgError] = useState<string | null>(null)

  const form = useForm<AddUserFormValues>({
    resolver: zodResolver(addUserFormSchema),
    defaultValues: emptyDefaults,
  })
  const localPart = form.watch('localPart')
  const emailDomain = form.watch('emailDomain')
  const emailValue = form.watch('email')
  const splitEmail = form.watch('splitEmail')

  const inviteDomainsQuery = useQuery({
    queryKey: ['invite-domains', xOrgContext ?? null],
    enabled: open,
    queryFn: () => client.users.inviteDomains(xOrgContext),
  })
  const inviteDomains = inviteDomainsQuery.data?.domains ?? []
  const domainsFailed = inviteDomainsQuery.isError
  const domainsReady = inviteDomainsQuery.isSuccess || domainsFailed
  const domainKey = domainsFailed ? '__error__' : inviteDomains.map((d) => d.domain).join('|')

  const composedEmail = useMemo(() => {
    if (splitEmail) {
      const local = localPart.trim()
      const domain = emailDomain.trim()
      if (local.length === 0 || domain.length === 0) {
        return ''
      }
      return `${local}@${domain}`.toLowerCase()
    }
    return emailValue.trim().toLowerCase()
  }, [splitEmail, localPart, emailDomain, emailValue])

  const eligibleOrgsQuery = useQuery({
    queryKey: ['invite-eligible-orgs', composedEmail, xOrgContext ?? null],
    enabled: open && composedEmail.includes('@') && composedEmail.length > 3,
    queryFn: () => client.users.inviteEligibleOrgs(composedEmail, xOrgContext),
  })
  const eligibleOrgs: AuthDomainEligibleOrgResponse[] = useMemo(
    () => eligibleOrgsQuery.data?.orgs ?? [],
    [eligibleOrgsQuery.data],
  )
  const showOrgPicker = eligibleOrgs.length > 1
  const inviteOrgSlug =
    inviteOrgSlugOverride != null && eligibleOrgs.some((o) => o.orgSlug === inviteOrgSlugOverride)
      ? inviteOrgSlugOverride
      : defaultHomeOrgSlug(eligibleOrgs, xOrgContext)
  const eligibleReady =
    !composedEmail.includes('@') || composedEmail.length <= 3 || eligibleOrgsQuery.isFetched
  const noEligibleForConfiguredDomain =
    eligibleOrgsQuery.isSuccess && eligibleOrgs.length === 0 && inviteDomains.length > 0
  // One eligible org that is not the org being browsed: the invite silently retargets, so say so.
  const soleEligibleOrg =
    eligibleOrgs.length === 1 && eligibleOrgs[0]!.orgSlug !== xOrgContext ? eligibleOrgs[0]! : null
  const missingHomeOrg = showOrgPicker && (inviteOrgSlug == null || inviteOrgSlug.length === 0)

  useEffect(() => {
    if (!open) {
      return
    }
    setInviteOrgSlugOverride(undefined)
    setHomeOrgError(null)
    if (!domainsReady) {
      form.reset(emptyDefaults)
      return
    }
    const useSplit = !domainsFailed && inviteDomains.length > 0
    form.reset({
      ...emptyDefaults,
      splitEmail: useSplit,
      emailDomain: useSplit ? (inviteDomains[0]?.domain ?? '') : '',
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reset when dialog opens / domains resolve
  }, [open, domainsReady, domainsFailed, domainKey])

  async function onSubmit(values: AddUserFormValues) {
    if (eligibleOrgsQuery.isFetching) {
      return
    }
    if (noEligibleForConfiguredDomain) {
      setHomeOrgError('This email domain has no eligible organizations.')
      return
    }
    if (showOrgPicker && (inviteOrgSlug == null || inviteOrgSlug.length === 0)) {
      setHomeOrgError('Select a home organization.')
      return
    }
    const eligibleSlugs = new Set(eligibleOrgs.map((o) => o.orgSlug))
    const targetOrgSlug =
      inviteOrgSlug != null && eligibleSlugs.has(inviteOrgSlug)
        ? inviteOrgSlug
        : eligibleOrgs.length === 0
          ? xOrgContext
          : undefined
    if (eligibleOrgs.length > 0 && targetOrgSlug == null) {
      setHomeOrgError('Select a home organization.')
      return
    }
    setHomeOrgError(null)
    try {
      await createMut.mutateAsync({
        body: {
          email: composeAddUserEmail(values),
          isAdmin: values.isAdmin,
          isProvider: showPracticeRoles ? values.isProvider : false,
          locationIds: values.locationIds,
          nonclinicalScope: values.nonclinicalScope,
          operatingUnitSlugs: values.operatingUnitSlugs,
        },
        orgSlug: targetOrgSlug,
      })
      toast.success(
        'User pre-provisioned. They will complete sign-in via SSO when they first sign in.',
      )
      onOpenChange(false)
    } catch (e) {
      if (isDomainNotAllowed(e)) {
        form.setError(values.splitEmail ? 'localPart' : 'email', {
          message: "This email's domain is not configured for this organization.",
        })
        return
      }
      toast.error('Could not add user.')
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[min(90vh,800px)] overflow-y-auto sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle>Add user</DialogTitle>
          <DialogDescription>
            Pre-provision a user by email. They will appear after their first SSO sign-in completes.
          </DialogDescription>
        </DialogHeader>
        <form
          onSubmit={(e) => {
            void form.handleSubmit(onSubmit, createNotifyFormErrors(form))(e)
          }}
        >
          <FieldGroup className="px-2 py-3">
            <FieldSet>
              <FieldLegend>Identity</FieldLegend>
              {domainsFailed ? (
                <QueryError
                  message="Could not load email domains. Enter a full email, or retry."
                  onRetry={() => void inviteDomainsQuery.refetch()}
                />
              ) : null}
              {!domainsReady ? (
                <Field>
                  <FieldLabel>Email</FieldLabel>
                  <p className="text-muted-foreground text-sm">Loading email domains…</p>
                </Field>
              ) : splitEmail ? (
                <Field
                  data-invalid={
                    form.formState.errors.localPart != null ||
                    form.formState.errors.emailDomain != null
                  }
                >
                  <FieldLabel htmlFor="add-user-local-part">Email</FieldLabel>
                  <div className="flex min-w-0 items-center gap-2">
                    <Controller
                      name="localPart"
                      control={form.control}
                      render={({ field, fieldState }) => (
                        <InputGroup
                          className="min-w-0 flex-1"
                          data-invalid={fieldState.invalid || undefined}
                        >
                          <InputGroupInput
                            {...field}
                            id="add-user-local-part"
                            autoComplete="username"
                            placeholder="username"
                            aria-invalid={fieldState.invalid || undefined}
                            onBlur={() => {
                              void field.onBlur()
                            }}
                          />
                          {inviteDomains.length === 1 ? (
                            <InputGroupAddon align="inline-end">
                              <InputGroupText>@{inviteDomains[0]!.domain}</InputGroupText>
                            </InputGroupAddon>
                          ) : (
                            <InputGroupAddon align="inline-end">
                              <InputGroupText>@</InputGroupText>
                            </InputGroupAddon>
                          )}
                        </InputGroup>
                      )}
                    />
                    {inviteDomains.length > 1 ? (
                      <Controller
                        name="emailDomain"
                        control={form.control}
                        render={({ field }) => (
                          <Select value={field.value} onValueChange={(v) => field.onChange(v)}>
                            <SelectTrigger
                              id="add-user-email-domain"
                              className="w-[min(100%,14rem)] shrink-0"
                              aria-label="Email domain"
                            >
                              <SelectValue placeholder="Domain" />
                            </SelectTrigger>
                            <SelectContent>
                              {inviteDomains.map((d) => (
                                <SelectItem key={d.domain} value={d.domain}>
                                  {d.domain}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        )}
                      />
                    ) : null}
                  </div>
                  {form.formState.errors.localPart ? (
                    <FieldError>{form.formState.errors.localPart.message}</FieldError>
                  ) : form.formState.errors.emailDomain ? (
                    <FieldError>{form.formState.errors.emailDomain.message}</FieldError>
                  ) : null}
                </Field>
              ) : (
                <Controller
                  name="email"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel htmlFor="add-user-email">Email</FieldLabel>
                      <Input
                        {...field}
                        id="add-user-email"
                        type="email"
                        autoComplete="email"
                        onBlur={() => {
                          void field.onBlur()
                        }}
                      />
                      {fieldState.error ? (
                        <FieldError>{fieldState.error.message}</FieldError>
                      ) : null}
                    </Field>
                  )}
                />
              )}
              {showOrgPicker ? (
                <Field data-invalid={homeOrgError != null || undefined}>
                  <FieldLabel htmlFor="add-user-home-org">Home organization</FieldLabel>
                  <FieldDescription>
                    This email domain is shared across multiple organizations. New users default to
                    the Primary JIT organization.
                  </FieldDescription>
                  <Select
                    value={inviteOrgSlug ?? ''}
                    onValueChange={(v) => {
                      setInviteOrgSlugOverride(v)
                      setHomeOrgError(null)
                    }}
                  >
                    <FieldSelectTrigger id="add-user-home-org" className="mt-2">
                      <SelectValue placeholder="Select organization" />
                    </FieldSelectTrigger>
                    <SelectContent>
                      {eligibleOrgs.map((o) => (
                        <SelectItem key={o.orgSlug} value={o.orgSlug}>
                          {o.orgName}
                          {o.isPrimaryForJit ? ' (Primary JIT)' : ''}
                          {o.isOwner ? ' (domain owner)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {homeOrgError != null ? <FieldError>{homeOrgError}</FieldError> : null}
                </Field>
              ) : noEligibleForConfiguredDomain ? (
                <Field>
                  <FieldDescription className="text-destructive">
                    This email domain has no eligible organizations. Add a co-tenant on the auth
                    domain first.
                  </FieldDescription>
                </Field>
              ) : soleEligibleOrg != null ? (
                <Field>
                  <FieldLabel>Home organization</FieldLabel>
                  <p className="text-sm font-medium">{soleEligibleOrg.orgName}</p>
                  <FieldDescription>
                    The only organization on this email domain. The new user lands there even though
                    you are working in another organization.
                  </FieldDescription>
                </Field>
              ) : null}
            </FieldSet>
            <FieldSet>
              <FieldLegend>Role</FieldLegend>
              <Controller
                name="isAdmin"
                control={form.control}
                render={({ field }) => (
                  <Field orientation="horizontal" className="items-center gap-2">
                    <Checkbox
                      id="add-user-admin"
                      checked={field.value}
                      onCheckedChange={(v) => field.onChange(v === true)}
                    />
                    <div className="flex flex-col gap-1">
                      <FieldLabel htmlFor="add-user-admin" className="font-normal">
                        {showPracticeRoles
                          ? isPracticeGroup
                            ? 'Manager'
                            : 'Practice manager'
                          : 'Organization admin'}
                      </FieldLabel>
                      <FieldDescription>
                        {showPracticeRoles
                          ? isPracticeGroup
                            ? 'Managers can invite users and manage locations for this practice group.'
                            : 'Managers can invite users and manage locations for this practice.'
                          : 'Admins can manage users and locations for this organization.'}
                      </FieldDescription>
                    </div>
                  </Field>
                )}
              />
              {showPracticeRoles ? (
                <Controller
                  name="isProvider"
                  control={form.control}
                  render={({ field }) => (
                    <Field orientation="horizontal" className="items-center gap-2">
                      <Checkbox
                        id="add-user-provider"
                        checked={field.value}
                        onCheckedChange={(v) => field.onChange(v === true)}
                      />
                      <div className="flex flex-col gap-1">
                        <FieldLabel htmlFor="add-user-provider" className="font-normal">
                          Clinical provider
                        </FieldLabel>
                        <FieldDescription>
                          Licensed staff who perform clinical services. Can be combined with{' '}
                          {isPracticeGroup ? 'manager' : 'practice manager'}.
                        </FieldDescription>
                      </div>
                    </Field>
                  )}
                />
              ) : null}
            </FieldSet>
            <div
              className={
                showPracticeRoles || showNonclinicalGrants
                  ? 'grid items-start gap-6 sm:grid-cols-2'
                  : undefined
              }
            >
              {showNonclinicalGrants ? (
                <Controller
                  name="nonclinicalScope"
                  control={form.control}
                  render={({ field }) => (
                    <NonclinicalAccessFields
                      idPrefix="add-user-nonclinical"
                      entirePracticeLabel={
                        isPracticeGroup ? 'Entire practice group' : 'Entire practice'
                      }
                      onlyKind={isPracticeGroup ? 'group' : undefined}
                      value={{
                        nonclinicalScope: field.value,
                        operatingUnitSlugs: form.watch('operatingUnitSlugs'),
                      }}
                      onChange={(next) => {
                        field.onChange(next.nonclinicalScope)
                        form.setValue('operatingUnitSlugs', next.operatingUnitSlugs)
                      }}
                    />
                  )}
                />
              ) : null}
              <Controller
                name="locationIds"
                control={form.control}
                render={({ field }) => (
                  <UserWorkLocationsField
                    locationOptions={locationOptions}
                    value={field.value}
                    onChange={field.onChange}
                  />
                )}
              />
            </div>
          </FieldGroup>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              disabled={
                createMut.isPending ||
                !domainsReady ||
                !eligibleReady ||
                eligibleOrgsQuery.isFetching ||
                noEligibleForConfiguredDomain ||
                missingHomeOrg
              }
            >
              {createMut.isPending ? PENDING_ACTION.add : 'Add user'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
