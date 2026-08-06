import {
  Pagination,
  PaginationContent,
  PaginationEllipsis,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from '@quiver/core-ui/components/ui/pagination'
import type { ClientPaginationResult } from '@/hooks/useClientPagination'

type ClientPaginationProps = {
  pagination: Pick<
    ClientPaginationResult<unknown>,
    | 'page'
    | 'pageCount'
    | 'totalCount'
    | 'setPage'
    | 'canPrevious'
    | 'canNext'
    | 'goPrevious'
    | 'goNext'
  >
  /** Visible when there is more than one page (or always when `force` is true). */
  force?: boolean
}

function pageNumbers(page: number, pageCount: number): Array<number | 'ellipsis'> {
  if (pageCount <= 7) {
    return Array.from({ length: pageCount }, (_, i) => i)
  }
  const items: Array<number | 'ellipsis'> = [0]
  const start = Math.max(1, page - 1)
  const end = Math.min(pageCount - 2, page + 1)
  if (start > 1) items.push('ellipsis')
  for (let i = start; i <= end; i++) items.push(i)
  if (end < pageCount - 2) items.push('ellipsis')
  items.push(pageCount - 1)
  return items
}

/** Numbered pager for complete in-memory admin lists (not CDR cursor APIs). */
export function ClientPagination({ pagination, force = false }: ClientPaginationProps) {
  const { page, pageCount, totalCount, setPage, canPrevious, canNext, goPrevious, goNext } =
    pagination

  if (totalCount === 0) return null
  if (!force && pageCount <= 1) return null

  return (
    <div className="flex flex-col items-center gap-2">
      <p className="text-muted-foreground text-sm" aria-live="polite">
        Page {page + 1} of {pageCount} · {totalCount} total
      </p>
      <Pagination>
        <PaginationContent>
          <PaginationItem>
            <PaginationPrevious
              href="#"
              aria-disabled={!canPrevious}
              className={!canPrevious ? 'pointer-events-none opacity-50' : undefined}
              onClick={(e) => {
                e.preventDefault()
                if (canPrevious) goPrevious()
              }}
            />
          </PaginationItem>
          {pageNumbers(page, pageCount).map((item, idx) =>
            item === 'ellipsis' ? (
              <PaginationItem key={`e-${idx}`}>
                <PaginationEllipsis />
              </PaginationItem>
            ) : (
              <PaginationItem key={item}>
                <PaginationLink
                  href="#"
                  isActive={item === page}
                  onClick={(e) => {
                    e.preventDefault()
                    setPage(item)
                  }}
                >
                  {item + 1}
                </PaginationLink>
              </PaginationItem>
            ),
          )}
          <PaginationItem>
            <PaginationNext
              href="#"
              aria-disabled={!canNext}
              className={!canNext ? 'pointer-events-none opacity-50' : undefined}
              onClick={(e) => {
                e.preventDefault()
                if (canNext) goNext()
              }}
            />
          </PaginationItem>
        </PaginationContent>
      </Pagination>
    </div>
  )
}
