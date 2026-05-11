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
import {
  FEATURE_SETS,
  roleKeyDisplayLabel,
  type FeatureKey,
  type FeatureSetKey,
  type RoleKey,
} from '@quiver/types'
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

function clearFeatureSetInOverridesMatrix(
  matrix: OverridesMatrix,
  setKey: FeatureSetKey,
): OverridesMatrix {
  const def = FEATURE_SETS.find((s) => s.key === setKey)
  if (def == null) {
    return matrix
  }
  let m = matrix
  for (const fk of def.features) {
    for (const role of OVERRIDE_ROLE_COLUMNS) {
      m = setOverrideFeatureCell(m, fk, role, 'inherit')
    }
  }
  return m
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

  const putOverrides = useMutation({
    mutationFn: async () => {
      const body = matrixToOverridesPayload(matrix)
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
          disabled={putOverrides.isPending || orgSlug.length === 0 || overridesQuery.isLoading}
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
          roles={OVERRIDE_ROLE_COLUMNS}
          roleLabel={roleColumnLabel}
          getFeatureAccess={(featureKey, role) =>
            matrix.features[featureKey]?.[role as OverrideRoleColumn] ?? 'inherit'
          }
          onFeatureAccessChange={(featureKey, role, next) =>
            setMatrix((m) =>
              setOverrideFeatureCell(m, featureKey, role as OverrideRoleColumn, next),
            )
          }
          onClearFeatureSet={(setKey) =>
            setMatrix((m) => clearFeatureSetInOverridesMatrix(m, setKey))
          }
        />
      )}
    </div>
  )
}
