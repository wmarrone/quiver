import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import {
  featuresInNavSection,
  ORG_TYPES,
  roleKeyDisplayLabel,
  roleKeysForOrgType,
  type FeatureKey,
  type NavSectionKey,
  type RoleKey,
} from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  cloneDefaultsMatrix,
  defaultsMatricesEqual,
  defaultsPayloadToMatrix,
  matrixToDefaultsPayload,
  seedDefaultsMatrixPayload,
  type DefaultsMatrix,
} from './buildDefaultsState'
import {
  AppFeatureAccessAccordion,
  type FeatureAccessColumnGroup,
} from './AppFeatureAccessAccordion'
import type { AccessTriState } from './buildDefaultsState'
import { shouldShowFeatureAccessSwitch } from './platformFeatureAccessUi'

const DEFAULTS_COLUMN_GROUPS: readonly FeatureAccessColumnGroup[] = ORG_TYPES.map((ot) => ({
  id: String(ot.code),
  label: ot.name,
  columns: roleKeysForOrgType(ot.code).map((role) => ({
    id: `${ot.code}:${role}`,
    label: roleKeyDisplayLabel(role),
  })),
}))

function parseDefaultsColumnId(columnId: string): { orgType: number; role: RoleKey } {
  const sep = columnId.indexOf(':')
  const orgType = Number(columnId.slice(0, sep))
  const role = columnId.slice(sep + 1) as RoleKey
  return { orgType, role }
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

function clearNavSectionInDefaultsMatrix(
  matrix: DefaultsMatrix,
  sectionKey: NavSectionKey,
): DefaultsMatrix {
  const featureKeys = featuresInNavSection(sectionKey).map((f) => f.key)
  let m = matrix
  for (const ot of ORG_TYPES) {
    const roles = roleKeysForOrgType(ot.code)
    for (const fk of featureKeys) {
      for (const role of roles) {
        const columnId = `${ot.code}:${role}`
        if (!shouldShowFeatureAccessSwitch(fk, columnId)) {
          continue
        }
        m = setFeatureCell(m, ot.code, fk, role, 'inherit')
      }
    }
  }
  return m
}

function enableNavSectionInDefaultsMatrix(
  matrix: DefaultsMatrix,
  sectionKey: NavSectionKey,
): DefaultsMatrix {
  const featureKeys = featuresInNavSection(sectionKey).map((f) => f.key)
  let m = matrix
  for (const ot of ORG_TYPES) {
    const roles = roleKeysForOrgType(ot.code)
    for (const fk of featureKeys) {
      for (const role of roles) {
        const columnId = `${ot.code}:${role}`
        if (!shouldShowFeatureAccessSwitch(fk, columnId)) {
          continue
        }
        m = setFeatureCell(m, ot.code, fk, role, 'enabled')
      }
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
  const [savedMatrix, setSavedMatrix] = useState<DefaultsMatrix>({ features: {} })
  const [advancedOpen, setAdvancedOpen] = useState(false)

  useEffect(() => {
    if (defaultsQuery.data != null) {
      const loaded = defaultsPayloadToMatrix(defaultsQuery.data)
      setMatrix(cloneDefaultsMatrix(loaded))
      setSavedMatrix(cloneDefaultsMatrix(loaded))
    }
  }, [defaultsQuery.data])

  const isDirty = useMemo(() => !defaultsMatricesEqual(matrix, savedMatrix), [matrix, savedMatrix])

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

  const resetToSeed = () => {
    setMatrix(defaultsPayloadToMatrix(seedDefaultsMatrixPayload()))
    setAdvancedOpen(false)
    toast.message('Editor reset to catalog seed.', {
      description: 'Save to persist to the server.',
    })
  }

  const discardChanges = () => {
    setMatrix(cloneDefaultsMatrix(savedMatrix))
    toast.message('Unsaved changes discarded.')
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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || putDefaults.isPending}
            onClick={discardChanges}
          >
            Discard changes
          </Button>
          <Button
            type="button"
            disabled={!isDirty || putDefaults.isPending || defaultsQuery.isLoading}
            onClick={() => putDefaults.mutate()}
          >
            {putDefaults.isPending ? 'Saving…' : 'Save defaults'}
          </Button>
        </div>
        <Button type="button" variant="outline" onClick={() => setAdvancedOpen(true)}>
          Advanced
        </Button>
      </div>

      <Dialog open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Advanced</DialogTitle>
            <DialogDescription className="sr-only">
              Reset the feature access defaults editor to the catalog seed baseline.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-muted-foreground text-sm">
              <strong>Reset editor to catalog seed</strong> loads Quiver&apos;s built-in default
              policy from the feature catalog into the editor. That baseline defines which features
              are on for each organization type and role (for example, acquisitions for customer
              roles, manage users for admins and practice managers).
            </p>
            <p className="text-muted-foreground text-sm">
              This updates the matrix in your browser only—it does not change the database until you
              click <strong>Save defaults</strong>. Any unsaved edits in the editor will be lost.
            </p>
            <div className="flex justify-end">
              <Button type="button" variant="secondary" onClick={resetToSeed}>
                Reset editor to catalog seed
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <p className="text-muted-foreground text-xs">
        Non-impersonating platform org admins use operator APIs, not this matrix, for their own
        session. Platform columns apply to platform users without the admin flag and are stored like
        any other org-type default.
      </p>

      <AppFeatureAccessAccordion
        columnGroups={DEFAULTS_COLUMN_GROUPS}
        getFeatureAccess={(featureKey, columnId) => {
          const { orgType, role } = parseDefaultsColumnId(columnId)
          return matrix.features[orgType]?.[featureKey]?.[role] ?? 'inherit'
        }}
        onFeatureAccessChange={(featureKey, columnId, next) => {
          const { orgType, role } = parseDefaultsColumnId(columnId)
          setMatrix((m) => setFeatureCell(m, orgType, featureKey, role, next))
        }}
        onClearNavSection={(sectionKey) =>
          setMatrix((m) => clearNavSectionInDefaultsMatrix(m, sectionKey))
        }
        onEnableNavSection={(sectionKey) =>
          setMatrix((m) => enableNavSectionInDefaultsMatrix(m, sectionKey))
        }
      />
    </div>
  )
}
