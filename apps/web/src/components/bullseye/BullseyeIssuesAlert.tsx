import type { BullseyeIssue, BullseyePreviewResponse } from '@quiver/types'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'
import { ApiError } from '@quiver/api-client'

type BullseyeIssuesAlertProps = {
  preview: BullseyePreviewResponse | undefined
  computeError: unknown
  computeTitle?: string
}

function issuesFromComputeError(error: unknown): BullseyeIssue[] {
  if (error instanceof ApiError && error.detail != null && error.detail.length > 0) {
    return [
      {
        code: 'missing_targets',
        severity: 'error',
        message: error.detail,
      },
    ]
  }
  if (error instanceof ApiError) {
    return [
      {
        code: 'missing_rem_data',
        severity: 'error',
        message: error.detail ?? error.title,
      },
    ]
  }
  return [
    {
      code: 'missing_rem_data',
      severity: 'error',
      message:
        'The bullseye score could not be computed. Try refreshing or choosing different measures.',
    },
  ]
}

export function BullseyeIssuesAlert({
  preview,
  computeError,
  computeTitle,
}: BullseyeIssuesAlertProps) {
  const issues =
    preview != null && preview.issues.length > 0
      ? preview.issues
      : computeError != null
        ? issuesFromComputeError(computeError)
        : (preview?.issues ?? [])

  if (issues.length === 0 && computeError == null) return null

  const hasError = issues.some((i) => i.severity === 'error') || computeError != null
  const title =
    computeTitle ?? (hasError ? 'Bullseye score not available' : 'Bullseye score not computed')

  return (
    <Alert variant={hasError ? 'destructive' : 'default'}>
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription className="space-y-2">
        {computeError == null && preview != null && !preview.canCompute ? (
          <p>
            The measurements below were loaded from the selected audiogram and REM data. Fix the
            issues listed to enable scoring, or choose a different REM session.
          </p>
        ) : null}
        {computeError != null ? (
          <p>
            Showing available measurement data below. The score and bullseye chart require a
            complete REM verification set.
          </p>
        ) : null}
        <ul className="list-disc space-y-1 pl-5">
          {issues.map((issue, index) => (
            <li key={`${issue.code}-${index}`}>
              {issue.severity === 'warning' ? (
                <span className="text-muted-foreground">Note: </span>
              ) : null}
              {issue.message}
            </li>
          ))}
        </ul>
      </AlertDescription>
    </Alert>
  )
}
