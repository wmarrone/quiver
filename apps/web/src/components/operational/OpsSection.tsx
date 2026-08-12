import { OpsAttentionPanel } from '@/components/operational/OpsAttentionPanel'
import type { AttentionItem } from '@/components/operational/opsSignals'
import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@quiver/core-ui/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@quiver/core-ui/components/ui/collapsible'
import { cn } from '@quiver/core-ui/lib/utils'
import { ChevronDown } from 'lucide-react'
import { forwardRef, useImperativeHandle, useRef, useState, type ReactNode } from 'react'

export type OpsSectionHandle = {
  expandAndScroll: () => void
}

type OpsSectionProps = {
  id: string
  title: string
  description?: string
  count?: number
  stats?: ReactNode
  previewItems?: AttentionItem[]
  actions?: ReactNode
  /** When true, the manage-all collapsible starts open. */
  defaultOpen?: boolean
  /** When false, children render in the section body (no Manage all). Default true. */
  collapsible?: boolean
  children?: ReactNode
  className?: string
}

export const OpsSection = forwardRef<OpsSectionHandle, OpsSectionProps>(function OpsSection(
  {
    id,
    title,
    description,
    count,
    stats,
    previewItems,
    actions,
    defaultOpen = false,
    collapsible = true,
    children,
    className,
  },
  ref,
) {
  const [open, setOpen] = useState(defaultOpen)
  const rootRef = useRef<HTMLDivElement>(null)

  useImperativeHandle(ref, () => ({
    expandAndScroll: () => {
      setOpen(true)
      rootRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    },
  }))

  const hasManage = children != null

  return (
    <div ref={rootRef} id={id} className={cn('scroll-mt-4', className)}>
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-start justify-between gap-3 space-y-0">
          <div className="min-w-0 space-y-1">
            <CardTitle className="text-base">
              {title}
              {count != null ? (
                <span className="text-muted-foreground ml-2 text-sm font-normal tabular-nums">
                  ({count})
                </span>
              ) : null}
            </CardTitle>
            {description != null ? <CardDescription>{description}</CardDescription> : null}
          </div>
          {actions != null ? <div className="flex flex-wrap gap-2">{actions}</div> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {stats != null ? (
            <div className="text-muted-foreground flex flex-wrap gap-x-4 gap-y-1 text-sm">
              {stats}
            </div>
          ) : null}

          {previewItems != null && previewItems.length > 0 ? (
            <OpsAttentionPanel items={previewItems} variant="compact" />
          ) : null}

          {hasManage ? (
            collapsible ? (
              <Collapsible open={open} onOpenChange={setOpen}>
                <CollapsibleTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="w-fit gap-1.5">
                    {open ? 'Hide' : 'Manage all'}
                    {count != null ? ` (${count})` : ''}
                    <ChevronDown
                      className={cn('size-3.5 transition-transform', open && 'rotate-180')}
                      aria-hidden
                    />
                  </Button>
                </CollapsibleTrigger>
                <CollapsibleContent className="mt-4">{children}</CollapsibleContent>
              </Collapsible>
            ) : (
              children
            )
          ) : null}
        </CardContent>
      </Card>
    </div>
  )
})
