import type { NoahRecordTreeNode } from '@quiver/types'
import { MAX_BYTES, MAX_DEPTH, MAX_LEAVES } from './noahEsLimits'
import { clinicianLabel } from './noahRecordTreeLabels'

const ENCRYPTED_LABEL = 'Encrypted'
const LONG_BASE64 = /^[A-Za-z0-9+/=]+$/
/** Stack-safety bound while building the faithful forest. Visible depth is capped at MAX_DEPTH. */
const MAX_FOREST_DEPTH = 64

/** Closed identity list. Not a map of today's private-name helper. */
const HIDDEN_IDENTITY = new Set([
  'ssnumber',
  'photo',
  'ssn',
  'socialsecuritynumber',
  'nationalid',
  'nationalidentifier',
  'patientphoto',
  'photograph',
])

const LEVEL_NAMES = new Set([
  'stimuluslevel',
  'maskinglevel',
  'maskingdblevel',
  'additionalmaskinglevel',
  'output',
  'targetgain',
  'signallevel',
])

type InternalNode = {
  recordedName?: string
  label: string
  unknown?: boolean
  unparsed?: boolean
  encrypted?: boolean
  value?: string | number | boolean | null
  unit?: NoahRecordTreeNode['unit']
  depth: number
  path: number[]
  children: InternalNode[]
  /** Public descendants exist past the depth limit and are not stored. */
  blockedDeeper?: boolean
}

/** A node of the classified forest. The readable builder reads it; it never re-classifies. */
export type NoahRecordForestNode = InternalNode

export type NoahRecordCursor = { i: number[]; from: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return value != null && typeof value === 'object' && !Array.isArray(value)
}

function isLongBase64(value: string): boolean {
  return value.length >= 64 && LONG_BASE64.test(value)
}

function encryptedNode(depth: number, path: number[]): InternalNode {
  return {
    label: ENCRYPTED_LABEL,
    encrypted: true,
    depth,
    path,
    children: [],
  }
}

function readWeighting(key: string, value: unknown): string | null {
  if (key.toLowerCase() !== 'stimulusdbweighting' || typeof value !== 'string') return null
  const trimmed = value.trim()
  return trimmed.length > 0 ? trimmed : null
}

/** Weighting recorded on this element or one level down, such as measurement conditions. */
function sectionWeighting(record: Record<string, unknown>): string | null {
  for (const [key, value] of Object.entries(record)) {
    const direct = readWeighting(key, value)
    if (direct != null) return direct
    if (!isRecord(value)) continue
    for (const [childKey, childValue] of Object.entries(value)) {
      const nested = readWeighting(childKey, childValue)
      if (nested != null) return nested
    }
  }
  return null
}

function unitFor(recordedName: string, weighting: string | null): NoahRecordTreeNode['unit'] {
  if (!LEVEL_NAMES.has(recordedName.toLowerCase())) return undefined
  if (weighting == null) return { kind: 'missing' }
  if (weighting.toLowerCase() === 'hl' || weighting.toLowerCase() === 'spl') {
    return { kind: 'recorded', text: weighting }
  }
  return { kind: 'unrecognized', text: weighting }
}

function classify(key: string, value: unknown): 'hidden' | 'encrypted' | 'public' {
  const lower = key.toLowerCase()
  if (HIDDEN_IDENTITY.has(lower)) return 'hidden'
  if (lower === 'privateblob' || lower === 'privatefittingdata') return 'encrypted'
  if (typeof value === 'string' && isLongBase64(value)) return 'encrypted'
  if (lower.includes('private')) return 'hidden'
  return 'public'
}

function scalarValue(
  value: unknown,
): { value: string | number | boolean | null; unparsed: boolean } | null {
  if (value == null) return { value: null, unparsed: false }
  if (typeof value === 'number' || typeof value === 'boolean') return { value, unparsed: false }
  if (typeof value === 'string')
    return { value, unparsed: value.includes('<') || value.includes('&lt;') }
  return null
}

function buildChildren(
  value: unknown,
  depth: number,
  path: number[],
  weighting: string | null,
  elementName: string,
): InternalNode[] {
  if (Array.isArray(value)) {
    const children: InternalNode[] = []
    value.forEach((item, index) => {
      const childPath = [...path, index]
      if (isRecord(item) || Array.isArray(item)) {
        const element = buildPublicNode(elementName, item, depth, childPath, weighting)
        if (element != null) children.push(element)
        return
      }
      const decision = classify(elementName, item)
      if (decision === 'hidden') return
      if (decision === 'encrypted') {
        children.push(encryptedNode(depth, childPath))
        return
      }
      const built = buildPublicNode(elementName, item, depth, childPath, weighting)
      if (built != null) children.push(built)
    })
    return children
  }
  if (!isRecord(value)) return []
  const nextWeight = sectionWeighting(value) ?? weighting
  const children: InternalNode[] = []
  let index = 0
  for (const [key, child] of Object.entries(value)) {
    const decision = classify(key, child)
    if (decision === 'hidden') continue
    if (decision === 'encrypted') {
      const childPath = [...path, index]
      index += 1
      children.push(encryptedNode(depth, childPath))
      continue
    }
    if (Array.isArray(child)) {
      for (const item of child) {
        const itemDecision = classify(key, item)
        if (itemDecision === 'hidden') continue
        if (itemDecision === 'encrypted') {
          const childPath = [...path, index]
          index += 1
          children.push(encryptedNode(depth, childPath))
          continue
        }
        const childPath = [...path, index]
        const built = buildPublicNode(key, item, depth, childPath, nextWeight)
        if (built != null) {
          index += 1
          children.push(built)
        }
      }
      continue
    }
    const childPath = [...path, index]
    const built = buildPublicNode(key, child, depth, childPath, nextWeight)
    if (built != null) {
      index += 1
      children.push(built)
    }
  }
  return children
}

