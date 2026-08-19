import { useApiClient } from '@/providers/ApiClientProvider'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { Label } from '@quiver/core-ui/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@quiver/core-ui/components/ui/select'
import { roleKeyDisplayLabel, type FeatureKey, type RoleKey } from '@quiver/types'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  clearNavSectionInOverridesMatrix,
  cloneOverridesMatrix,
  emptyOverridesMatrix,
  enableNavSectionInOverridesMatrix,
  matrixToOverridesPayload,
  overrideRoleColumnsForOrgType,
  overridesMatricesEqual,
  overridesPayloadToMatrix,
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

function roleColumnLabel(role: string): string {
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
  const selectedOrg = useMemo(
    () => (orgsQuery.data ?? []).find((o) => o.slug === orgSlug),
    [orgsQuery.data, orgSlug],
  )
  const overrideColumns = useMemo(
    () => (selectedOrg != null ? overrideRoleColumnsForOrgType(selectedOrg.type) : []),
    [selectedOrg],
  )
  const overridesQuery = useQuery({
    queryKey: ['featureAccessOverrides', orgSlug],
    queryFn: () => client.orgs.getFeatureAccessOverrides(orgSlug),
    enabled: orgSlug.length > 0,
  })
  const [matrix, setMatrix] = useState<OverridesMatrix>(emptyOverridesMatrix())
  const [savedMatrix, setSavedMatrix] = useState<OverridesMatrix>(emptyOverridesMatrix())
  const [advancedOpen, setAdvancedOpen] = useState(false)

  useEffect(() => {
    if (overridesQuery.data != null) {
      const loaded = overridesPayloadToMatrix(overridesQuery.data)
      setMatrix(cloneOverridesMatrix(loaded))
      setSavedMatrix(cloneOverridesMatrix(loaded))
    }
  }, [overridesQuery.data])

  const isDirty = useMemo(
    () => !overridesMatricesEqual(matrix, savedMatrix, overrideColumns),
    [matrix, savedMatrix, overrideColumns],
  )

  const putOverrides = useMutation({
    mutationFn: async () => {
      const body = matrixToOverridesPayload(matrix, overrideColumns)
      await client.orgs.putFeatureAccessOverrides(orgSlug, body)
    },
    onSuccess: async () => {
      toast.success('Overrides saved.')
      await qc.invalidateQueries({ queryKey: ['featureAccessOverrides', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not save overrides.'),
  })

  const previewApply = useQuery({
    queryKey: ['featureAccessApplyPreview', orgSlug],
    queryFn: () => client.internalFeatureAccess.previewApplyTemplate([orgSlug]),
    enabled: advancedOpen && orgSlug.length > 0,
  })

  const applyTemplate = useMutation({
    mutationFn: () => client.internalFeatureAccess.applyTemplate({ orgSlugs: [orgSlug] }),
    onSuccess: async (res) => {
      const n = res.diffs[0]?.changes.filter((c) => c.current !== c.next).length ?? 0
      toast.success(`Template applied (${n} cell${n === 1 ? '' : 's'} changed).`)
      setAdvancedOpen(false)
      await qc.invalidateQueries({ queryKey: ['featureAccessOverrides', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
    },
    onError: () => toast.error('Could not apply template.'),
  })

  const discardChanges = () => {
    setMatrix(cloneOverridesMatrix(savedMatrix))
    toast.message('Unsaved changes discarded.')
  }

  const orgSelected = orgSlug.length > 0
  const selectedOrgName = selectedOrg?.name?.trim() || '—'

  return (
    <div className="space-y-4">
      <p className="text-muted-foreground text-sm">
        This grid is the live grant list for the organization. <strong>On</strong> means granted;{' '}
        <strong>off</strong> means not granted. Type defaults do not cascade after create — use
        Apply template to copy the current template onto this org.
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
              <SelectItem key={o.slug} value={o.slug} data-slug={o.slug}>
                {o.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!orgSelected || overridesQuery.isFetching}
            onClick={() => void overridesQuery.refetch()}
          >
            Reload from server
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={!isDirty || putOverrides.isPending || !orgSelected}
            onClick={discardChanges}
          >
            Discard changes
          </Button>
          <Button
            type="button"
            disabled={
              !isDirty || putOverrides.isPending || !orgSelected || overridesQuery.isLoading
            }
            onClick={() => putOverrides.mutate()}
          >
            {putOverrides.isPending ? 'Saving…' : 'Save grants'}
          </Button>
        </div>
        <Button
          type="button"
          variant="outline"
          disabled={!orgSelected}
          onClick={() => setAdvancedOpen(true)}
        >
          Apply template
        </Button>
      </div>

      <Dialog open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>Apply template</DialogTitle>
            <DialogDescription>
              Replace {selectedOrgName}&apos;s checklist with the current type defaults. Cells that
              will turn off are listed below.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            {previewApply.isLoading ? (
              <p className="text-muted-foreground text-sm">Loading diff…</p>
            ) : previewApply.isError ? (
              <p className="text-destructive text-sm">Could not load the template diff.</p>
            ) : (
              <ul className="text-muted-foreground max-h-48 list-disc overflow-auto pl-5 text-sm">
                {(previewApply.data?.diffs[0]?.changes ?? [])
                  .filter((c) => c.current && !c.next)
                  .map((c) => (
                    <li key={`${c.roleKey}:${c.featureKey}`}>
                      {c.featureKey} · {c.roleKey} — will turn off
                    </li>
                  ))}
                {(previewApply.data?.diffs[0]?.changes ?? []).filter((c) => c.current && !c.next)
                  .length === 0 ? (
                  <li>No cells will turn off.</li>
                ) : null}
              </ul>
            )}
            <div className="flex justify-end">
              <Button
                type="button"
                variant="secondary"
                disabled={applyTemplate.isPending || previewApply.isLoading}
                onClick={() => applyTemplate.mutate()}
              >
                {applyTemplate.isPending ? 'Applying…' : 'Apply template to this org'}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {orgSlug.length === 0 ? (
        <p className="text-muted-foreground text-sm">Select an organization to edit overrides.</p>
      ) : overridesQuery.isError ? (
        <p className="text-destructive text-sm">Could not load overrides.</p>
      ) : overridesQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : (
        <AppFeatureAccessAccordion
          roles={overrideColumns}
          roleLabel={roleColumnLabel}
          getFeatureAccess={(featureKey, role) =>
            matrix.features[featureKey]?.[role as OverrideRoleColumn] ?? 'disabled'
          }
          onFeatureAccessChange={(featureKey, role, next) =>
            setMatrix((m) =>
              setOverrideFeatureCell(m, featureKey, role as OverrideRoleColumn, next),
            )
          }
          onClearNavSection={(sectionKey) =>
            setMatrix((m) =>
              selectedOrg != null
                ? clearNavSectionInOverridesMatrix(m, sectionKey, overrideColumns, selectedOrg.type)
                : m,
            )
          }
          onEnableNavSection={(sectionKey) =>
            setMatrix((m) =>
              selectedOrg != null
                ? enableNavSectionInOverridesMatrix(
                    m,
                    sectionKey,
                    overrideColumns,
                    selectedOrg.type,
                  )
                : m,
            )
          }
        />
      )}
    </div>
  )
}
