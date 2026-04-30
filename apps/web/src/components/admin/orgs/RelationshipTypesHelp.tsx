import { Button } from '@quiver/core-ui/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@quiver/core-ui/components/ui/dialog'
import { cn } from '@quiver/core-ui/lib/utils'
import { RELATIONSHIP_CONTEXTS } from '@quiver/types'
import { CircleHelp } from 'lucide-react'
import { useState } from 'react'

type RelationshipTypesHelpProps = {
  /** Extra classes on the trigger button. */
  className?: string
  /** `icon` = compact help control beside a title; `button` = outline control with label. */
  variant?: 'button' | 'icon'
}

export function RelationshipTypesHelp({
  className,
  variant = 'button',
}: RelationshipTypesHelpProps) {
  const [open, setOpen] = useState(false)

  return (
    <>
      {variant === 'icon' ? (
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className={cn('text-muted-foreground shrink-0', className)}
          onClick={() => setOpen(true)}
          aria-label="Help: relationship types"
          title="Relationship types"
        >
          <CircleHelp className="size-4" aria-hidden />
        </Button>
      ) : (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className={cn('inline-flex items-center gap-2', className)}
          onClick={() => setOpen(true)}
        >
          <CircleHelp className="size-4 shrink-0" aria-hidden />
          Relationship types
        </Button>
      )}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="flex max-h-[min(90vh,800px)] min-h-0 min-w-0 max-w-[calc(100%-2rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="min-w-0 shrink-0 space-y-2 px-6 pt-6">
            <DialogTitle>Relationship types</DialogTitle>
            <DialogDescription className="text-pretty break-words">
              Organizations connect to each other through relationships. Each relationship has a
              type and a direction: one organization plays the leading role, the other the receiving
              role. The leading role is listed first when describing the relationship.
            </DialogDescription>
          </DialogHeader>
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-6 pb-4">
            <div className="border-border bg-card overflow-hidden rounded-lg border">
              <table className="w-full table-fixed border-collapse text-sm">
                <thead>
                  <tr className="border-border bg-muted/40 border-b">
                    <th
                      scope="col"
                      className="border-border text-muted-foreground w-[22%] px-3 py-2.5 text-left text-xs font-medium"
                    >
                      Type
                    </th>
                    <th
                      scope="col"
                      className="border-border text-muted-foreground w-[28%] px-3 py-2.5 text-left text-xs font-medium"
                    >
                      Roles
                    </th>
                    <th
                      scope="col"
                      className="border-border text-muted-foreground px-3 py-2.5 text-left text-xs font-medium"
                    >
                      What it means
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {RELATIONSHIP_CONTEXTS.map((ctx) => (
                    <tr key={ctx.code} className="border-border border-b last:border-b-0">
                      <td className="w-[22%] max-w-0 whitespace-normal break-words px-3 py-3 align-top font-medium">
                        {ctx.name}
                      </td>
                      <td className="text-muted-foreground w-[28%] max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                        <span className="text-foreground font-medium">
                          {ctx.roles.source.label}
                        </span>
                        {' → '}
                        <span className="text-foreground font-medium">
                          {ctx.roles.target.label}
                        </span>
                      </td>
                      <td className="text-muted-foreground max-w-0 whitespace-normal break-words px-3 py-3 align-top text-sm leading-snug">
                        {ctx.description}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
          <DialogFooter showCloseButton className="mx-0 mb-0 shrink-0 border-t px-6 pb-6 pt-4" />
        </DialogContent>
      </Dialog>
    </>
  )
}
