import { useCreateUserMembershipMutation, useInviteEligibleOrgs } from '@/hooks/useUserMemberships'
import { NonclinicalAccessFields } from '@/components/users/NonclinicalAccessFields'
import { useApiClient } from '@/providers/ApiClientProvider'
import { ApiError } from '@quiver/api-client'
import type { NonclinicalScopeKey, OrgResponse } from '@quiver/types'
import { orgUsesNonclinicalGrants, orgUsesPracticeRoles, ORG_TYPE_BY_CODE } from '@quiver/types'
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
  FieldGroup,
  FieldLabel,
} from '@quiver/core-ui/components/ui/field'
import { FieldSelectTrigger } from '@/components/forms/fieldControls'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'

function membershipErrorMessage(err: unknown): string {
  if (!(err instanceof ApiError)) {
    return 'Could not add membership.'
  }
  if (err.status === 422 && err.type.includes('domain-not-allowed')) {
    return 'That organization is not a co-tenant of this user’s email domain. Add the org to the auth domain first.'
  }
  if (err.status === 422 && err.type.includes('invalid-role')) {
    return 'Provider is only allowed on practice and practice-group organizations.'
  }
  if (err.status === 409) {
    return 'This user already has an active membership in that organization.'
  }
  return err.detail ?? 'Could not add membership.'
}

type AddUserMembershipDialogProps = {
  userSlug: string
  userEmail: string | null
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Used to resolve org type for Admin/Provider controls. */
  orgDirectory: OrgResponse[]
  existingOrgIds: number[]
}