function buildPublicNode(
  key: string,
  value: unknown,
  depth: number,
  path: number[],
  weighting: string | null,
): InternalNode | null {
  const phrase = clinicianLabel(key)
  const base: InternalNode = {
    recordedName: key,
    label: phrase ?? key,
    ...(phrase == null ? { unknown: true } : {}),
    depth,
    path,
    children: [],
  }
  if (Array.isArray(value) || isRecord(value)) {
    if (depth >= MAX_FOREST_DEPTH) {
      base.blockedDeeper = true
      return base
    }
    base.children = buildChildren(value, depth + 1, path, weighting, key)
    if (isRecord(value) && Object.keys(value).length > 0 && base.children.length === 0) {
      return null
    }
    return base
  }
  const scalar = scalarValue(value)
  if (scalar == null) {
    base.unparsed = true
    base.label = 'Unparsed'
    return base
  }
  base.value = scalar.value
  if (scalar.unparsed) {
    base.unparsed = true
    base.label = 'Unparsed'
  }
  const unit = unitFor(key, weighting)
  if (unit != null) base.unit = unit
  return base
}

export function buildNoahRecordForest(document: unknown): InternalNode[] {
  if (Array.isArray(document) || isRecord(document)) {
    return buildChildren(document, 1, [], null, 'Document')
  }
  const node = buildPublicNode('Document', document, 1, [0], null)
  return node == null ? [] : [node]
}

/**
 * Projection for the outline and expand tree: collapses a mapped parent and
 * its single non-encrypted, non-unparsed child when both would show the same
 * label, recomputes projected `depth` and `path`, and enforces `MAX_DEPTH` on
 * the projected tree without mutating the underlying forest.
 */
function projectForOutline(
  nodes: InternalNode[],
  parentPath: number[] = [],
  depth = 1,
): InternalNode[] {
  return nodes.map((node, index) => {
    const nextPath = [...parentPath, index]
    let current: InternalNode = node
    let children = current.children
    while (
      current.unknown !== true &&
      current.encrypted !== true &&
      current.unparsed !== true &&
      children.length === 1 &&
      children[0]!.unknown !== true &&
      children[0]!.encrypted !== true &&
      children[0]!.unparsed !== true &&
      children[0]!.label === current.label
    ) {
      const only = children[0]!
      current = {
        ...current,
        value: only.value,
        unit: only.unit,
        blockedDeeper: only.blockedDeeper,
      }
      children = only.children
    }
    if (depth >= MAX_DEPTH) {
      const hasDeeper = current.blockedDeeper === true || children.length > 0
      return {
        ...current,
        depth,
        path: nextPath,
        children: [],
        ...(hasDeeper ? { blockedDeeper: true } : {}),
      }
    }
    return {
      ...current,
      depth,
      path: nextPath,
      children: projectForOutline(children, nextPath, depth + 1),
    }
  })
}

function hasBody(node: InternalNode): boolean {
  return node.value !== undefined || node.children.length > 0 || node.encrypted === true
}

export function outlineNoahRecord(
  forest: InternalNode[],
  privateSlot: boolean,
): NoahRecordTreeNode[] {
  const nodes = projectForOutline(forest).map((node) => toOutline(node))
  if (privateSlot) nodes.unshift(encryptedWire(0))
  return nodes
}

function encryptedWire(_depth: number): NoahRecordTreeNode {
  return { label: ENCRYPTED_LABEL, encrypted: true, expandable: false }
}

function toOutline(node: InternalNode): NoahRecordTreeNode {
  const childrenBlocked =
    node.blockedDeeper === true || (node.depth >= MAX_DEPTH && node.children.length > 0)
  const expandable = !node.encrypted && hasBody(node) && node.depth < MAX_DEPTH
  return {
    ...(node.encrypted ? {} : { recordedName: node.recordedName }),
    label: node.label,
    ...(node.unknown ? { unknown: true } : {}),
    ...(node.unparsed ? { unparsed: true } : {}),
    ...(node.encrypted ? { encrypted: true } : {}),
    ...(expandable
      ? { expandable: true, cursor: encodeNoahRecordCursor({ i: node.path, from: 0 }) }
      : {}),
    ...(childrenBlocked ? { cutoff: { reason: 'depth_limit' as const, limit: MAX_DEPTH } } : {}),
  }
}

