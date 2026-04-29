import * as React from 'react'
import { cn } from '@quiver/core-ui/lib/utils'

export interface PageHeaderProps {
  title: string
  description?: React.ReactNode
  className?: string
}

export function PageHeader({ title, description, className }: PageHeaderProps) {
  return (
    <div
      className={cn(
        'bg-card border-border rounded-xl border px-4 py-4 shadow-sm lg:px-6',
        className,
      )}
    >
      <h1 className="text-2xl font-bold">{title}</h1>
      {description && <p className="text-muted-foreground mt-1 text-sm">{description}</p>}
    </div>
  )
}
