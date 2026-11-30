import { EmptyState } from '@/components/common/EmptyState'
import {
  COLUMN_INDEX_BY_KIND,
  computeEdgePath,
  sortEdgesForPaint,
  type RectLike,
} from '@/lib/definitions/edgeGeometry'
import type { FocusFilter, MapView } from '@/lib/definitions/mapState'
import { Badge } from '@quiver/core-ui/components/ui/badge'
import { Button } from '@quiver/core-ui/components/ui/button'
import { cn } from '@quiver/core-ui/lib/utils'
import { BookOpen } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  COLUMN_HINT,
  COLUMN_ORDER,
  COLUMN_TITLE,
  EDGE_STROKE_VAR,
  EDGE_STROKE_WIDTH,
  KIND_DOT_CLASS,
} from './definitionTokens'
import { MapNodeButton } from './MapNodeButton'

type DefinitionsMapCanvasProps = {
  readonly view: MapView
  readonly totalCatalogCount: number
  readonly onToggleNode: (id: string) => void
  readonly onFocusChange: (focus: FocusFilter) => void
  readonly onClearFilters: () => void
}

type SvgMeasurements = {
  readonly width: number
  readonly height: number
  readonly paths: ReadonlyMap<string, string>
}

function edgeKey(fromId: string, toId: string): string {
  return `${fromId}->${toId}`
}

