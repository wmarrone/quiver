import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@quiver/core-ui/components/ui/empty'
import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'

type EmptyStateProps = {
  title: string
  description?: string
  icon?: LucideIcon
  /**
   * When true, signals a filter/search miss rather than an empty dataset.
   * Callers should still pass explicit title/description copy for each case.
   */
  noFilterMatches?: boolean
  children?: ReactNode
}

export function EmptyState({
  title,
  description,
  icon: Icon,
  noFilterMatches = false,
  children,
}: EmptyStateProps) {
  return (
    <Empty
      className="border-border border border-dashed"
      data-empty-kind={noFilterMatches ? 'no-filter-matches' : 'no-data'}
    >
      <EmptyHeader>
        {Icon != null ? (
          <EmptyMedia variant="icon">
            <Icon />
          </EmptyMedia>
        ) : null}
        <EmptyTitle>{title}</EmptyTitle>
        {description != null ? <EmptyDescription>{description}</EmptyDescription> : null}
      </EmptyHeader>
      {children != null ? <EmptyContent>{children}</EmptyContent> : null}
    </Empty>
  )
}
