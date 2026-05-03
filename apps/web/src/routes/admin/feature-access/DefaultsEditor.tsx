import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import {
  ORG_TYPES,
  roleKeyDisplayLabel,
  roleKeysForOrgType,
  type AppKey,
  type FeatureKey,
  type RoleKey,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { toast } from 'sonner'
import {
  defaultsPayloadToMatrix,
  matrixToDefaultsPayload,
  seedDefaultsMatrixPayload,
  type DefaultsMatrix,
} from './buildDefaultsState'
import { AppFeatureAccessAccordion } from './AppFeatureAccessAccordion'
import type { AccessTriState } from './buildDefaultsState'

function setAppCell(
  matrix: DefaultsMatrix,
  orgType: number,
  appKey: AppKey,
  role: RoleKey,
  next: AccessTriState,
): DefaultsMatrix {
  const apps = { ...matrix.apps }
  const ot = { ...(apps[orgType] ?? {}) }
  const row = { ...(ot[appKey] ?? {}) }
  if (next === 'inherit') {
    delete row[role]
  } else {
    row[role] = next
  }
  const nextOt = { ...ot }
  if (Object.keys(row).length === 0) {
    delete nextOt[appKey]
  } else {
    nextOt[appKey] = row
  }
  const nextApps = { ...apps }
  if (Object.keys(nextOt).length === 0) {
    delete nextApps[orgType]
  } else {
    nextApps[orgType] = nextOt
  }
  return { ...matrix, apps: nextApps }
}

function setFeatureCell(
  matrix: DefaultsMatrix,
  orgType: number,
  featureKey: FeatureKey,
  role: RoleKey,
  next: AccessTriState,
): DefaultsMatrix {
  const features = { ...matrix.features }
  const ot: Partial<Record<FeatureKey, Partial<Record<RoleKey, AccessTriState>>>> = {
    ...(features[orgType] ?? {}),
  }
  const row: Partial<Record<RoleKey, AccessTriState>> = { ...(ot[featureKey] ?? {}) }
  if (next === 'inherit') {
    delete row[role]
  } else {
    row[role] = next
  }
  const nextOt = { ...ot }
  if (Object.keys(row).length === 0) {
    delete nextOt[featureKey]
  } else {
    nextOt[featureKey] = row
  }
  const nextFeatures = { ...features }
  if (Object.keys(nextOt).length === 0) {
    delete nextFeatures[orgType]
  } else {
    nextFeatures[orgType] = nextOt
  }
  return { ...matrix, features: nextFeatures }
}

export function DefaultsEditor() {
  const client = useApiClient()
  const qc = useQueryClient()
  const defaultsQuery = useQuery({
    queryKey: ['featureAccessDefaults'],
    queryFn: () => client.internalFeatureAccess.getDefaults(),
  })
  const [matrix, setMatrix] = useState<DefaultsMatrix>({ apps: {}, features: {} })

  useEffect(() => {
    if (defaultsQuery.data != null) {
      setMatrix(defaultsPayloadToMatrix(defaultsQuery.data))
    }
  }, [defaultsQuery.data])

  const putDefaults = useMutation({
    mutationFn: async () => {
      const body = matrixToDefaultsPayload(matrix)
      await client.internalFeatureAccess.putDefaults(body)
    },
    onSuccess: async () => {
      toast.success('Defaults saved.')
      await qc.invalidateQueries({ queryKey: ['featureAccessDefaults'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not save defaults.'),
  })

  const deleteDefaults = useMutation({
    mutationFn: () => client.internalFeatureAccess.deleteDefaults(),
    onSuccess: async () => {
      toast.success('All default rows cleared.')
      await qc.invalidateQueries({ queryKey: ['featureAccessDefaults'] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not clear defaults.'),
  })

  const resetToSeed = () => {
    if (
      !globalThis.confirm(
        'Replace editor contents with the catalog seed? Unsaved edits will be lost.',
      )
    ) {
      return
    }
    setMatrix(defaultsPayloadToMatrix(seedDefaultsMatrixPayload()))
    toast.message('Editor reset to catalog seed.', {
      description: 'Save to persist to the server.',
    })
  }

  if (defaultsQuery.isError) {
    return <p className="text-destructive text-sm">Could not load defaults.</p>
  }

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        <strong>On</strong> writes an explicit allow row (
        <code className="text-xs">enabled: true</code>
        ). <strong>Off</strong> means inherit (no row for that cell—access follows lower layers
        only). Saving replaces all rows in <code className="text-xs">app_default</code> and{' '}
        <code className="text-xs">feature_default</code>.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" onClick={resetToSeed}>
          Reset editor to catalog seed
        </Button>
        <Button
          type="button"
          variant="destructive"
          disabled={deleteDefaults.isPending}
          onClick={() => {
            if (
              globalThis.confirm(
                'Clear all global default rows? This cannot be undone from the UI.',
              )
            ) {
              deleteDefaults.mutate()
            }
          }}
        >
          Clear all defaults (API)
        </Button>
        <Button
          type="button"
          disabled={putDefaults.isPending || defaultsQuery.isLoading}
          onClick={() => putDefaults.mutate()}
        >
          Save defaults
        </Button>
      </div>

      <Tabs defaultValue={String(ORG_TYPES[0]!.code)}>
        <TabsList className="flex h-auto flex-wrap">
          {ORG_TYPES.map((ot) => (
            <TabsTrigger key={ot.code} value={String(ot.code)} className="text-xs">
              {ot.name}
            </TabsTrigger>
          ))}
        </TabsList>
        {ORG_TYPES.map((ot) => {
          const roles = roleKeysForOrgType(ot.code)
          return (
            <TabsContent key={ot.code} value={String(ot.code)} className="pt-4">
              <AppFeatureAccessAccordion
                homeOrgTypeCode={ot.code}
                roles={roles}
                roleLabel={(role) => roleKeyDisplayLabel(role as RoleKey)}
                getAppAccess={(appKey, role) =>
                  matrix.apps[ot.code]?.[appKey]?.[role as RoleKey] ?? 'inherit'
                }
                onAppAccessChange={(appKey, role, next) =>
                  setMatrix((m) => setAppCell(m, ot.code, appKey, role as RoleKey, next))
                }
                getFeatureAccess={(featureKey, role) =>
                  matrix.features[ot.code]?.[featureKey]?.[role as RoleKey] ?? 'inherit'
                }
                onFeatureAccessChange={(featureKey, role, next) =>
                  setMatrix((m) => setFeatureCell(m, ot.code, featureKey, role as RoleKey, next))
                }
              />
            </TabsContent>
          )
        })}
      </Tabs>
    </div>
  )
}