export function DefinitionsMapCanvas({
  view,
  totalCatalogCount,
  onToggleNode,
  onFocusChange,
  onClearFilters,
}: DefinitionsMapCanvasProps) {
  const gridRef = useRef<HTMLDivElement | null>(null)
  const nodeRefs = useRef<Map<string, HTMLButtonElement>>(new Map())
  const [measurements, setMeasurements] = useState<SvgMeasurements>({
    width: 0,
    height: 0,
    paths: new Map(),
  })

  const sortedEdges = useMemo(() => sortEdgesForPaint(view.edges), [view.edges])

  const setNodeRef = useCallback((id: string, element: HTMLButtonElement | null) => {
    if (element == null) {
      nodeRefs.current.delete(id)
    } else {
      nodeRefs.current.set(id, element)
    }
  }, [])

  const measureEdges = useCallback(() => {
    const grid = gridRef.current
    if (grid == null) return
    const containerRect = grid.getBoundingClientRect()
    const rects = new Map<string, RectLike>()

    for (const item of view.visibleItems) {
      const nodeEl = nodeRefs.current.get(item.id)
      if (nodeEl != null) {
        rects.set(item.id, nodeEl.getBoundingClientRect())
      }
    }

    const nextPaths = new Map<string, string>()
    for (const edge of view.edges) {
      const fromRect = rects.get(edge.fromId)
      const toRect = rects.get(edge.toId)
      const fromNode = view.graph.byId.get(edge.fromId)
      const toNode = view.graph.byId.get(edge.toId)
      if (fromRect == null || toRect == null || fromNode == null || toNode == null) continue
      nextPaths.set(
        edgeKey(edge.fromId, edge.toId),
        computeEdgePath(
          fromRect,
          toRect,
          COLUMN_INDEX_BY_KIND[fromNode.kind],
          COLUMN_INDEX_BY_KIND[toNode.kind],
          containerRect,
        ),
      )
    }

    setMeasurements({
      width: grid.scrollWidth,
      height: grid.scrollHeight,
      paths: nextPaths,
    })
  }, [view.edges, view.graph, view.visibleItems])

  useEffect(() => {
    let rafId: number | null = null
    const schedule = () => {
      if (rafId != null) cancelAnimationFrame(rafId)
      rafId = requestAnimationFrame(() => {
        rafId = null
        measureEdges()
      })
    }

    schedule()

    const grid = gridRef.current
    const observer =
      grid != null && typeof ResizeObserver !== 'undefined' ? new ResizeObserver(schedule) : null
    if (observer != null && grid != null) {
      observer.observe(grid)
    }
    window.addEventListener('resize', schedule)

    return () => {
      if (rafId != null) cancelAnimationFrame(rafId)
      observer?.disconnect()
      window.removeEventListener('resize', schedule)
    }
  }, [measureEdges])

  if (totalCatalogCount === 0) {
    return (
      <div className="min-w-0 flex-1 p-6">
        <EmptyState
          icon={BookOpen}
          title="No definitions"
          description="The catalog has no entries."
        />
      </div>
    )
  }

  if (view.isEmptyFocusSet && view.activeFocusSet != null) {
    const activeSet = view.activeFocusSet
    return (
      <div className="min-w-0 flex-1 p-6">
        <EmptyState
          icon={BookOpen}
          title={`${activeSet.label} has no definitions yet`}
          description={`None of the ${activeSet.items.length} ${activeSet.label} items is defined in Quiver yet. They will appear here once definitions exist.`}
        >
          <div className="flex flex-wrap items-center justify-center gap-2">
            {activeSet.id !== 'performance-4-5' ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => onFocusChange('performance-4-5')}
              >
                Switch to Performance 4-5
              </Button>
            ) : null}
            <Button type="button" variant="outline" size="sm" onClick={() => onFocusChange('all')}>
              Show All definitions
            </Button>
          </div>
        </EmptyState>
      </div>
    )
  }

  if (view.visibleItems.length === 0) {
    return (
      <div className="min-w-0 flex-1 p-6">
        <EmptyState
          icon={BookOpen}
          noFilterMatches
          title="No definitions match"
          description="Try a different filter combination or clear all filters."
        >
          <Button type="button" variant="outline" size="sm" onClick={onClearFilters}>
            Clear filters
          </Button>
        </EmptyState>
      </div>
    )
  }

  return (
    <div className="relative min-w-0 flex-1 overflow-x-auto px-4 py-4">
      <div
        ref={gridRef}
        data-slot="definitions-map-grid"
        className="relative grid grid-cols-[repeat(3,minmax(220px,1fr))] items-start gap-x-16"
      >
        <svg
          aria-hidden="true"
          width={measurements.width || undefined}
          height={measurements.height || undefined}
          className="z-1 pointer-events-none absolute inset-0 overflow-visible"
        >
          {sortedEdges.map((edge) => {
            const key = edgeKey(edge.fromId, edge.toId)
            return (
              <path
                key={key}
                data-edge-from={edge.fromId}
                data-edge-to={edge.toId}
                data-edge-state={edge.state}
                d={measurements.paths.get(key) ?? ''}
                fill="none"
                stroke={EDGE_STROKE_VAR[edge.state]}
                strokeWidth={EDGE_STROKE_WIDTH[edge.state]}
              />
            )
          })}
        </svg>

        {COLUMN_ORDER.map((kind) => {
          const columnItems = view.columns[kind]
          return (
            <section
              key={kind}
              aria-label={COLUMN_TITLE[kind]}
              className="z-2 relative flex flex-col gap-2"
            >
              <div>
                <h2 className="flex items-center gap-1.5 text-sm font-semibold">
                  <span
                    aria-hidden="true"
                    className={cn('inline-block size-2 rounded-full', KIND_DOT_CLASS[kind])}
                  />
                  <span>{COLUMN_TITLE[kind]}</span>
                  <Badge variant="secondary">{columnItems.length}</Badge>
                </h2>
                <p className="text-muted-foreground mt-0.5 text-xs">{COLUMN_HINT[kind]}</p>
              </div>

              {columnItems.length === 0 ? (
                <p className="text-muted-foreground py-2 text-xs">None in this filter</p>
              ) : (
                <div className="flex flex-col gap-2">
                  {columnItems.map((item) => (
                    <MapNodeButton
                      key={item.id}
                      item={item}
                      view={view}
                      onToggleNode={onToggleNode}
                      setNodeRef={setNodeRef}
                    />
                  ))}
                </div>
              )}
            </section>
          )
        })}
      </div>
    </div>
  )
}
