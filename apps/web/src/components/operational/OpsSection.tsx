import {
  Card,
  CardContent,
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
  count?: number
  actions?: ReactNode
  /** When true, the collapsible starts open. */
  defaultOpen?: boolean
  /** When false, children always render (no chevron / collapse). Default true. */
  collapsible?: boolean
  children?: ReactNode
  className?: string
}

function TitleBlock({ title, count }: { title: string; count?: number }) {
  return (
    <CardTitle className="text-base">
      {title}
      {count != null ? (
        <span className="text-muted-foreground ml-2 text-sm font-normal tabular-nums">
          ({count})
        </span>
      ) : null}
    </CardTitle>
  )
}

export const OpsSection = forwardRef<OpsSectionHandle, OpsSectionProps>(function OpsSection(
  {
    id,
    title,
    count,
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

  const hasBody = children != null

  if (!collapsible || !hasBody) {
    return (
      <div ref={rootRef} id={id} className={cn('scroll-mt-4', className)}>
        <Card>
          <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0">
            <TitleBlock title={title} count={count} />
            {actions != null ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
          </CardHeader>
          {hasBody ? <CardContent>{children}</CardContent> : null}
        </Card>
      </div>
    )
  }

  return (
    <div ref={rootRef} id={id} className={cn('scroll-mt-4', className)}>
      <Collapsible open={open} onOpenChange={setOpen}>
        <Card>
          <CardHeader className="relative flex flex-row items-center gap-3 space-y-0 py-2">
            {/*
              One full-header hit target. Title + chevron are visual only
              (pointer-events-none); actions sit above the trigger so Assign /
              Upload remain real buttons and are not nested in the trigger.
            */}
            <CollapsibleTrigger
              type="button"
              className={cn(
                'absolute inset-0 z-0 rounded-t-xl',
                'hover:bg-muted/50',
                'focus-visible:ring-ring focus-visible:ring-2 focus-visible:outline-none',
              )}
              aria-expanded={open}
              aria-label={open ? `Collapse ${title}` : `Expand ${title}`}
            />
            <div className="relative z-10 flex min-w-0 flex-1 items-center pointer-events-none">
              <TitleBlock title={title} count={count} />
            </div>
            {actions != null ? (
              <div className="relative z-10 flex shrink-0 flex-wrap gap-2">{actions}</div>
            ) : null}
            <ChevronDown
              className={cn(
                'text-muted-foreground relative z-10 size-4 shrink-0 transition-transform pointer-events-none',
                open && 'rotate-180',
              )}
              aria-hidden
            />
          </CardHeader>
          <CollapsibleContent>
            <CardContent className="pt-0">{children}</CardContent>
          </CollapsibleContent>
        </Card>
      </Collapsible>
    </div>
  )
})
