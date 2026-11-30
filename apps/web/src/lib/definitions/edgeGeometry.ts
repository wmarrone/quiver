import type { DefinitionKind } from '@quiver/types'

export type RectLike = {
  readonly left: number
  readonly right: number
  readonly top: number
  readonly height: number
}

export type EdgeVisualState = 'default' | 'upstream' | 'downstream' | 'broken' | 'faint'

export const COLUMN_INDEX_BY_KIND: Readonly<Record<DefinitionKind, 0 | 1 | 2>> = {
  kpi: 0,
  datapoint: 1,
  rule: 2,
}

/**
 * Compute an SVG cubic Bezier path for an edge from `fromRect` (input) to `toRect` (dependent).
 * - Standard flow (`fromCol > toCol`, right-to-left, including column-skipping Rule -> KPI)
 *   connects `from.left` to `to.right`.
 * - Reverse cross-column flow (`fromCol < toCol`, e.g. Datapoint -> Rule) connects
 *   `from.right` to `to.left`.
 * - Same-column edges bulge toward the inner gap (right for KPI/Datapoint, left for Rule)
 *   so the docked right-hand detail panel never clips them.
 */
export function computeEdgePath(
  fromRect: RectLike,
  toRect: RectLike,
  fromCol: 0 | 1 | 2,
  toCol: 0 | 1 | 2,
  containerRect: Pick<RectLike, 'left' | 'top'>,
): string {
  const fromLeft = fromRect.left - containerRect.left
  const fromRight = fromRect.right - containerRect.left
  const fromY = fromRect.top - containerRect.top + fromRect.height / 2

  const toLeft = toRect.left - containerRect.left
  const toRight = toRect.right - containerRect.left
  const toY = toRect.top - containerRect.top + toRect.height / 2

  if (fromCol > toCol) {
    const dx = Math.max(40, Math.abs(fromLeft - toRight) * 0.45)
    return `M${fromLeft},${fromY} C${fromLeft - dx},${fromY} ${toRight + dx},${toY} ${toRight},${toY}`
  }

  if (fromCol < toCol) {
    const dx = Math.max(40, Math.abs(toLeft - fromRight) * 0.45)
    return `M${fromRight},${fromY} C${fromRight + dx},${fromY} ${toLeft - dx},${toY} ${toLeft},${toY}`
  }

  const bow = 24 + Math.min(40, Math.abs(toY - fromY) / 8)
  if (fromCol === 2) {
    return `M${fromLeft},${fromY} C${fromLeft - bow},${fromY} ${toLeft - bow},${toY} ${toLeft},${toY}`
  }
  return `M${fromRight},${fromY} C${fromRight + bow},${fromY} ${toRight + bow},${toY} ${toRight},${toY}`
}

const EDGE_PAINT_PRIORITY: Readonly<Record<EdgeVisualState, number>> = {
  faint: 0,
  default: 1,
  upstream: 2,
  downstream: 3,
  broken: 4,
}

/** Paint inactive/faint edges first so highlighted trace paths sit cleanly on top. */
export function sortEdgesForPaint<T extends { readonly state: EdgeVisualState }>(
  edges: readonly T[],
): T[] {
  return [...edges].sort((a, b) => EDGE_PAINT_PRIORITY[a.state] - EDGE_PAINT_PRIORITY[b.state])
}
