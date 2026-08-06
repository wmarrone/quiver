import { Button } from '@quiver/core-ui/components/ui/button'

type QueryErrorProps = {
  message: string
  onRetry?: () => void
  retryLabel?: string
}

/** Shared query failure surface with optional retry (calls `refetch()`). */
export function QueryError({ message, onRetry, retryLabel = 'Retry' }: QueryErrorProps) {
  return (
    <div
      className="border-destructive/30 bg-destructive/5 flex flex-col items-start gap-3 rounded-lg border p-4"
      role="alert"
    >
      <p className="text-destructive text-sm">{message}</p>
      {onRetry != null ? (
        <Button type="button" variant="outline" size="sm" onClick={onRetry}>
          {retryLabel}
        </Button>
      ) : null}
    </div>
  )
}
