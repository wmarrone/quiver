import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '@quiver/api-client'
import { visibleStepKeysForWorkspace, type CareVisitWorkspaceStepKey } from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { QueryError } from '@/components/common/QueryError'
import { PriorEvaluationCard } from './PriorEvaluationCard'
import { WORKSPACE_STEP_BY_KEY, WORKSPACE_STEP_PLACEHOLDER_COPY } from './stepRegistry'
import {
  useCareVisitWorkspace,
  useCareVisitWorkspaceGate,
  usePatchCareVisitWorkspaceSection,
} from './useCareVisitWorkspace'
import { WorkspaceHeader } from './WorkspaceHeader'
import { WorkspacePresenterBar } from './WorkspacePresenterBar'
import { WorkspaceStepRail } from './WorkspaceStepRail'

export interface CareVisitWorkspacePageProps {
  patientSlug: string
  visitSlug: string
}

/**
 * Arrow Care visit workspace page (QVR-268).
 * Customer clinical route only (`/clinical-review/:patientSlug/visits/:visitSlug`).
 */
export function CareVisitWorkspacePage({ patientSlug, visitSlug }: CareVisitWorkspacePageProps) {
  const gate = useCareVisitWorkspaceGate()
  const workspaceQuery = useCareVisitWorkspace(patientSlug, visitSlug)
  const patchMutation = usePatchCareVisitWorkspaceSection(patientSlug, visitSlug)

  const workspace = workspaceQuery.data
  const visibleSteps = useMemo(() => {
    if (workspace == null) return [] as readonly CareVisitWorkspaceStepKey[]
    return visibleStepKeysForWorkspace(workspace.railMode, workspace.priorEvaluationContext != null)
  }, [workspace])

  const [selectedStep, setSelectedStep] = useState<CareVisitWorkspaceStepKey>('intake')

  useEffect(() => {
    if (visibleSteps.length > 0 && !visibleSteps.includes(selectedStep)) {
      setSelectedStep(visibleSteps[0]!)
    }
  }, [selectedStep, visibleSteps])

  if (gate.isLoading) {
    return (
      <div className="flex flex-col gap-4 p-4" data-testid="workspace-loading">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (!gate.enabled) {
    return (
      <div className="flex flex-col gap-4 p-4" data-testid="workspace-unavailable">
        <Alert>
          <AlertTitle>Visit workspace unavailable</AlertTitle>
          <AlertDescription>
            Arrow Care visit workspace is not enabled yet.{' '}
            <Link
              className="text-primary underline"
              to={`/clinical-review/${encodeURIComponent(patientSlug)}`}
            >
              Return to patient chart
            </Link>
          </AlertDescription>
        </Alert>
      </div>
    )
  }

  if (workspaceQuery.isLoading) {
    return (
      <div className="flex flex-col gap-4 p-4" data-testid="workspace-loading">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-48 w-full" />
      </div>
    )
  }

  if (workspaceQuery.isError || workspace == null) {
    const isNotFound =
      workspaceQuery.error instanceof ApiError && workspaceQuery.error.status === 404
    if (isNotFound) {
      return (
        <div className="flex flex-col gap-4 p-4" data-testid="workspace-not-found">
          <Alert variant="warning">
            <AlertTitle>Visit not found</AlertTitle>
            <AlertDescription>
              This visit could not be found for this patient.{' '}
              <Link
                className="text-primary underline"
                to={`/clinical-review/${encodeURIComponent(patientSlug)}`}
              >
                Return to patient chart
              </Link>
            </AlertDescription>
          </Alert>
        </div>
      )
    }
    return (
      <div className="p-4">
        <QueryError
          message="Could not load the visit workspace."
          onRetry={() => void workspaceQuery.refetch()}
        />
      </div>
    )
  }

  const activeDef = WORKSPACE_STEP_BY_KEY.get(selectedStep)
  const activeEnvelope = activeDef != null ? workspace.sections[activeDef.sectionKey] : null

  return (
    <div className="flex flex-col gap-4 p-4" data-testid="care-visit-workspace">
      <WorkspaceHeader
        patientSlug={patientSlug}
        workspace={workspace}
        onNavigateToIntake={() => setSelectedStep('intake')}
      />

      <WorkspacePresenterBar patientSlug={patientSlug} visitSlug={visitSlug} />

      {patchMutation.conflict != null ? (
        <Alert variant="warning" data-testid="workspace-conflict-alert">
          <AlertTitle>Section updated elsewhere</AlertTitle>
          <AlertDescription>
            Another change was saved to this section. The latest data has been loaded so you can
            review and save again.
          </AlertDescription>
        </Alert>
      ) : null}

      {workspace.railMode === 'unsupported' ? (
        <Alert data-testid="workspace-unsupported-banner">
          <AlertTitle>Care workspace coming soon for this visit type</AlertTitle>
          <AlertDescription>
            You can still use the patient display controls above for this visit.
          </AlertDescription>
        </Alert>
      ) : null}

      {workspace.railMode === 'unmapped' ? (
        <Alert variant="warning" data-testid="workspace-unmapped-banner">
          <AlertTitle>This appointment type isn&apos;t mapped yet. Ask your manager.</AlertTitle>
          <AlertDescription>
            All counseling steps are shown so you can keep working during this visit.
          </AlertDescription>
        </Alert>
      ) : null}

      <PriorEvaluationCard patientSlug={patientSlug} workspace={workspace} />

      {visibleSteps.length > 0 && activeDef != null ? (
        <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
          <WorkspaceStepRail
            steps={visibleSteps}
            stepStatuses={workspace.stepStatuses}
            activeStep={selectedStep}
            onSelectStep={setSelectedStep}
          />

          <Card data-testid="workspace-step-panel">
            <CardHeader>
              <CardTitle>{activeDef.label}</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {activeEnvelope?.unreadable === true ? (
                <Alert variant="warning" data-testid="workspace-section-unreadable">
                  <AlertTitle>Saved notes for this step could not be read</AlertTitle>
                  <AlertDescription>
                    Other steps on this visit are unaffected. You can re-enter this step once its
                    form is available.
                  </AlertDescription>
                </Alert>
              ) : null}

              {activeDef.Panel != null ? (
                <activeDef.Panel
                  patientSlug={patientSlug}
                  visitSlug={visitSlug}
                  workspace={workspace}
                  sectionKey={activeDef.sectionKey}
                  saving={patchMutation.isPending}
                  onSaveSection={async (payload) => {
                    await patchMutation.mutateAsync({
                      sectionKey: activeDef.sectionKey,
                      expectedVersion: activeEnvelope?.version ?? 0,
                      payload,
                    })
                  }}
                />
              ) : (
                <p
                  className="text-muted-foreground text-sm"
                  data-testid="workspace-step-placeholder"
                >
                  {WORKSPACE_STEP_PLACEHOLDER_COPY}
                </p>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  )
}
