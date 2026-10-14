import { useNoahDeletedChart, useNoahDeletedGranted } from '@/hooks/useNoahDeleted'
import type { NoahDeletedChartResponse } from '@quiver/types'

function RowList({ items }: { items: NoahDeletedChartResponse['items'] }) {
  if (items.length === 0) {
    return (
      <p className="text-muted-foreground text-sm">Nothing from Noah is deleted on this chart.</p>
    )
  }
  return (
    <ul className="flex flex-col gap-2 text-sm">
      {items.map((item, index) =>
        item.kind === 'deleted_action' ? (
          <li key={`action-${item.patientSlug}-${item.measureSlug}-${item.occurredAt}-${index}`}>
            Deleted action {item.measureSlug.length > 0 ? item.measureSlug : 'without a measure'} at{' '}
            {item.occurredAt}
          </li>
        ) : (
          <li key={`alias-${item.patientSlug}-${item.survivorPatientSlug}-${index}`}>
            Merged into {item.survivorPatientSlug} at {item.occurredAt}
          </li>
        ),
      )}
    </ul>
  )
}

export function NoahDeletedSection({ patientSlug }: { patientSlug: string }) {
  const granted = useNoahDeletedGranted()
  const query = useNoahDeletedChart(patientSlug, granted)
  if (!granted) return null
  return (
    <section className="flex flex-col gap-2" aria-label="Deleted in Noah">
      <h2 className="text-lg font-semibold">Deleted in Noah</h2>
      <p className="text-muted-foreground text-sm">Noah is the source of truth for these rows.</p>
      {query.isLoading ? (
        <p className="text-muted-foreground text-sm">Loading deleted Noah rows…</p>
      ) : null}
      {query.isError ? (
        <p className="text-destructive text-sm" role="alert">
          Deleted in Noah is not available yet.
        </p>
      ) : null}
      {query.data != null ? <RowList items={query.data.items} /> : null}
    </section>
  )
}
