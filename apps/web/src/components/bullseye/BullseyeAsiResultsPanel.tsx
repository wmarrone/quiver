import { ApiError } from '@quiver/api-client'
import type { ArrowSpeechIndexComputeResponse, ArrowSpeechIndexIssue } from '@quiver/types'
import {
  ArrowSpeechIndexCard,
  AsiAudiogramPanel,
} from '@quiver/core-ui/components/arrowSpeechIndex'
import { Alert, AlertDescription, AlertTitle } from '@quiver/core-ui/components/ui/alert'

type BullseyeAsiResultsPanelProps = {
  audgData: unknown
  result?: ArrowSpeechIndexComputeResponse
  issues?: ArrowSpeechIndexIssue[]
  error?: unknown
  isLoading?: boolean
}

export function BullseyeAsiResultsPanel({
  audgData,
  result,
  issues = result?.issues ?? [],
  error,
  isLoading = false,
}: BullseyeAsiResultsPanelProps) {
  const visibleIssues = issues.filter((issue) => issue.severity !== 'info')

  return (
    <section className="space-y-4" aria-labelledby="arrow-speech-index-heading">
      <div>
        <h2 id="arrow-speech-index-heading" className="text-xl font-semibold tracking-tight">
          Arrow Speech Index
        </h2>
        <p className="text-muted-foreground text-sm">
          Speech audibility for unaided, aided-to-target, and actual-aided conditions.
        </p>
      </div>

      {visibleIssues.map((issue, index) => (
        <Alert
          key={`${issue.code}-${issue.condition ?? 'global'}-${index}`}
          variant={issue.severity === 'error' ? 'destructive' : 'default'}
        >
          <AlertTitle>{issue.severity === 'error' ? 'Data gap' : 'Note'}</AlertTitle>
          <AlertDescription>{issue.message}</AlertDescription>
        </Alert>
      ))}

      {error != null ? (
        <Alert variant="destructive">
          <AlertTitle>Unable to compute Arrow Speech Index</AlertTitle>
          <AlertDescription>
            {error instanceof ApiError
              ? (error.detail ?? error.title)
              : 'An error occurred while computing Arrow Speech Index.'}
          </AlertDescription>
        </Alert>
      ) : null}

      <div className={isLoading ? 'opacity-60' : undefined}>
        {result != null ? (
          <div className="space-y-4">
            <ArrowSpeechIndexCard result={result} />
            <AsiAudiogramPanel audgData={audgData} computeResult={result} />
          </div>
        ) : null}
      </div>
    </section>
  )
}
