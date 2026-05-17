import { BaseEdge, EdgeLabelRenderer, getBezierPath, type EdgeProps } from '@xyflow/react'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { cn } from '@quiver/core-ui/lib/utils'
import { CONTEXT_CHIP_CLASS, CONTEXT_EDGE_STROKE } from './graphTokens.js'
import type { OrgNetworkEdgeData } from './types.js'
import type { RelationshipContextKey } from '@quiver/types'

export function OrgNetworkEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
  markerEnd,
}: EdgeProps) {
  const d = data as OrgNetworkEdgeData
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  })
  const ctxKey = d.contextKey as RelationshipContextKey
  const strokeClass = CONTEXT_EDGE_STROKE[ctxKey] ?? 'stroke-muted-foreground'
  const chipClass = CONTEXT_CHIP_CLASS[ctxKey] ?? 'bg-muted text-muted-foreground'

  const ariaLabel = [
    `${d.contextName} relationship`,
    d.isStakeholder ? 'stakeholder path' : 'solid',
    d.relationship.isHipaaBa ? 'HIPAA business associate' : null,
    d.access != null ? `access ${d.access.accessLevel}` : null,
    d.access != null && !d.access.canAccessPhi ? 'PHI blocked' : null,
    d.isCycleHighlight ? 'would create cycle' : null,
  ]
    .filter(Boolean)
    .join('; ')

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        className={cn(
          strokeClass,
          d.isStakeholder && 'stroke-dasharray-[6,4]',
          d.isCycleHighlight && '!stroke-destructive stroke-[3px]',
        )}
        style={{ strokeWidth: d.isCycleHighlight ? 3 : 2 }}
        aria-label={ariaLabel}
      />
      <EdgeLabelRenderer>
        <div
          style={{
            position: 'absolute',
            transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            pointerEvents: 'all',
          }}
          className="flex flex-col items-center gap-0.5"
        >
          <Badge variant="outline" className={cn('text-[10px] font-normal', chipClass)}>
            {d.contextName}
          </Badge>
          {d.relationship.isHipaaBa ? (
            <Badge variant="outline" className="text-[10px] font-normal">
              HIPAA BA
            </Badge>
          ) : null}
          {d.access != null ? (
            <Badge variant="secondary" className="text-[10px] font-normal">
              {d.access.accessLevel}
              {!d.access.canAccessPhi ? ' · no PHI' : ''}
            </Badge>
          ) : null}
        </div>
      </EdgeLabelRenderer>
    </>
  )
}
