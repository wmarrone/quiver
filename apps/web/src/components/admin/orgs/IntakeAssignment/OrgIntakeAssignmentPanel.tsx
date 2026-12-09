import { useState } from 'react'
import {
  ARROW_PATIENT_INTAKE_SLUG,
  sunoFormIdSchema,
  type IntakeAssignmentStatus,
} from '@quiver/types'
import {
  useDeactivateOrgIntakeAssignment,
  useOrgIntakeAssignment,
  useProposeOrgIntakeAssignment,
  useUpsertOrgIntakeAssignment,
} from '@/hooks/useOrgIntakeAssignment'
import { formatDateTime } from '@/lib/format'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Input } from '@quiver/core-ui/components/ui/input'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { IntakeMappingEditor, type IntakeMappingDraft } from './IntakeMappingEditor'
import { IntakeMappingHistoryTable } from './IntakeMappingHistoryTable'

const STATUS_LABELS: Record<IntakeAssignmentStatus, string> = {
  not_connected: 'Not connected',
  active: 'Active',
  drifted: 'Drifted',
}

function StatusBadge({ status }: { status: IntakeAssignmentStatus }) {
  const variant =
    status === 'active' ? 'default' : status === 'drifted' ? 'destructive' : 'secondary'
  return <Badge variant={variant}>{STATUS_LABELS[status]}</Badge>
}