export function AddUserMembershipDialog({
  userSlug,
  userEmail,
  open,
  onOpenChange,
  orgDirectory,
  existingOrgIds,
}: AddUserMembershipDialogProps) {
  const createMut = useCreateUserMembershipMutation(userSlug)
  const client = useApiClient()
  const [orgSlug, setOrgSlug] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [isProvider, setIsProvider] = useState(false)
  const [nonclinicalScope, setNonclinicalScope] = useState<NonclinicalScopeKey>('none')
  const [operatingUnitSlugs, setOperatingUnitSlugs] = useState<string[]>([])

  const email = (userEmail ?? '').trim().toLowerCase()
  const eligibleQuery = useInviteEligibleOrgs(open ? email : undefined)

  const orgById = useMemo(() => new Map(orgDirectory.map((o) => [o.id, o])), [orgDirectory])

  const candidates = useMemo(() => {
    const eligible = eligibleQuery.data?.orgs ?? []
    return eligible
      .filter((o) => !existingOrgIds.includes(o.orgId))
      .map((o) => {
        const full = orgById.get(o.orgId)
        return {
          orgId: o.orgId,
          orgSlug: o.orgSlug,
          orgName: o.orgName,
          orgType: full?.type,
          isPracticeGroup: full?.isPracticeGroup === true,
          isOwner: o.isOwner,
        }
      })
  }, [eligibleQuery.data?.orgs, existingOrgIds, orgById])

  const selected = useMemo(
    () => candidates.find((o) => o.orgSlug === orgSlug),
    [candidates, orgSlug],
  )
  const isGroup = selected?.isPracticeGroup === true
  const practiceRoles = selected?.orgType != null && orgUsesPracticeRoles(selected.orgType, isGroup)
  const usesGrants =
    selected?.orgType != null && orgUsesNonclinicalGrants(selected.orgType, isGroup)

  const unitsQuery = useQuery({
    queryKey: ['operatingUnits', { xOrgContext: orgSlug }],
    queryFn: () => client.operatingUnits.list({}, orgSlug),
    enabled: usesGrants && orgSlug.length > 0,
  })
  const units = (unitsQuery.data ?? [])
    .filter((u) => u.deactivatedAt == null)
    .filter((u) => (isGroup ? u.kind === 'group' : true))
    .map((u) => ({ slug: u.slug, name: u.name }))

  useEffect(() => {
    if (open) {
      setOrgSlug('')
      setIsAdmin(false)
      setIsProvider(false)
      setNonclinicalScope('none')
      setOperatingUnitSlugs([])
    }
  }, [open])

  useEffect(() => {
    if (!practiceRoles) {
      setIsProvider(false)
    }
  }, [practiceRoles])

  async function onSubmit() {
    if (orgSlug.length === 0) {
      toast.error('Select an organization.')
      return
    }
    try {
      await createMut.mutateAsync({
        orgSlug,
        isAdmin,
        isProvider: practiceRoles ? isProvider : false,
        ...(usesGrants ? { nonclinicalScope, operatingUnitSlugs } : {}),
      })
      toast.success('Membership added.')
      onOpenChange(false)
    } catch (err) {
      toast.error(membershipErrorMessage(err))
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Add membership (hat)</DialogTitle>
          <DialogDescription>
            Only organizations that share an active auth domain with{' '}
            <span className="font-mono text-xs">{email}</span> are listed. Add co-tenants on the
            auth domain if an org is missing.
          </DialogDescription>
        </DialogHeader>
        <FieldGroup className="px-2 py-3">
          <Field>
            <FieldLabel>Organization</FieldLabel>
            <Select
              value={orgSlug}
              onValueChange={setOrgSlug}
              disabled={eligibleQuery.isLoading || candidates.length === 0}
            >
              <FieldSelectTrigger>
                <SelectValue
                  placeholder={
                    eligibleQuery.isLoading ? 'Loading eligible orgs…' : 'Select organization'
                  }
                />
              </FieldSelectTrigger>
              <SelectContent>
                {candidates.map((o) => (
                  <SelectItem key={o.orgSlug} value={o.orgSlug}>
                    {o.orgName}
                    <span className="text-muted-foreground ml-2 text-xs">
                      {o.orgType != null
                        ? (ORG_TYPE_BY_CODE.get(o.orgType)?.name ?? '')
                        : o.isOwner
                          ? 'Owner'
                          : 'Co-tenant'}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {eligibleQuery.isError ? (
              <FieldDescription className="text-destructive">
                Could not load orgs for this email domain.
              </FieldDescription>
            ) : candidates.length === 0 && !eligibleQuery.isLoading ? (
              <FieldDescription>
                No other orgs share this user’s auth domain, or they already have every eligible
                membership. Add co-tenants under Auth domains if needed.
              </FieldDescription>
            ) : null}
          </Field>
          <Field orientation="horizontal" className="items-center gap-2">
            <Checkbox
              id="membership-admin"
              checked={isAdmin}
              onCheckedChange={(v) => setIsAdmin(v === true)}
            />
            <FieldLabel htmlFor="membership-admin" className="font-normal">
              {practiceRoles ? 'Manager' : 'Admin for this organization'}
            </FieldLabel>
          </Field>
          {practiceRoles ? (
            <Field orientation="horizontal" className="items-center gap-2">
              <Checkbox
                id="membership-provider"
                checked={isProvider}
                onCheckedChange={(v) => setIsProvider(v === true)}
              />
              <div className="flex flex-col gap-1">
                <FieldLabel htmlFor="membership-provider" className="font-normal">
                  Clinical provider
                </FieldLabel>
                <FieldDescription>
                  Available on practice and practice-group organizations.
                </FieldDescription>
              </div>
            </Field>
          ) : null}
          {usesGrants ? (
            <NonclinicalAccessFields
              idPrefix="add-membership-nonclinical"
              entirePracticeLabel={isGroup ? 'Entire practice group' : 'Entire practice'}
              units={units}
              value={{ nonclinicalScope, operatingUnitSlugs }}
              onChange={(next) => {
                setNonclinicalScope(next.nonclinicalScope)
                setOperatingUnitSlugs(next.operatingUnitSlugs)
              }}
            />
          ) : null}
        </FieldGroup>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button
            type="button"
            disabled={createMut.isPending || orgSlug.length === 0}
            onClick={() => void onSubmit()}
          >
            {createMut.isPending ? 'Adding…' : 'Add membership'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
