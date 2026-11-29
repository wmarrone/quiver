import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  FEATURE_DEFAULT_ORG_GROUPS,
  featuresInNavSection,
  roleKeyDisplayLabel,
  roleKeysForOrg,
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
  type DefaultsMatrix,
} from './buildDefaultsState'
import {
  AppFeatureAccessAccordion,
  type FeatureAccessColumnGroup,
} from './AppFeatureAccessAccordion'
import type { AccessTriState } from './buildDefaultsState'

const DEFAULTS_COLUMN_GROUPS: readonly FeatureAccessColumnGroup[] = FEATURE_DEFAULT_ORG_GROUPS.map(
  (group) => ({
    id: group.id,
    label: group.label,
    columns: roleKeysForOrg(group.orgType, group.isPracticeGroup).map((role) => ({
      id: `${group.orgType}:${role}`,
      label: roleKeyDisplayLabel(role),
    })),
  }),
)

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
  for (const group of FEATURE_DEFAULT_ORG_GROUPS) {
    const roles = roleKeysForOrg(group.orgType, group.isPracticeGroup)
    for (const fk of featureKeys) {
      for (const role of roles) {
        m = setFeatureCell(m, group.orgType, fk, role, 'disabled')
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
  for (const group of FEATURE_DEFAULT_ORG_GROUPS) {
    const roles = roleKeysForOrg(group.orgType, group.isPracticeGroup)
    for (const fk of featureKeys) {
      for (const role of roles) {
        m = setFeatureCell(m, group.orgType, fk, role, 'enabled')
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
        ). <strong>Off</strong> means the template does not grant that cell. Saving replaces all
        rows in <code className="text-xs">feature_default</code>. Existing orgs do not change until
        you apply the template.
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
      </div>

      <p className="text-muted-foreground text-xs">
        Non-impersonating platform org admins use operator APIs, not this matrix, for their own
        session. Platform columns apply to platform users without the admin flag and are stored like
        any other org-type default.
      </p>

      <AppFeatureAccessAccordion
        columnGroups={DEFAULTS_COLUMN_GROUPS}
        getFeatureAccess={(featureKey, columnId) => {
          const { orgType, role } = parseDefaultsColumnId(columnId)
          return matrix.features[orgType]?.[featureKey]?.[role] ?? 'disabled'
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
