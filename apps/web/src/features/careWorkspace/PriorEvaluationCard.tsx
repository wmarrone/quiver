import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import type { CareVisitWorkspaceResponse } from '@quiver/types'
import { Button } from '@quiver/core-ui/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@quiver/core-ui/components/ui/card'
import { visitWorkspacePath } from '@/features/presenter/presenterSettings'
import { formatDate } from '@/lib/format'

export interface PriorEvaluationCardProps {
  patientSlug: string
  workspace: CareVisitWorkspaceResponse
}

function defaultExpandedFor(railMode: CareVisitWorkspaceResponse['railMode']): boolean {
  return railMode === 'fitting' || railMode === 'unmapped'
}

/**
 * Read-only summary of the patient's newest prior evaluation workspace (QVR-268-AC2c).
 * Expanded by default for fitting/unmapped visits; collapsed by default for eval/eval_and_fitting;
 * omitted for unsupported visits.
 */
export function PriorEvaluationCard({ patientSlug, workspace }: PriorEvaluationCardProps) {
  const { railMode, priorEvaluationContext: prior } = workspace
  const [expanded, setExpanded] = useState(() => defaultExpandedFor(railMode))

  useEffect(() => {
    setExpanded(defaultExpandedFor(railMode))
  }, [railMode, workspace.visitSlug])

  if (railMode === 'unsupported') return null

  if (prior == null) {
    if (railMode === 'fitting') {
      return (
        <Card data-testid="prior-evaluation-empty">
          <CardContent className="text-muted-foreground py-3 text-sm">
            No earlier Arrow Care evaluation found.
          </CardContent>
        </Card>
      )
    }
    return null
  }

  const dateLabel = prior.visitDate != null ? formatDate(prior.visitDate) : 'earlier visit'
  const populatedLabels = [
    prior.resultsOutcome != null ? 'Results & outcome recorded' : null,
    prior.styleSelection != null ? 'Style selection recorded' : null,
    prior.coveragePresentation != null ? 'Coverage presentation recorded' : null,
  ].filter((x): x is string => x != null)

  return (
    <Card data-testid="prior-evaluation-card">
      <CardHeader className="flex flex-row items-center justify-between gap-2 py-3">
        <CardTitle className="text-base">Earlier evaluation on {dateLabel}</CardTitle>
        <div className="flex items-center gap-2">
          <Button asChild size="sm" variant="link" className="h-auto p-0">
            <Link to={visitWorkspacePath(patientSlug, prior.visitSlug)}>Open earlier visit</Link>
          </Button>
          <Button
            type="button"
            size="sm"
            variant="outline"
            aria-expanded={expanded}
            onClick={() => setExpanded((prev) => !prev)}
          >
            {expanded ? 'Collapse' : 'Expand'}
          </Button>
        </div>
      </CardHeader>

      {expanded ? (
        <CardContent className="pt-0 text-sm" data-testid="prior-evaluation-body">
          {populatedLabels.length > 0 ? (
            <ul className="list-disc space-y-1 pl-5">
              {populatedLabels.map((label) => (
                <li key={label}>{label}</li>
              ))}
            </ul>
          ) : (
            <p className="text-muted-foreground">
              Earlier evaluation notes are available on that visit.
            </p>
          )}
        </CardContent>
      ) : null}
    </Card>
  )
}