function toResponseNode(node: InternalNode): NoahRecordTreeNode {
  const childrenBlocked =
    node.blockedDeeper === true || (node.depth >= MAX_DEPTH && node.children.length > 0)
  const expandable = !node.encrypted && node.children.length > 0 && node.depth < MAX_DEPTH
  return {
    ...(node.encrypted ? {} : { recordedName: node.recordedName }),
    label: node.label,
    ...(node.unknown ? { unknown: true } : {}),
    ...(node.unparsed ? { unparsed: true } : {}),
    ...(node.encrypted ? { encrypted: true } : {}),
    ...(!node.encrypted && node.value !== undefined ? { value: node.value } : {}),
    ...(!node.encrypted && node.unit != null ? { unit: node.unit } : {}),
    ...(expandable
      ? { expandable: true, cursor: encodeNoahRecordCursor({ i: node.path, from: 0 }) }
      : {}),
    ...(childrenBlocked ? { cutoff: { reason: 'depth_limit' as const, limit: MAX_DEPTH } } : {}),
  }
}

function byteCost(node: NoahRecordTreeNode): number {
  if (node.encrypted) return JSON.stringify(ENCRYPTED_LABEL).length
  if (node.value === undefined) return 0
  return JSON.stringify(node.value).length
}

export function encodeNoahRecordCursor(cursor: NoahRecordCursor): string {
  return Buffer.from(JSON.stringify({ i: cursor.i, from: cursor.from }), 'utf8').toString(
    'base64url',
  )
}

export function decodeNoahRecordCursor(raw: string): NoahRecordCursor | null {
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'))
  } catch {
    return null
  }
  if (!isRecord(parsed) || !Array.isArray(parsed.i)) return null
  if (parsed.i.length > MAX_DEPTH) return null
  const indexes: number[] = []
  for (const item of parsed.i) {
    if (typeof item !== 'number' || !Number.isInteger(item) || item < 0 || item > 100_000)
      return null
    indexes.push(item)
  }
  const from = parsed.from == null ? 0 : parsed.from
  if (typeof from !== 'number' || !Number.isInteger(from) || from < 0 || from > 100_000) return null
  return { i: indexes, from }
}

function nodeAt(forest: InternalNode[], path: number[]): InternalNode | null {
  let current: InternalNode | undefined = forest[path[0]!]
  if (current == null || current.path[0] !== path[0]) {
    current = forest.find((node) => node.path[0] === path[0])
  }
  if (current == null) return null
  for (let depth = 1; depth < path.length; depth += 1) {
    const next: InternalNode | undefined = current.children.find(
      (child) => child.path[depth] === path[depth],
    )
    if (next == null) return null
    current = next
  }
  return current
}

export type NoahRecordPage = {
  nodes: NoahRecordTreeNode[]
  continuationCursor?: string
  cutoff?: { reason: 'node_limit' | 'byte_limit' | 'depth_limit'; limit: number }
}

function pageNodes(
  source: InternalNode[],
  from: number,
  continuationPath: number[],
): NoahRecordPage {
  const budget = { leaves: 0, bytes: 0 }
  const nodes: NoahRecordTreeNode[] = []
  let cutoff: NoahRecordPage['cutoff']
  for (let index = from; index < source.length; index += 1) {
    const child = source[index]
    if (child == null) continue
    if (child.depth > MAX_DEPTH) {
      cutoff = { reason: 'depth_limit', limit: MAX_DEPTH }
      continue
    }
    const wire = toResponseNode(child)
    const cost = byteCost(wire)
    if (cost > MAX_BYTES) {
      cutoff = { reason: 'byte_limit', limit: MAX_BYTES }
      continue
    }
    if (budget.leaves + 1 > MAX_LEAVES || budget.bytes + cost > MAX_BYTES) {
      return {
        nodes,
        continuationCursor: encodeNoahRecordCursor({ i: continuationPath, from: index }),
        ...(cutoff != null ? { cutoff } : {}),
      }
    }
    budget.leaves += 1
    budget.bytes += cost
    nodes.push(wire)
  }
  return { nodes, ...(cutoff != null ? { cutoff } : {}) }
}

export function expandNoahRecordForest(
  forest: InternalNode[],
  cursor: NoahRecordCursor | null,
): NoahRecordPage {
  const projected = projectForOutline(forest)
  if (cursor == null || cursor.i.length === 0) return pageNodes(projected, cursor?.from ?? 0, [])
  const node = nodeAt(projected, cursor.i)
  if (node == null) return { nodes: [] }
  if (node.depth >= MAX_DEPTH) {
    return { nodes: [], cutoff: { reason: 'depth_limit', limit: MAX_DEPTH } }
  }
  if (node.children.length === 0) {
    return pageNodes([node], cursor.from, node.path)
  }
  return pageNodes(node.children, cursor.from, node.path)
}
