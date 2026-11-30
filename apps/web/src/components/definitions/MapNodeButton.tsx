import type { MapView } from '@/lib/definitions/mapState'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Tooltip, TooltipContent, TooltipTrigger } from '@quiver/core-ui/components/ui/tooltip'
import { cn } from '@quiver/core-ui/lib/utils'
import type { DefinitionListItem } from '@quiver/types'
import {
  FOCUS_MEMBER_OUTLINE_CLASS,
  KIND_ACCENT_BORDER_CLASS,
  KIND_LABEL,
  NODE_STATE_CLASS,
  PROVISIONAL_DOT_CLASS,
  SEARCH_MATCH_OUTLINE_CLASS,
} from './definitionTokens'

type MapNodeButtonProps = {
  readonly item: DefinitionListItem
  readonly view: MapView
  readonly onToggleNode: (id: string) => void
  readonly setNodeRef: (id: string, element: HTMLButtonElement | null) => void
}

export function MapNodeButton({ item, view, onToggleNode, setNodeRef }: MapNodeButtonProps) {
  const nodeState = view.nodeStateById.get(item.id) ?? 'default'
  const isSelected = view.resolvedSelectedId === item.id
  const isProvisional = item.reviewStatus === 'provisional-pending-sme'
  const isSearchMatch = view.catalogSearchMatchIds.has(item.id)
  const isFocusMember = view.activeFocusMemberIds.has(item.id)
  const memberships = view.membershipsById.get(item.id) ?? []
  const membershipTooltip = memberships
    .map((m) => `${m.focusSetLabel} #${m.rank} ${m.itemLabel}`)
    .join('; ')
  const accessibleLabel = `${KIND_LABEL[item.kind]}: ${item.label}${isProvisional ? ', provisional' : ''}`

  return (
    <button
      ref={(el) => setNodeRef(item.id, el)}
      type="button"
      id={item.id}
      data-node-id={item.id}
      data-node-kind={item.kind}
      data-node-state={nodeState}
      data-focus-member={isFocusMember ? 'true' : undefined}
      data-search-match={isSearchMatch ? 'true' : undefined}
      aria-pressed={isSelected}
      aria-label={accessibleLabel}
      onClick={() => onToggleNode(item.id)}
      className={cn(
        'focus-visible:outline-ring relative flex w-full flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2',
        KIND_ACCENT_BORDER_CLASS[item.kind],
        NODE_STATE_CLASS[nodeState],
        isFocusMember && !isSelected && FOCUS_MEMBER_OUTLINE_CLASS,
        isSearchMatch && SEARCH_MATCH_OUTLINE_CLASS,
      )}
    >
      <span className="flex items-center gap-1.5 text-sm font-medium leading-snug">
        <span className={cn('min-w-0 flex-1', nodeState === 'broken' && 'line-through')}>
          {item.label}
        </span>

        {isFocusMember && membershipTooltip.length > 0 ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Badge variant="success" title={membershipTooltip} className="px-1.5 text-[11px]">
                4-5
              </Badge>
            </TooltipTrigger>
            <TooltipContent>{membershipTooltip}</TooltipContent>
          </Tooltip>
        ) : null}

        {isProvisional ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <span
                data-slot="provisional-dot"
                title="Provisional, pending SME review"
                aria-hidden="true"
                className={cn('inline-block size-2 shrink-0 rounded-full', PROVISIONAL_DOT_CLASS)}
              />
            </TooltipTrigger>
            <TooltipContent>Provisional, pending SME review</TooltipContent>
          </Tooltip>
        ) : null}
      </span>
      <span className="text-muted-foreground truncate font-mono text-[11px]">{item.id}</span>
    </button>
  )
}
