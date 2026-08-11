import {
  formatDueLabel,
  groupAttentionItems,
  type AttentionGroup,
  type AttentionItem,
  type Severity,
} from '@/components/operational/opsSignals'
import {
  Callout,
  CalloutDescription,
  CalloutHeader,
  CalloutTitle,
} from '@quiver/core-ui/components/ui/callout'
import { cn } from '@quiver/core-ui/lib/utils'
import {
  AlertCircleIcon,
  CheckCircle2,
  InfoIcon,
  TriangleAlertIcon,
} from 'lucide-react'

type OpsAttentionPanelProps = {
  items: AttentionItem[]
  variant?: 'compact' | 'full'
  onSelect?: (item: AttentionItem) => void
  className?: string
}

function SeverityIcon({
  severity,
  className,
}: {
  severity: Severity
  className?: string
}) {
  if (severity === 'critical') {
    return <AlertCircleIcon className={cn('text-destructive mt-0.5 size-3.5 shrink-0', className)} aria-hidden />
  }
  if (severity === 'warning') {
    return <TriangleAlertIcon className={cn('text-warning mt-0.5 size-3.5 shrink-0', className)} aria-hidden />
  }
  return <InfoIcon className={cn('text-info mt-0.5 size-3.5 shrink-0', className)} aria-hidden />
}

function HeaderIcon({ severity }: { severity: Severity | null }) {
  if (severity === 'critical') {
    return <AlertCircleIcon aria-hidden />
  }
  if (severity === 'warning') {
    return <TriangleAlertIcon aria-hidden />
  }
  if (severity === 'info') {
    return <InfoIcon aria-hidden />
  }
  return <CheckCircle2 aria-hidden />
}

function worstInGroups(groups: AttentionGroup[]): Severity | null {
  let worst: Severity | null = null
  for (const g of groups) {
    if (worst == null) {
      worst = g.severity
      continue
    }
    if (g.severity === 'critical') return 'critical'
    if (g.severity === 'warning' && worst === 'info') worst = 'warning'
  }
  return worst
}

export function OpsAttentionPanel({
  items,
  variant = 'compact',
  onSelect,
  className,
}: OpsAttentionPanelProps) {
  const groups = groupAttentionItems(items)

  if (groups.length === 0) {
    if (variant === 'full') {
      return (
        <Callout variant="success" className={className}>
          <CalloutHeader>
            <CheckCircle2 />
            <CalloutTitle>Needs attention</CalloutTitle>
          </CalloutHeader>
          <CalloutDescription>All clear — nothing needs attention.</CalloutDescription>
        </Callout>
      )
    }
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
    const shown = groups.slice(0, 3)
    const rest = groups.length - shown.length
    return (
      <ul className={cn('flex flex-col gap-1.5', className)}>
        {shown.map((group) => (
          <AttentionRow key={group.key} group={group} compact onSelect={onSelect} />
        ))}
        {rest > 0 ? <li className="text-muted-foreground px-0.5 text-xs">+{rest} more</li> : null}
      </ul>
    )
  }

  const worst = worstInGroups(groups)

  return (
    <Callout className={className}>
      <CalloutHeader>
        <HeaderIcon severity={worst} />
        <CalloutTitle>Needs attention</CalloutTitle>
      </CalloutHeader>
      <CalloutDescription>
        Licenses, contracts, notice windows, and equipment readiness.
      </CalloutDescription>
      <ul className="flex flex-col gap-2.5">
        {groups.map((group) => (
          <AttentionRow key={group.key} group={group} onSelect={onSelect} />
        ))}
      </ul>
    </Callout>
  )
}

function AttentionRow({
  group,
  compact = false,
  onSelect,
}: {
  group: AttentionGroup
  compact?: boolean
  onSelect?: (item: AttentionItem) => void
}) {
  const due = formatDueLabel(group.daysUntil, group.dueDate)
  const interactive = onSelect != null

  const body = (
    <>
      {compact ? (
        <span
          className={cn(
            'mt-1.5 size-1.5 shrink-0 rounded-full',
            group.severity === 'critical' && 'bg-destructive',
            group.severity === 'warning' && 'bg-amber-500',
            group.severity === 'info' && 'bg-muted-foreground',
          )}
          aria-hidden
        />
      ) : (
        <SeverityIcon severity={group.severity} />
      )}
      <div className="min-w-0 flex-1">
        <div className={cn('font-medium leading-snug', compact ? 'text-xs' : 'text-sm')}>
          {group.title}
        </div>
        <p className="text-muted-foreground mt-0.5 text-xs leading-snug">{group.detail}</p>
      </div>
      <span
        className={cn(
          'shrink-0 tabular-nums',
          compact ? 'text-[0.65rem]' : 'text-xs',
          group.severity === 'critical' || group.severity === 'warning'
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
          onClick={() => onSelect(group.primary)}
          className={cn(
            'hover:bg-muted/60 flex w-full items-start gap-2 rounded-md text-left transition-colors',
            compact ? 'hover:border-border border border-transparent px-1 py-1' : '-mx-1 px-1 py-0.5',
          )}
        >
          {body}
        </button>
      </li>
    )
  }

  return <li className={cn('flex items-start gap-2', compact && 'px-1 py-1')}>{body}</li>
}
