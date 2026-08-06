import { Button } from '@quiver/core-ui/components/ui/button'

type CursorListFooterProps = {
  shownCount: number
  hasMore: boolean
  isFetchingMore?: boolean
  onLoadMore: () => void
  noun?: string
}

/**
 * Status + load-more control for CDR cursor pagination (no total count / offset).
 * Announces "Showing N (more available)" when `nextCursor` is present.
 */
export function CursorListFooter({
  shownCount,
  hasMore,
  isFetchingMore = false,
  onLoadMore,
  noun = 'results',
}: CursorListFooterProps) {
  if (shownCount === 0) return null

  const status = hasMore
    ? `Showing ${shownCount} ${noun} (more available)`
    : `Showing ${shownCount} ${noun}`

  return (
    <div className="flex flex-col items-start gap-2 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-muted-foreground text-sm" aria-live="polite">
        {status}
      </p>
      {hasMore ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isFetchingMore}
          onClick={onLoadMore}
        >
          {isFetchingMore ? 'Loading…' : 'Load more'}
        </Button>
      ) : null}
    </div>
  )
}
