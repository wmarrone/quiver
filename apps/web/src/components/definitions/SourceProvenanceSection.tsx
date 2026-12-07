import type { DefinitionGraph } from '@quiver/definitions'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import type { DefinitionListItem, DefinitionSourceBinding } from '@quiver/types'

type SourceProvenanceSectionProps = {
  readonly item: DefinitionListItem
  readonly graph: DefinitionGraph<DefinitionListItem>
  readonly visibleIds?: ReadonlySet<string>
  readonly onSelectNode: (id: string) => void
}

function sourceChannelBadgeLabel(binding: DefinitionSourceBinding): string {
  if (binding.origin === 'noah') return 'NOAH'
  if (binding.origin === 'quiver-config') return 'Quiver config'
  switch (binding.channel) {
    case 'nightly-csv':
      return 'Suno · Nightly CSV'
    case 'partner-api':
      return 'Suno · API'
    case 'dual':
      return 'Suno · CSV + API'
    case 'ui-report-csv':
      return 'Suno · UI Report'
    case 'noah-clinical':
      return 'NOAH'
    case 'quiver-native':
      return 'Quiver config'
  }
}

function SourceBindingCard({
  binding,
  viaIds,
  graph,
  visibleIds,
  onSelectNode,
}: {
  readonly binding: DefinitionSourceBinding
  readonly viaIds?: readonly string[]
  readonly graph: DefinitionGraph<DefinitionListItem>
  readonly visibleIds?: ReadonlySet<string>
  readonly onSelectNode: (id: string) => void
}) {
  const hasCsv = binding.csvColumns != null && binding.csvColumns.length > 0
  const hasApi = binding.apiFields != null && binding.apiFields.length > 0

  return (
    <li className="border-border bg-background flex flex-col gap-1.5 rounded-lg border px-3 py-2.5 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-1.5">
        <span className="font-medium leading-snug">
          {binding.area} · {binding.label}
        </span>
        <Badge variant="outline" className="shrink-0 text-[11px]">
          {sourceChannelBadgeLabel(binding)}
        </Badge>
      </div>

      {binding.uiContext != null ? (
        <p className="text-foreground/90 text-xs leading-relaxed">{binding.uiContext}</p>
      ) : null}

      {binding.note != null ? (
        <p className="text-muted-foreground text-xs leading-relaxed">{binding.note}</p>
      ) : null}

      {hasCsv || hasApi ? (
        <div className="text-muted-foreground flex flex-col gap-0.5 font-mono text-[11px] leading-snug">
          {hasCsv ? (
            <span className="break-words">
              {binding.feedKind != null ? `${binding.feedKind}.csv → ` : 'CSV → '}
              {binding.csvColumns!.join(', ')}
            </span>
          ) : null}
          {hasApi ? (
            <span className="break-words">API → {binding.apiFields!.join(', ')}</span>
          ) : null}
        </div>
      ) : null}

      {viaIds != null && viaIds.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1 pt-0.5 text-xs">
          <span className="text-muted-foreground">Via:</span>
          {viaIds.map((viaId) => {
            const target = graph.byId.get(viaId)
            const isHidden = visibleIds != null && !visibleIds.has(viaId)
            return (
              <span key={viaId} className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectNode(viaId)}
                  className="border-border bg-muted hover:bg-muted/80 focus-visible:outline-ring rounded px-1.5 py-0.5 text-[11px] font-medium underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {target?.label ?? viaId}
                </button>
                {isHidden ? (
                  <Badge variant="outline" className="text-muted-foreground text-[10px]">
                    hidden by filter
                  </Badge>
                ) : null}
              </span>
            )
          })}
        </div>
      ) : null}
    </li>
  )
}

export function SourceProvenanceSection({
  item,
  graph,
  visibleIds,
  onSelectNode,
}: SourceProvenanceSectionProps) {
  const directSources = item.sources ?? []
  const upstreamSources = graph.upstreamSourcesOf(item.id)
  const isQuiverOnly =
    directSources.length > 0 &&
    upstreamSources.length === 0 &&
    directSources.every((s) => s.origin === 'quiver-config')
  const isUpstreamQuiverOnly =
    upstreamSources.length > 0 && upstreamSources.every((u) => u.source.origin === 'quiver-config')

  return (
    <section aria-label="Source provenance" className="flex flex-col gap-3">
      {directSources.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
            {upstreamSources.length > 0 ? 'Direct sources' : 'Where this data comes from'}
          </h3>
          {isQuiverOnly ? (
            <p className="text-muted-foreground text-xs">Quiver configuration (no Suno field)</p>
          ) : null}
          <ul className="flex flex-col gap-2">
            {directSources.map((binding, idx) => (
              <SourceBindingCard
                key={`${binding.origin}-${binding.channel}-${binding.area}-${binding.label}-${idx}`}
                binding={binding}
                graph={graph}
                visibleIds={visibleIds}
                onSelectNode={onSelectNode}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {upstreamSources.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
            {isUpstreamQuiverOnly
              ? `Quiver & upstream sources (${upstreamSources.length})`
              : `Suno & upstream sources (${upstreamSources.length})`}
          </h3>
          <ul className="flex flex-col gap-2">
            {upstreamSources.map((entry, idx) => (
              <SourceBindingCard
                key={`${entry.source.origin}-${entry.source.channel}-${entry.source.area}-${entry.source.label}-${idx}`}
                binding={entry.source}
                viaIds={entry.viaIds}
                graph={graph}
                visibleIds={visibleIds}
                onSelectNode={onSelectNode}
              />
            ))}
          </ul>
        </div>
      ) : null}

      {directSources.length === 0 && upstreamSources.length === 0 ? (
        <div className="flex flex-col gap-1.5">
          <h3 className="text-muted-foreground text-xs font-semibold uppercase tracking-wide">
            Where this data comes from
          </h3>
          <p className="text-muted-foreground text-xs">
            Calculated from Quiver inputs with no direct Suno source field.
          </p>
        </div>
      ) : null}
    </section>
  )
}
