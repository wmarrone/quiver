import { Badge } from '@quiver/core-ui/components/ui/badge'

export type DiffEntry = {
  label: string
  before: string | null
  after: string | null
}

type DiffListProps = {
  entries: DiffEntry[]
  /** Override empty message when nothing changed. */
  emptyMessage?: string
}

function display(value: string | null): string {
  if (value == null || value.length === 0) {
    return '—'
  }
  return value
}

/**
 * Compact before/after diff used in the auth-domain edit dialog.
 * Filters out untouched entries automatically.
 */
export function DiffList({ entries, emptyMessage = 'No changes yet.' }: DiffListProps) {
  const changed = entries.filter((e) => (e.before ?? '') !== (e.after ?? ''))
  if (changed.length === 0) {
    return <p className="text-muted-foreground text-sm">{emptyMessage}</p>
  }
  return (
    <ul
      className="border-border divide-border divide-y rounded-md border text-sm"
      aria-label="Pending changes"
    >
      {changed.map((e) => (
        <li key={e.label} className="flex flex-col gap-1 p-3">
          <div className="text-muted-foreground text-xs font-medium uppercase tracking-wide">
            {e.label}
          </div>
          <div className="grid grid-cols-1 items-start gap-1 sm:grid-cols-2 sm:gap-3">
            <div className="space-y-1">
              <Badge variant="outline" className="text-muted-foreground">
                Before
              </Badge>
              <div className="break-all font-mono text-xs">{display(e.before)}</div>
            </div>
            <div className="space-y-1">
              <Badge variant="secondary">After</Badge>
              <div className="break-all font-mono text-xs">{display(e.after)}</div>
            </div>
          </div>
        </li>
      ))}
    </ul>
  )
}
