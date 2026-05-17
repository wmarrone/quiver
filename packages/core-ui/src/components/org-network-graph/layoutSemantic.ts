import type { OrgTypeKey } from '@quiver/types'
import type { LayoutEdgeInput, LayoutNodeInput, LayoutPosition } from './layoutHierarchical.js'
import { layoutForce } from './layoutForce.js'
import { layoutHierarchical } from './layoutHierarchical.js'

const NODE_WIDTH = 220
const H_GAP = 48

/** Vertical band index: 0 = top, 1 = middle, 2 = bottom. */
const BAND_TOP = 0
const BAND_MIDDLE = 1
const BAND_BOTTOM = 2

const FULL_ROW_GAP = 252
const COMPACT_ROW_GAP = 100
const FULL_START_Y = 48
const COMPACT_START_Y = 16

/** Legacy fixed positions when all three bands are populated (full graph). */
const LEGACY_BAND_Y: Record<number, number> = {
  [BAND_TOP]: 48,
  [BAND_MIDDLE]: 300,
  [BAND_BOTTOM]: 552,
}

function buildBandYMap(nodes: SemanticLayoutNode[], compact: boolean): Map<number, number> {
  const bandsUsed = new Set<number>()
  for (const n of nodes) {
    bandsUsed.add(orgTypeVerticalBand(n.orgTypeKey))
  }
  const sorted = [...bandsUsed].sort((a, b) => a - b)
  if (sorted.length === 3 && !compact) {
    return new Map(
      (Object.entries(LEGACY_BAND_Y) as [string, number][]).map(([k, v]) => [Number(k), v]),
    )
  }
  const rowGap = compact ? COMPACT_ROW_GAP : FULL_ROW_GAP
  const startY = compact ? COMPACT_START_Y : FULL_START_Y
  const map = new Map<number, number>()
  sorted.forEach((band, i) => {
    map.set(band, startY + i * rowGap)
  })
  return map
}

export type SemanticLayoutNode = LayoutNodeInput & {
  orgTypeKey: OrgTypeKey | string
}

export function orgTypeVerticalBand(orgTypeKey: string): number {
  switch (orgTypeKey) {
    case 'aud_practice':
    case 'ent_practice':
      return BAND_BOTTOM
    case 'support_service':
      return BAND_MIDDLE
    case 'network':
    case 'platform':
    case 'franchisor':
    case 'investor':
    case 'buying_group':
    default:
      return BAND_TOP
  }
}

function stableHash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) {
    h = (h * 31 + s.charCodeAt(i)) | 0
  }
  return Math.abs(h)
}

function supportOnLeft(id: string): boolean {
  return stableHash(id) % 2 === 0
}

/** Spread nodes in a band so boxes do not overlap horizontally. */
function spreadBandHorizontally(
  out: Map<string, LayoutPosition>,
  bandNodes: SemanticLayoutNode[],
  startX: number,
  bandY: Map<number, number>,
): void {
  const sorted = [...bandNodes].sort((a, b) => a.id.localeCompare(b.id))
  let x = startX
  for (const n of sorted) {
    const band = orgTypeVerticalBand(n.orgTypeKey)
    const y = bandY.get(band) ?? bandY.get(BAND_TOP) ?? FULL_START_Y
    out.set(n.id, { x, y })
    x += NODE_WIDTH + H_GAP
  }
}

/**
 * Adjusts dagre/force positions so networks sit high, practices low, and support
 * services on the middle row toward the left and right wings.
 */
export function applySemanticPositions(
  base: Map<string, LayoutPosition>,
  nodes: SemanticLayoutNode[],
  options?: { compact?: boolean },
): Map<string, LayoutPosition> {
  if (nodes.length === 0) {
    return base
  }

  const bandY = buildBandYMap(nodes, options?.compact ?? false)

  let minX = Infinity
  let maxX = -Infinity
  for (const n of nodes) {
    const p = base.get(n.id)
    if (p == null) {
      continue
    }
    minX = Math.min(minX, p.x)
    maxX = Math.max(maxX, p.x)
  }
  if (!Number.isFinite(minX)) {
    minX = 0
    maxX = 640
  }
  const centerX = (minX + maxX) / 2
  const rightWingX = maxX + NODE_WIDTH + H_GAP

  const top: SemanticLayoutNode[] = []
  const middle: SemanticLayoutNode[] = []
  const bottom: SemanticLayoutNode[] = []
  const supportLeft: SemanticLayoutNode[] = []
  const supportRight: SemanticLayoutNode[] = []

  for (const n of nodes) {
    if (n.orgTypeKey === 'support_service') {
      if (supportOnLeft(n.id)) {
        supportLeft.push(n)
      } else {
        supportRight.push(n)
      }
      continue
    }
    const band = orgTypeVerticalBand(n.orgTypeKey)
    if (band === BAND_BOTTOM) {
      bottom.push(n)
    } else if (band === BAND_MIDDLE) {
      middle.push(n)
    } else {
      top.push(n)
    }
  }

  const out = new Map<string, LayoutPosition>()

  for (const n of top) {
    const p = base.get(n.id)
    const y = bandY.get(BAND_TOP) ?? FULL_START_Y
    const x = p != null ? centerX + (p.x - centerX) * 0.75 : centerX
    out.set(n.id, { x, y })
  }
  for (const n of bottom) {
    const p = base.get(n.id)
    const y = bandY.get(BAND_BOTTOM) ?? bandY.get(BAND_TOP) ?? FULL_START_Y
    const x = p != null ? centerX + (p.x - centerX) * 0.75 : centerX
    out.set(n.id, { x, y })
  }
  for (const n of middle) {
    const p = base.get(n.id)
    out.set(n.id, {
      x: p?.x ?? centerX,
      y: bandY.get(BAND_MIDDLE) ?? bandY.get(BAND_TOP) ?? FULL_START_Y,
    })
  }

  spreadBandHorizontally(out, supportLeft, 32, bandY)
  spreadBandHorizontally(out, supportRight, rightWingX, bandY)

  // Orphans in top/bottom/middle that only had semantic Y — re-spread if overlapping
  for (const group of [top, bottom, middle] as const) {
    if (group.length <= 1) {
      continue
    }
    const xs = group.map((n) => out.get(n.id)?.x ?? 0)
    const minGx = Math.min(...xs)
    spreadBandHorizontally(out, group, minGx, bandY)
  }

  return out
}

export function layoutOrgNetwork(
  nodes: SemanticLayoutNode[],
  edges: LayoutEdgeInput[],
  mode: 'hierarchical' | 'force',
  options?: { compact?: boolean },
): Map<string, LayoutPosition> {
  const base = mode === 'force' ? layoutForce(nodes, edges) : layoutHierarchical(nodes, edges)
  return applySemanticPositions(base, nodes, options)
}
