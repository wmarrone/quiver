import { useOrgFeatureHolders } from '@/hooks/useAccessVisibility'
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
import { ORG_TYPE_BY_KEY, roleKeyDisplayLabel, type FeatureKey, type RoleKey } from '@quiver/types'

const NETWORK_ORG_TYPE_CODE = ORG_TYPE_BY_KEY.get('network')!.code
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import {
  clearNavSectionInOverridesMatrix,
  cloneOverridesMatrix,
  emptyOverridesMatrix,
  enableNavSectionInOverridesMatrix,
  matrixToOverridesPayload,
  overrideRoleColumnsForOrg,
  overridesMatricesEqual,
  overridesPayloadToMatrix,
  type OverrideRoleColumn,
  type OverridesMatrix,
} from './buildOverridesState'
import { AppFeatureAccessAccordion } from './AppFeatureAccessAccordion'
import type { AccessTriState } from './buildDefaultsState'
import { TemplateApplyDialog, type TemplateDialogMode } from './TemplateDiffList'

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
    () =>
      selectedOrg != null
        ? overrideRoleColumnsForOrg(selectedOrg.type, selectedOrg.isPracticeGroup)
        : [],
    [selectedOrg],
  )
  const overridesQuery = useQuery({
    queryKey: ['featureAccessOverrides', orgSlug],
    queryFn: () => client.orgs.getFeatureAccessOverrides(orgSlug),
    enabled: orgSlug.length > 0,
  })
  const holdersQuery = useOrgFeatureHolders(orgSlug || undefined, undefined, orgSlug.length > 0)
  const isRegularNetwork =
    selectedOrg != null &&
    selectedOrg.type === NETWORK_ORG_TYPE_CODE &&
    !selectedOrg.isPracticeGroup
  const [matrix, setMatrix] = useState<OverridesMatrix>(emptyOverridesMatrix())
  const [savedMatrix, setSavedMatrix] = useState<OverridesMatrix>(emptyOverridesMatrix())
  const [dialog, setDialog] = useState<{ open: boolean; mode: TemplateDialogMode }>({
    open: false,
    mode: 'apply',
  })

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
      await qc.invalidateQueries({ queryKey: ['orgFeatureHolders'] })
    },
    onError: () => toast.error('Could not save overrides.'),
  })

  const previewApply = useQuery({
    queryKey: ['featureAccessApplyPreview', orgSlug],
    queryFn: () => client.internalFeatureAccess.previewApplyTemplate([orgSlug]),
    enabled: orgSlug.length > 0,
  })
  const driftedCells = previewApply.data?.diffs[0]?.changes ?? []

  const applyTemplate = useMutation({
    mutationFn: () => client.internalFeatureAccess.applyTemplate({ orgSlugs: [orgSlug] }),
    onSuccess: async (res) => {
      const n = res.diffs[0]?.changes.filter((c) => c.current !== c.next).length ?? 0
      toast.success(`Template applied (${n} cell${n === 1 ? '' : 's'} changed).`)
      setDialog({ open: false, mode: 'apply' })
      await qc.invalidateQueries({ queryKey: ['featureAccessOverrides', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['featureAccess'] })
      await qc.invalidateQueries({ queryKey: ['featureAccessApplyPreview', orgSlug] })
      await qc.invalidateQueries({ queryKey: ['orgFeatureHolders'] })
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
        <div className="flex flex-wrap items-center gap-3">
          {orgSelected && driftedCells.length > 0 ? (
            <button
              type="button"
              className="text-muted-foreground hover:text-foreground text-xs underline-offset-2 hover:underline"
              onClick={() => setDialog({ open: true, mode: 'inspect' })}
            >
              Differs from template ({driftedCells.length} cell
              {driftedCells.length === 1 ? '' : 's'})
            </button>
          ) : null}
          <Button
            type="button"
            variant="outline"
            disabled={!orgSelected}
            onClick={() => setDialog({ open: true, mode: 'apply' })}
          >
            Apply template
          </Button>
        </div>
      </div>

      <TemplateApplyDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        mode={dialog.mode}
        orgName={selectedOrgName}
        changes={driftedCells}
        loading={previewApply.isLoading}
        error={previewApply.isError}
        applying={applyTemplate.isPending}
        onApply={() => applyTemplate.mutate()}
      />

      {orgSlug.length === 0 ? (
        <p className="text-muted-foreground text-sm">Select an organization to edit overrides.</p>
      ) : overridesQuery.isError ? (
        <p className="text-destructive text-sm">Could not load overrides.</p>
      ) : overridesQuery.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading…</p>
      ) : (
        <>
          {holdersQuery.isError ? (
            <div
              role="alert"
              className="border-destructive/40 bg-destructive/5 flex flex-wrap items-center justify-between gap-2 rounded-md border px-3 py-2 text-xs"
            >
              <span className="text-destructive">
                Holder counts could not be loaded. Editing overrides is still available.
              </span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => void holdersQuery.refetch()}
              >
                Retry counts
              </Button>
            </div>
          ) : null}
          <AppFeatureAccessAccordion
            roles={overrideColumns}
            roleLabel={roleColumnLabel}
            holdersOrgSlug={orgSlug}
            holderCounts={holdersQuery.data?.countsByFeature}
            holdersStatus={
              holdersQuery.isError ? 'error' : holdersQuery.isPending ? 'loading' : 'ready'
            }
            isRegularNetwork={isRegularNetwork}
            orgType={selectedOrg?.type}
            isPracticeGroup={selectedOrg?.isPracticeGroup === true}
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
                  ? clearNavSectionInOverridesMatrix(
                      m,
                      sectionKey,
                      overrideColumns,
                      selectedOrg.type,
                    )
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
        </>
      )}
    </div>
  )
}
