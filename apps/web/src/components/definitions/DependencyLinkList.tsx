import { Badge } from '@quiver/core-ui/components/ui/badge'
import type { DefinitionListItem } from '@quiver/types'
import { KIND_LABEL } from './definitionTokens'

type DependencyLinkListProps = {
  readonly title: string
  readonly items: readonly DefinitionListItem[]
  readonly visibleIds: ReadonlySet<string>
  readonly onSelectNode: (id: string) => void
}

export function DependencyLinkList({
  title,
  items,
  visibleIds,
  onSelectNode,
}: DependencyLinkListProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
        {title} ({items.length})
      </h3>
      {items.length === 0 ? (
        <p className="text-muted-foreground text-xs">None</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {items.map((target) => {
            const isHidden = !visibleIds.has(target.id)
            return (
              <li key={target.id} className="flex flex-wrap items-center gap-1.5 text-sm">
                <button
                  type="button"
                  onClick={() => onSelectNode(target.id)}
                  className="text-foreground decoration-border hover:decoration-foreground underline-offset-3 focus-visible:outline-ring text-left underline focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {target.label}
                </button>
                <Badge variant="secondary">{KIND_LABEL[target.kind]}</Badge>
                {isHidden ? (
                  <Badge variant="outline" className="text-muted-foreground">
                    hidden by filter
                  </Badge>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
