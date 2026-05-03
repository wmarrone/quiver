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
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { APPS, FEATURES_BY_APP, type AppKey, type FeatureKey } from '@quiver/types'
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
import { ThreeStateToggle } from './ThreeStateToggle'
import type { AccessTriState } from './buildDefaultsState'

function setOverrideAppCell(
  matrix: OverridesMatrix,
  appKey: AppKey,
  role: OverrideRoleColumn,
  next: AccessTriState,
): OverridesMatrix {
  const apps = { ...matrix.apps }
  const row = { ...(apps[appKey] ?? {}) }
  row[role] = next
  apps[appKey] = row
  return { ...matrix, apps }
}

function setOverrideFeatureCell(
  matrix: OverridesMatrix,
  featureKey: FeatureKey,
  role: OverrideRoleColumn,
  next: AccessTriState,
): OverridesMatrix {
  const features = { ...matrix.features }
  const row = { ...(features[featureKey] ?? {}) }
  row[role] = next
  features[featureKey] = row
  return { ...matrix, features }
}

function roleColumnLabel(role: OverrideRoleColumn): string {
  return role === '*' ? 'All roles (*)' : role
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
        Per-organization rows override global defaults. <strong>All roles (*)</strong> applies
        org-wide before role-specific rows are considered.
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
        <div className="space-y-6">
          <div className="space-y-2">
            <Label className="text-base">Apps</Label>
            <div className="overflow-x-auto rounded-md border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="bg-background sticky left-0 z-10 min-w-[140px]">
                      App
                    </TableHead>
                    {OVERRIDE_ROLE_COLUMNS.map((role) => (
                      <TableHead key={role} className="min-w-[100px] text-center text-xs">
                        {roleColumnLabel(role)}
                      </TableHead>
                    ))}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {APPS.map((app) => (
                    <TableRow key={app.key}>
                      <TableCell className="bg-background sticky left-0 z-10 font-medium">
                        {app.label}
                      </TableCell>
                      {OVERRIDE_ROLE_COLUMNS.map((role) => {
                        const v = matrix.apps[app.key]?.[role] ?? 'inherit'
                        return (
                          <TableCell key={role} className="p-1">
                            <ThreeStateToggle
                              value={v}
                              onChange={(next) =>
                                setMatrix((m) => setOverrideAppCell(m, app.key, role, next))
                              }
                            />
                          </TableCell>
                        )
                      })}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </div>

          {APPS.map((app) => {
            const feats = FEATURES_BY_APP.get(app.key) ?? []
            if (feats.length === 0) {
              return null
            }
            return (
              <div key={app.key} className="space-y-2">
                <Label className="text-base">Features — {app.label}</Label>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="bg-background sticky left-0 z-10 min-w-[180px]">
                          Feature
                        </TableHead>
                        {OVERRIDE_ROLE_COLUMNS.map((role) => (
                          <TableHead key={role} className="min-w-[100px] text-center text-xs">
                            {roleColumnLabel(role)}
                          </TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {feats.map((f) => (
                        <TableRow key={f.key}>
                          <TableCell className="bg-background sticky left-0 z-10 text-sm">
                            {f.label}
                          </TableCell>
                          {OVERRIDE_ROLE_COLUMNS.map((role) => {
                            const v = matrix.features[f.key]?.[role] ?? 'inherit'
                            return (
                              <TableCell key={role} className="p-1">
                                <ThreeStateToggle
                                  value={v}
                                  onChange={(next) =>
                                    setMatrix((m) => setOverrideFeatureCell(m, f.key, role, next))
                                  }
                                />
                              </TableCell>
                            )
                          })}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
