import { useState } from 'react'
import { useNoahDeletedGranted, useNoahDeletedList } from '@/hooks/useNoahDeleted'
import { NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE } from '@quiver/types'

export function NoahDeletedListPage() {
  const granted = useNoahDeletedGranted()
  const [page, setPage] = useState(1)
  const query = useNoahDeletedList(page, NOAH_DELETED_LIST_DEFAULT_PAGE_SIZE, granted)

  if (!granted) {
    return <p>Deleted in Noah is not available.</p>
  }
  if (query.isLoading) {
    return <p className="text-muted-foreground text-sm">Loading deleted Noah rows…</p>
  }
  if (query.isError) {
    const status = (query.error as { status?: number } | null)?.status
    if (status === 404) return <p>Deleted in Noah is not available yet.</p>
    return (
      <p className="text-destructive text-sm" role="alert">
        Deleted in Noah could not be loaded.
      </p>
    )
  }
  const items = query.data?.items ?? []
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold tracking-tight">Deleted in Noah</h1>
      <p className="text-muted-foreground text-sm">
        Noah is the source of truth. These screens do not restore data.
      </p>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-sm">No deleted Noah rows.</p>
      ) : (
        <ul className="flex flex-col gap-2 text-sm">
          {items.map((item, index) => (
            <li key={`${item.kind}-${item.patientSlug}-${item.occurredAt}-${index}`}>
              {item.kind} {item.patientSlug} {item.occurredAt}
            </li>
          ))}
        </ul>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => setPage((current) => current - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          disabled={query.data == null || page * query.data.pageSize >= query.data.total}
          onClick={() => setPage((current) => current + 1)}
        >
          Next
        </button>
      </div>
    </div>
  )
}
