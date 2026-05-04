import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { roleKeyDisplayLabel, type AppKey, type FeatureKey, type RoleKey } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  emptyOverridesMatrix,
  matrixToOverridesPayload,
  overridesPayloadToMatrix,
  OVERRIDE_ROLE_COLUMNS,
  type OverrideRoleColumn,
  type OverridesMatrix,
} from './buildOverridesState'
import { AppFeatureAccessAccordion } from './AppFeatureAccessAccordion'
import type { AccessTriState } from './buildDefaultsState'

function setOverrideAppCell(
  matrix: OverridesMatrix,
  appKey: AppKey,
  role: OverrideRoleColumn,
  next: AccessTriState,
): OverridesMatrix {
  const apps = { ...matrix.apps }
  const row = { ...(apps[appKey] ?? {}) }
  if (next === 'inherit') {
    delete row[role]
  } else {
    row[role] = next
  }
  const nextApps = { ...apps }
  if (Object.keys(row).length === 0) {
    delete nextApps[appKey]
  } else {
    nextApps[appKey] = row
  }
  return { ...matrix, apps: nextApps }
}

function setOverrideFeatureCell(
  matrix: OverridesMatrix,
  featureKey: FeatureKey,
  role: OverrideRoleColumn,
  next: AccessTriState,
): OverridesMatrix {
  const features = { ...matrix.features }
  const row = { ...(features[featureKey] ?? {}) }
  if (next === 'inherit') {
    delete row[role]
  } else {
    row[role] = next
  }
  const nextFeatures = { ...features }
  if (Object.keys(row).length === 0) {
    delete nextFeatures[featureKey]
  } else {
    nextFeatures[featureKey] = row
  }
  return { ...matrix, features: nextFeatures }
}

function roleColumnLabel(role: string): string {
  if (role === '*') {
    return 'All Roles'
  }
  return roleKeyDisplayLabel(role as RoleKey)
}

export function OverridesEditor() {
  const client = useApiClient()
  const qc = useQueryClient()
  const orgsQuery = useQuery({
    queryKey: ['orgs', 'admin-feature-access'],
    queryFn: () => client.orgs.list({ includeDeactivated: false }),
  })
  const [orgSlug, setOrgSlug] = useState('')
  const overridesQuery = useQuery({
    queryKey: ['featureAccessOverrides', orgSlug],
    queryFn: () => client.orgs.getFeatureAccessOverrides(orgSlug),
    enabled: orgSlug.length > 0,
  })
  const [matrix, setMatrix] = useState<OverridesMatrix>(emptyOverridesMatrix())

  useEffect(() => {
    if (overridesQuery.data != null) {
      setMatrix(overridesPayloadToMatrix(overridesQuery.data))
    }
  }, [overridesQuery.data])

  const selectedOrg = orgsQuery.data?.find((o) => o.slug === orgSlug)
  const selectedOrgType = selectedOrg?.type

  const putOverrides = useMutation({
    mutationFn: async () => {
      if (selectedOrgType === undefined) {
        throw new Error('Organization type is unknown; cannot save overrides.')
      }
      const body = matrixToOverridesPayload(matrix, selectedOrgType)
      await client.orgs.putFeatureAccessOverrides(orgSlug, body)
    },
    onSuccess: async () => {
      toast.success('Overrides saved.')
      await qc.invalidateQueries({ queryKey: ['featureAccessOverrides', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not save overrides.'),
  })

  const deleteOverrides = useMutation({
    mutationFn: () => client.orgs.deleteFeatureAccessOverrides(orgSlug),
    onSuccess: async () => {
      toast.success('Overrides cleared for this organization.')
      setMatrix(emptyOverridesMatrix())
      await qc.invalidateQueries({ queryKey: ['featureAccessOverrides', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not clear overrides.'),
  })

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        Per-organization rows override global defaults. <strong>On</strong> writes an explicit allow
        row; <strong>off</strong> means inherit (no row for that cell). <strong>All Roles</strong>{' '}
        applies org-wide before role-specific columns are considered.
      </p>
      <div className="flex max-w-md flex-col gap-2">
        <Label htmlFor="org-select">Organization</Label>
        <Select
          value={orgSlug || undefined}
          onValueChange={(v) => {
            setOrgSlug(v)
          }}
        >
          <SelectTrigger id="org-select">
            <SelectValue placeholder="Select organization…" />
          </SelectTrigger>
          <SelectContent>
            {(orgsQuery.data ?? []).map((o) => (
              <SelectItem key={o.slug} value={o.slug}>
                {o.name} ({o.slug})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="secondary"
          disabled={orgSlug.length === 0 || overridesQuery.isFetching}
          onClick={() => void overridesQuery.refetch()}
        >
          Reload from server
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={orgSlug.length === 0 || deleteOverrides.isPending}
          onClick={() => {
            if (globalThis.confirm(`Clear all feature access overrides for ${orgSlug}?`)) {
              deleteOverrides.mutate()
            }
          }}
        >
          Clear overrides (API)
        </Button>
        <Button
          type="button"
          disabled={
            putOverrides.isPending ||
            orgSlug.length === 0 ||
            overridesQuery.isLoading ||
            selectedOrg == null
          }
          onClick={() => putOverrides.mutate()}
        >
          Save overrides
        </Button>
      </div>

      {orgSlug.length === 0 ? (
        <p className="text-muted-foreground text-sm">Select an organization to edit overrides.</p>
      ) : overridesQuery.isError ? (
        <p className="text-destructive text-sm">Could not load overrides.</p>
      ) : overridesQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : (
        <AppFeatureAccessAccordion
          homeOrgTypeCode={selectedOrgType}
          roles={OVERRIDE_ROLE_COLUMNS}
          roleLabel={roleColumnLabel}
          getAppAccess={(appKey, role) =>
            matrix.apps[appKey]?.[role as OverrideRoleColumn] ?? 'inherit'
          }
          onAppAccessChange={(appKey, role, next) =>
            setMatrix((m) => setOverrideAppCell(m, appKey, role as OverrideRoleColumn, next))
          }
          getFeatureAccess={(featureKey, role) =>
            matrix.features[featureKey]?.[role as OverrideRoleColumn] ?? 'inherit'
          }
          onFeatureAccessChange={(featureKey, role, next) =>
            setMatrix((m) =>
              setOverrideFeatureCell(m, featureKey, role as OverrideRoleColumn, next),
            )
          }
        />
      )}
    </div>
  )
}
