import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Callout, CalloutDescription } from '@quiver/core-ui/components/ui/callout'
import { Label } from '@quiver/core-ui/components/ui/label'
import { Switch } from '@quiver/core-ui/components/ui/switch'
import { cn } from '@quiver/core-ui/lib/utils'
import type { DefinitionListItem } from '@quiver/types'

type WhatBreaksSectionProps = {
  readonly item: DefinitionListItem
  readonly downstreamKpis: readonly DefinitionListItem[]
  readonly visibleIds: ReadonlySet<string>
  readonly whatBreaks: boolean
  readonly onWhatBreaksChange: (checked: boolean) => void
  readonly onSelectNode: (id: string) => void
}

export function WhatBreaksSection({
  item,
  downstreamKpis,
  visibleIds,
  whatBreaks,
  onWhatBreaksChange,
  onSelectNode,
}: WhatBreaksSectionProps) {
  const sortedBrokenKpis = [...downstreamKpis].sort((a, b) => {
    const aVis = visibleIds.has(a.id) ? 0 : 1
    const bVis = visibleIds.has(b.id) ? 0 : 1
    if (aVis !== bVis) return aVis - bVis
    return a.label.localeCompare(b.label)
  })
  const shownBrokenCount = downstreamKpis.filter((kpi) => visibleIds.has(kpi.id)).length

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-2.5">
        <Switch
          id="definitions-what-breaks"
          checked={whatBreaks}
          onCheckedChange={onWhatBreaksChange}
          className="mt-0.5"
        />
        <div className="flex flex-col gap-0.5">
          <Label htmlFor="definitions-what-breaks" className="cursor-pointer font-semibold">
            What breaks if this is missing
          </Label>
          <span className="text-muted-foreground text-xs">
            Marks every downstream KPI as unavailable. Read-only.
          </span>
        </div>
      </div>

      {whatBreaks ? (
        <Callout variant="destructive">
          <CalloutDescription className="text-destructive">
            <p>
              <strong className="font-semibold">
                {downstreamKpis.length} {downstreamKpis.length === 1 ? 'KPI' : 'KPIs'} would break
              </strong>{' '}
              ({shownBrokenCount} shown in the current filter) if {item.label} were missing or wrong
              {downstreamKpis.length > 0 ? ':' : '.'}
            </p>
            {sortedBrokenKpis.length > 0 ? (
              <ul className="mt-1.5 list-disc space-y-1 pl-4">
                {sortedBrokenKpis.map((kpi) => {
                  const isHidden = !visibleIds.has(kpi.id)
                  return (
                    <li key={kpi.id} className={cn(isHidden && 'text-muted-foreground')}>
                      <button
                        type="button"
                        onClick={() => onSelectNode(kpi.id)}
                        className={cn(
                          'focus-visible:outline-ring text-left underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2',
                          isHidden ? 'text-muted-foreground' : 'text-destructive',
                        )}
                      >
                        {kpi.label}
                      </button>
                      {isHidden ? (
                        <Badge variant="outline" className="text-muted-foreground ml-1.5">
                          hidden by filter
                        </Badge>
                      ) : null}
                    </li>
                  )
                })}
              </ul>
            ) : null}
          </CalloutDescription>
        </Callout>
      ) : null}
    </div>
  )
}
