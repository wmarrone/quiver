import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import {
  FEATURE_SETS,
  ORG_TYPES,
  PLATFORM_ORG_TYPE_CODE,
  roleKeyDisplayLabel,
  roleKeysForOrgType,
  type FeatureKey,
  type FeatureSetKey,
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

function clearFeatureSetInDefaultsMatrix(
  matrix: DefaultsMatrix,
  orgType: number,
  setKey: FeatureSetKey,
  roles: readonly RoleKey[],
): DefaultsMatrix {
  const def = FEATURE_SETS.find((s) => s.key === setKey)
  if (def == null) {
    return matrix
  }
  let m = matrix
  for (const fk of def.features) {
    for (const role of roles) {
      m = setFeatureCell(m, orgType, fk, role, 'inherit')
    }
  }
  return m
}

export function DefaultsEditor() {
  const client = useApiClient()
  const qc = useQueryClient()
  const defaultsQuery = useQuery({
    queryKey: ['featureAccessDefaults'],
    queryFn: () => client.internalFeatureAccess.getDefaults(),
  })
  const [matrix, setMatrix] = useState<DefaultsMatrix>({ features: {} })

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
        only). Saving replaces all rows in <code className="text-xs">feature_default</code>.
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
            <TabsContent key={ot.code} value={String(ot.code)}>
              {ot.code === PLATFORM_ORG_TYPE_CODE ? (
                <p className="text-muted-foreground mb-3 text-xs">
                  Non-impersonating platform org admins use operator APIs, not this matrix, for
                  their own session. These cells apply to platform users without the admin flag and
                  are stored like any other org-type default.
                </p>
              ) : null}
              <AppFeatureAccessAccordion
                roles={roles}
                roleLabel={(role) => roleKeyDisplayLabel(role as RoleKey)}
                getFeatureAccess={(featureKey, role) =>
                  matrix.features[ot.code]?.[featureKey]?.[role as RoleKey] ?? 'inherit'
                }
                onFeatureAccessChange={(featureKey, role, next) =>
                  setMatrix((m) => setFeatureCell(m, ot.code, featureKey, role as RoleKey, next))
                }
                onClearFeatureSet={(setKey) =>
                  setMatrix((m) => clearFeatureSetInDefaultsMatrix(m, ot.code, setKey, roles))
                }
              />
            </TabsContent>
          )
        })}
      </Tabs>
    </div>
  )
}
