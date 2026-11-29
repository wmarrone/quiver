import { useMappingImpactQuery } from '@/hooks/useOperatorStatus'
import type { MappingImpactKind } from '@quiver/types'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Skeleton } from '@quiver/core-ui/components/ui/skeleton'
import { Info } from 'lucide-react'

type MappingImpactPanelProps = {
  kind: MappingImpactKind
  compact?: boolean
}

export function MappingImpactPanel({ kind, compact = false }: MappingImpactPanelProps) {
  const query = useMappingImpactQuery(kind)

  if (query.isPending) {
    return <Skeleton className={compact ? 'h-12 w-full' : 'h-16 w-full'} />
  }

  if (query.isError || query.data == null) {
    return null
  }

  const { datapoints, kpis } = query.data
  if (datapoints.length === 0 && kpis.length === 0) {
    return null
  }

  return (
    <div
      className="bg-muted/40 space-y-2 rounded-md border p-3 text-xs"
      aria-label="Affected metrics"
    >
      <div className="text-foreground flex items-center gap-1.5 font-medium">
        <Info className="size-3.5 shrink-0" aria-hidden="true" />
        <span>Changes here affect {kpis.length} KPI(s)</span>
      </div>
      {kpis.length > 0 ? (
        <div className="flex flex-wrap gap-1.5">
          {kpis.map((k) => (
            <Badge key={k.id} variant="secondary" className="text-xs font-normal">
              {k.label}
            </Badge>
          ))}
        </div>
      ) : null}
      {!compact && datapoints.length > 0 ? (
        <div className="text-muted-foreground">
          Datapoints: {datapoints.map((d) => d.label).join(', ')}
        </div>
      ) : null}
    </div>
  )
}
