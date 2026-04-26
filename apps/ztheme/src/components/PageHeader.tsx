import * as React from 'react'
import { cn } from '@quiver/core-ui/lib/utils'

export interface PageHeaderProps {
  title: string
  description?: React.ReactNode
  className?: string
}

export function PageHeader({ title, description, className }: PageHeaderProps) {
  return (
    <div className={cn('surface-glass-shelf bg-card rounded-xl px-4 py-4 lg:px-6', className)}>
      <h1 className="text-2xl font-bold">{title}</h1>
      {description && <p className="text-muted-foreground mt-1 text-sm">{description}</p>}
    </div>
  )
}
