import { deriveFocusItemBadgeStatus } from '@quiver/definitions'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Card, CardContent } from '@quiver/core-ui/components/ui/card'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import type { DefinitionListItem, FocusSet } from '@quiver/types'
import { FOCUS_BADGE_LABEL, FOCUS_BADGE_VARIANT } from './definitionTokens'

type FocusSetStripProps = {
  readonly focusSet: FocusSet
  readonly byId: ReadonlyMap<string, DefinitionListItem>
  readonly onSelectNode: (id: string) => void
}

export function FocusSetStrip({ focusSet, byId, onSelectNode }: FocusSetStripProps) {
  return (
    <section
      aria-label={`${focusSet.label} items`}
      data-slot="focus-set-strip"
      className="grid grid-cols-5 gap-2.5 max-[1100px]:grid-cols-2"
    >
      {focusSet.items.map((item) => {
        const badgeStatus = deriveFocusItemBadgeStatus(item.ids, byId)
        return (
          <Card key={item.rank} size="sm">
            <CardContent className="flex flex-col gap-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 text-sm font-semibold leading-snug">
                  <span className="text-muted-foreground mr-1 font-medium">{item.rank}</span>
                  <span>{item.label}</span>
                </div>
                <Badge variant={FOCUS_BADGE_VARIANT[badgeStatus]}>
                  {FOCUS_BADGE_LABEL[badgeStatus]}
                </Badge>
              </div>

              <div className="flex flex-wrap gap-1">
                {item.ids.length > 0 ? (
                  item.ids.map((id) => {
                    const def = byId.get(id)
                    const label = def?.label ?? id
                    return (
                      <Tooltip key={id}>
                        <TooltipTrigger asChild>
                          <button
                            type="button"
                            title={id}
                            onClick={() => onSelectNode(id)}
                            className="border-border bg-muted text-foreground hover:border-ring focus-visible:outline-ring rounded-md border px-2 py-0.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-1"
                          >
                            {label}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent>{id}</TooltipContent>
                      </Tooltip>
                    )
                  })
                ) : (
                  <span className="text-muted-foreground text-xs">No definitions</span>
                )}
              </div>

              {item.note.length > 0 ? (
                <p className="text-muted-foreground text-xs leading-snug">{item.note}</p>
              ) : null}
            </CardContent>
          </Card>
        )
      })}
    </section>
  )
}
