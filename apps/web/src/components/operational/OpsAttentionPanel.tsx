import {
  formatDueLabel,
  type AttentionItem,
  type Severity,
} from '@/components/operational/opsSignals'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'
import { CheckCircle2 } from 'lucide-react'

type OpsAttentionPanelProps = {
  items: AttentionItem[]
  variant?: 'compact' | 'full'
  onSelect?: (item: AttentionItem) => void
  className?: string
}

const SEVERITY_BADGE: Record<Severity, { label: string; className: string }> = {
  critical: {
    label: 'Critical',
    className: 'border-destructive/40 bg-destructive/10 text-destructive',
  },
  warning: {
    label: 'Warning',
    className: 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200',
  },
  info: {
    label: 'Info',
    className: 'border-border bg-muted text-muted-foreground',
  },
}

export function OpsAttentionPanel({
  items,
  variant = 'compact',
  onSelect,
  className,
}: OpsAttentionPanelProps) {
  if (items.length === 0) {
    return (
      <div
        className={cn(
          'text-muted-foreground flex items-center gap-2 rounded-md border border-dashed px-3 py-2 text-sm',
          className,
        )}
      >
        <CheckCircle2 className="text-forest size-4 shrink-0" aria-hidden />
        <span>All clear — nothing needs attention</span>
      </div>
    )
  }

  if (variant === 'compact') {
    const shown = items.slice(0, 3)
    const rest = items.length - shown.length
    return (
      <ul className={cn('flex flex-col gap-1.5', className)}>
        {shown.map((item) => (
          <AttentionRow key={item.id} item={item} compact onSelect={onSelect} />
        ))}
        {rest > 0 ? <li className="text-muted-foreground px-0.5 text-xs">+{rest} more</li> : null}
      </ul>
    )
  }

  const groups = (
    [
      { severity: 'critical' as const, items: items.filter((i) => i.severity === 'critical') },
      { severity: 'warning' as const, items: items.filter((i) => i.severity === 'warning') },
      { severity: 'info' as const, items: items.filter((i) => i.severity === 'info') },
    ] satisfies { severity: Severity; items: AttentionItem[] }[]
  ).filter((g) => g.items.length > 0)

  return (
    <div className={cn('flex flex-col gap-4', className)}>
      <div>
        <h2 className="text-base font-semibold tracking-tight">Needs attention</h2>
        <p className="text-muted-foreground text-sm">
          Licenses, contracts, notice windows, and equipment readiness.
        </p>
      </div>
      {groups.map((g) => (
        <div key={g.severity} className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Badge variant="outline" className={SEVERITY_BADGE[g.severity].className}>
              {SEVERITY_BADGE[g.severity].label}
            </Badge>
            <span className="text-muted-foreground text-xs tabular-nums">{g.items.length}</span>
          </div>
          <ul className="flex flex-col gap-1.5">
            {g.items.map((item) => (
              <AttentionRow key={item.id} item={item} onSelect={onSelect} />
            ))}
          </ul>
        </div>
      ))}
    </div>
  )
}

function AttentionRow({
  item,
  compact = false,
  onSelect,
}: {
  item: AttentionItem
  compact?: boolean
  onSelect?: (item: AttentionItem) => void
}) {
  const badge = SEVERITY_BADGE[item.severity]
  const due = formatDueLabel(item.daysUntil, item.dueDate)
  const interactive = onSelect != null

  const inner = (
    <>
      {!compact ? (
        <Badge variant="outline" className={cn('shrink-0', badge.className)}>
          {badge.label}
        </Badge>
      ) : (
        <span
          className={cn(
            'mt-1.5 size-1.5 shrink-0 rounded-full',
            item.severity === 'critical' && 'bg-destructive',
            item.severity === 'warning' && 'bg-amber-500',
            item.severity === 'info' && 'bg-muted-foreground',
          )}
          aria-hidden
        />
      )}
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium leading-snug', compact ? 'text-xs' : 'text-sm')}>
          {item.title}
        </div>
        <p className="text-muted-foreground truncate text-xs leading-snug">{item.detail}</p>
      </div>
      <span
        className={cn(
          'shrink-0 tabular-nums',
          compact ? 'text-[0.65rem]' : 'text-xs',
          item.severity === 'critical' || item.severity === 'warning'
            ? 'text-destructive'
            : 'text-muted-foreground',
        )}
      >
        {due}
      </span>
    </>
  )

  if (interactive) {
    return (
      <li>
        <button
          type="button"
          onClick={() => onSelect(item)}
          className={cn(
            'hover:bg-muted/60 flex w-full items-start gap-2 rounded-md border px-2.5 py-2 text-left transition-colors',
            compact && 'hover:border-border border-transparent px-1 py-1',
          )}
        >
          {inner}
        </button>
      </li>
    )
  }

  return (
    <li
      className={cn(
        'flex items-start gap-2 rounded-md border px-2.5 py-2',
        compact && 'border-transparent px-1 py-1',
      )}
    >
      {inner}
    </li>
  )
}
