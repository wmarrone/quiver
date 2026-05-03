import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@quiver/core-ui/components/ui/table'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@quiver/core-ui/components/ui/tabs'
import {
  APPS,
  FEATURES_BY_APP,
  ORG_TYPES,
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
import { ThreeStateToggle } from './ThreeStateToggle'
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
  row[role] = next
  ot[appKey] = row
  apps[orgType] = ot
  return { ...matrix, apps }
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
  row[role] = next
  ot[featureKey] = row
  features[orgType] = ot
  return { ...matrix, features }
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
        Each cell is <strong>Inherit</strong> (no row, resolves off), <strong>Off</strong> (
        <code className="text-xs">enabled: false</code>), or <strong>On</strong> (
        <code className="text-xs">enabled: true</code>). Saving replaces all rows in{' '}
        <code className="text-xs">app_default</code> and{' '}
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
            <TabsContent key={ot.code} value={String(ot.code)} className="space-y-6 pt-4">
              <div className="space-y-2">
                <Label className="text-base">Apps</Label>
                <div className="overflow-x-auto rounded-md border">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead className="bg-background sticky left-0 z-10 min-w-[140px]">
                          App
                        </TableHead>
                        {roles.map((role) => (
                          <TableHead key={role} className="min-w-[120px] text-center text-xs">
                            {role}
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
                          {roles.map((role) => {
                            const v = matrix.apps[ot.code]?.[app.key]?.[role] ?? 'inherit'
                            return (
                              <TableCell key={role} className="p-1">
                                <ThreeStateToggle
                                  value={v}
                                  onChange={(next) =>
                                    setMatrix((m) => setAppCell(m, ot.code, app.key, role, next))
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
                            {roles.map((role) => (
                              <TableHead key={role} className="min-w-[120px] text-center text-xs">
                                {role}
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
                              {roles.map((role) => {
                                const v = matrix.features[ot.code]?.[f.key]?.[role] ?? 'inherit'
                                return (
                                  <TableCell key={role} className="p-1">
                                    <ThreeStateToggle
                                      value={v}
                                      onChange={(next) =>
                                        setMatrix((m) =>
                                          setFeatureCell(m, ot.code, f.key, role, next),
                                        )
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
            </TabsContent>
          )
        })}
      </Tabs>
    </div>
  )
}