export function OrgIntakeAssignmentPanel({ orgSlug }: { orgSlug: string }) {
  const assignmentQuery = useOrgIntakeAssignment(orgSlug)
  const proposeMutation = useProposeOrgIntakeAssignment(orgSlug)
  const upsertMutation = useUpsertOrgIntakeAssignment(orgSlug)
  const deactivateMutation = useDeactivateOrgIntakeAssignment(orgSlug)

  const [formIdInput, setFormIdInput] = useState('')
  const [validationError, setValidationError] = useState<string | null>(null)
  const [draft, setDraft] = useState<IntakeMappingDraft | null>(null)

  if (assignmentQuery.isLoading) {
    return (
      <div className="flex flex-col gap-3" aria-label="Loading intake assignment">
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-32 w-full" />
      </div>
    )
  }

  if (assignmentQuery.isError) {
    return (
      <div
        className="border-destructive/40 bg-destructive/10 flex items-center justify-between gap-3 rounded-md border px-3 py-2 text-sm"
        role="alert"
      >
        <span className="text-destructive">Unable to load intake assignment.</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => void assignmentQuery.refetch()}
        >
          Retry
        </Button>
      </div>
    )
  }

  const data = assignmentQuery.data
  const status: IntakeAssignmentStatus = data?.status ?? 'not_connected'
  const effectiveFormId =
    formIdInput.length > 0 ? formIdInput : (data?.assignment?.sunoFormId ?? '')

  const handlePropose = async (event: React.FormEvent) => {
    event.preventDefault()
    const parsed = sunoFormIdSchema.safeParse(effectiveFormId)
    if (!parsed.success) {
      setValidationError(parsed.error.issues[0]?.message ?? 'Invalid Suno form ID')
      return
    }
    setValidationError(null)
    try {
      const proposed = await proposeMutation.mutateAsync({ sunoFormId: parsed.data })
      setDraft({
        sunoFormId: proposed.sunoFormId,
        sunoFormTitle: proposed.sunoFormTitle,
        sourceSchemaFingerprint: proposed.sourceSchemaFingerprint,
        questions: proposed.questions,
        headerRoles: proposed.proposedHeaderRoles,
        conceptMappings: proposed.proposedConceptMappings,
        consentMappings: proposed.proposedConsentMappings,
        sectionVerification: proposed.proposedSectionVerification,
        dssi11Mapping: proposed.proposedDssi11Mapping,
      })
    } catch (err) {
      setValidationError(err instanceof Error ? err.message : 'Unable to fetch Suno form schema.')
    }
  }

  const handleSaveDraft = async () => {
    if (draft == null) return
    await upsertMutation.mutateAsync({
      sunoFormId: draft.sunoFormId,
      sunoFormTitle: draft.sunoFormTitle,
      definitionSlug: ARROW_PATIENT_INTAKE_SLUG,
      definitionVersion: 1,
      sourceSchemaFingerprint: draft.sourceSchemaFingerprint,
      sourceSchema: {
        formId: draft.sunoFormId,
        title: draft.sunoFormTitle,
        questions: draft.questions,
      },
      headerRoles: draft.headerRoles,
      conceptMappings: draft.conceptMappings,
      consentMappings: draft.consentMappings,
      sectionVerification: draft.sectionVerification,
      dssi11Mapping: draft.dssi11Mapping,
    })
    setDraft(null)
  }

  const handleDeactivate = async () => {
    await deactivateMutation.mutateAsync()
    setDraft(null)
  }

  return (
    <div className="flex flex-col gap-4">
      <Card>
        <CardHeader className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <CardTitle asChild>
              <h2>Suno patient intake assignment</h2>
            </CardTitle>
            <StatusBadge status={status} />
          </div>
          {data?.assignment != null ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={deactivateMutation.isPending}
              onClick={() => void handleDeactivate()}
            >
              {deactivateMutation.isPending ? 'Deactivating…' : 'Deactivate assignment'}
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {data?.assignment != null ? (
            <div className="text-muted-foreground flex flex-wrap gap-x-6 gap-y-1 text-xs">
              <span>
                Suno form: <strong className="text-foreground">{data.assignment.sunoFormId}</strong>
                {data.assignment.sunoFormTitle ? ` (${data.assignment.sunoFormTitle})` : ''}
              </span>
              <span>
                Active mapping:{' '}
                <strong className="text-foreground">
                  {data.assignment.activeMappingVersionNumber != null
                    ? `v${data.assignment.activeMappingVersionNumber}`
                    : 'None'}
                </strong>
              </span>
              <span>
                Last synced:{' '}
                <strong className="text-foreground">
                  {data.assignment.lastSyncedAt
                    ? formatDateTime(data.assignment.lastSyncedAt)
                    : 'Never'}
                </strong>
              </span>
            </div>
          ) : (
            <p className="text-muted-foreground text-sm">
              No active Suno intake form is assigned to this practice. Scheduled and visit-day syncs
              will make zero Suno form calls until an assignment is saved.
            </p>
          )}

          <form onSubmit={(e) => void handlePropose(e)} className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-sm">
              <span className="font-medium">Suno form ID</span>
              <Input
                aria-label="Suno form ID"
                placeholder="e.g. 3063"
                value={effectiveFormId}
                onChange={(e) => {
                  setFormIdInput(e.target.value)
                  if (validationError != null) setValidationError(null)
                }}
              />
            </label>
            <Button type="submit" disabled={proposeMutation.isPending}>
              {proposeMutation.isPending ? 'Fetching schema…' : 'Fetch schema & propose'}
            </Button>
          </form>

          {validationError != null ? (
            <p className="text-destructive text-sm" role="alert">
              {validationError}
            </p>
          ) : null}
        </CardContent>
      </Card>

      {data != null && data.recentDriftEvents.length > 0 ? (
        <Card aria-label="Schema drift findings">
          <CardHeader>
            <CardTitle asChild>
              <h3>Recent schema drift findings</h3>
            </CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-2 text-sm">
            {data.recentDriftEvents.map((ev) => (
              <div key={ev.slug} className="rounded-md border p-3">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium">
                    Mapping v{ev.mappingVersionNumber} · {ev.driftedSubmissionsCount}/
                    {ev.submissionsCheckedCount} submissions drifted
                  </span>
                  <span className="text-muted-foreground">{formatDateTime(ev.detectedAt)}</span>
                </div>
                <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs">
                  <span>Unknown IDs: {ev.unknownQuestionIds.join(', ') || 'None'}</span>
                  <span>Missing IDs: {ev.missingQuestionIds.join(', ') || 'None'}</span>
                  <span>Changed options: {ev.changedOptionQuestionIds.join(', ') || 'None'}</span>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      ) : null}

      {draft != null ? (
        <IntakeMappingEditor
          draft={draft}
          onChange={setDraft}
          onSave={() => void handleSaveDraft()}
          saving={upsertMutation.isPending}
          saveError={
            upsertMutation.isError
              ? upsertMutation.error instanceof Error
                ? upsertMutation.error.message
                : 'Unable to save mapping.'
              : null
          }
        />
      ) : null}

      <IntakeMappingHistoryTable
        versions={data?.mappingVersions ?? []}
        activeVersionNumber={data?.assignment?.activeMappingVersionNumber ?? null}
      />
    </div>
  )
}
