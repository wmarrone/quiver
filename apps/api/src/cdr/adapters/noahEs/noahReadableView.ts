import {
  NOAH_ES_DATA_TYPES,
  NOAH_READABLE_CELL_MAX_CHARS,
  NOAH_READABLE_TABLE_MAX_ROWS,
  isNoahParseRejection,
  noahEsDataTypeLabel,
  type NoahEsDataType,
  type NoahReadableCell,
  type NoahReadableFamilyId,
  type NoahReadableNotDisplayedReason,
  type NoahReadableOutcome,
  type NoahReadableSection,
} from '@quiver/types'
import { decodeBase64Utf8, isParsedNoahXml, parseNoahXmlToJson } from '../suno/sunoNoahXmlDecode'
import { buildNoahEsActionDisplay, hasPrivateSlot, legacyXml } from './noahEsActionDisplay'
import { NOAH_ES_DISPLAY_PARSE_CAP_BYTES } from './noahEsLimits'
import {
  NOAH_READABLE_FAMILIES,
  type NoahReadableElementSpec,
  type NoahReadableFamilyDescriptor,
  type NoahReadableFamilySection,
} from './noahReadableFamilies'
import { NOAH_DATA_TYPE_DECISIONS, type NoahDataTypeDecision } from './noahReadableRegistry'
import { buildNoahRecordForest, type NoahRecordForestNode } from './noahRecordTree'
import { clinicianLabel } from './noahRecordTreeLabels'

const REQUESTED: ReadonlySet<number> = new Set(NOAH_ES_DATA_TYPES)

function isRequestedDataType(dataType: number): dataType is NoahEsDataType {
  return REQUESTED.has(dataType)
}

/** The registry decision for a locator's data type. Unrequested or missing codes have none. */
export function noahDataTypeDecision(dataType: number | null): NoahDataTypeDecision | null {
  if (dataType == null || !isRequestedDataType(dataType)) return null
  return NOAH_DATA_TYPE_DECISIONS[dataType]
}

const NO_VIEW: NoahReadableOutcome = { kind: 'not_displayed', reason: 'no_view_for_record' }

/**
 * The readable outcome decided by the registry alone, without the payload.
 * Existing surfaces get a pointer; codes without a family are not displayed.
 */
export function noahReadableRegistryOutcome(dataType: number | null): NoahReadableOutcome {
  const decision = noahDataTypeDecision(dataType)
  if (decision?.kind === 'existing_surface') {
    return {
      kind: 'view',
      family: 'existing_surface',
      title: noahEsDataTypeLabel(dataType, null),
      sections: [{ kind: 'pointer', surface: decision.surface }],
      notShown: { unregistered: 0, unparsed: 0 },
    }
  }
  return NO_VIEW
}

export type NoahActionForestRead =
  | { kind: 'forest'; forest: NoahRecordForestNode[]; privateSlot: boolean }
  | { kind: 'not_displayed'; reason: Exclude<NoahReadableNotDisplayedReason, 'no_view_for_record'> }

/**
 * Parses the public body of one action through the QVR-210 path: the same
 * caps, stored rejections, decoder and forest classifier as the record tree.
 */
export function readNoahActionForest(
  input: Parameters<typeof buildNoahEsActionDisplay>[0],
): NoahActionForestRead {
  const shown = buildNoahEsActionDisplay({ ...input, reviewBudget: undefined })
  const record =
    input.rawPayload != null &&
    typeof input.rawPayload === 'object' &&
    !Array.isArray(input.rawPayload)
      ? (input.rawPayload as Record<string, unknown>)
      : null
  const encoded = record != null ? legacyXml(record) : null
  if (shown.presentation === 'stub') {
    if (shown.parseRejections != null && shown.parseRejections.length > 0) {
      return { kind: 'not_displayed', reason: 'parse_rejected' }
    }
    return { kind: 'not_displayed', reason: encoded == null ? 'unparsed' : 'empty' }
  }
  if (encoded == null) return { kind: 'not_displayed', reason: 'encrypted_only' }
  const decoded = decodeBase64Utf8(encoded)
  if (isNoahParseRejection(decoded)) return { kind: 'not_displayed', reason: 'parse_rejected' }
  const parsed = parseNoahXmlToJson(decoded.xml, {
    capBytes: NOAH_ES_DISPLAY_PARSE_CAP_BYTES,
    overReason: 'over_display_cap',
  })
  if (!isParsedNoahXml(parsed)) return { kind: 'not_displayed', reason: 'parse_rejected' }
  return {
    kind: 'forest',
    forest: buildNoahRecordForest(parsed.document),
    privateSlot: hasPrivateSlot(record),
  }
}

/** Picks the family by its decision, then reads only the registered elements. */
export function buildNoahReadableView(input: {
  forest: NoahRecordForestNode[]
  dataType: number | null
  privateSlot: boolean
  families?: Readonly<Partial<Record<NoahReadableFamilyId, NoahReadableFamilyDescriptor>>>
}): NoahReadableOutcome {
  const decision = noahDataTypeDecision(input.dataType)
  if (decision?.kind !== 'family') return noahReadableRegistryOutcome(input.dataType)
  const descriptor = (input.families ?? NOAH_READABLE_FAMILIES)[decision.family]
  if (descriptor == null) return NO_VIEW
  return buildNoahFamilyView(descriptor, {
    forest: input.forest,
    title: noahEsDataTypeLabel(input.dataType, null),
    privateSlot: input.privateSlot,
  })
}

type Tally = { used: Set<NoahRecordForestNode>; unparsed: number }

/** One family descriptor over one forest. Exported for descriptor fixture tests. */
export function buildNoahFamilyView(
  descriptor: NoahReadableFamilyDescriptor,
  input: { forest: NoahRecordForestNode[]; title: string; privateSlot: boolean },
): NoahReadableOutcome {
  const root = input.forest.find(
    (node) => node.recordedName != null && descriptor.roots.includes(node.recordedName),
  )
  if (root == null) return NO_VIEW
  const tally: Tally = { used: new Set(), unparsed: 0 }
  const body: NoahReadableSection[] = []
  for (const section of descriptor.sections) {
    const built = buildSection(section, root, tally)
    if (built != null) body.push(built)
  }
  const encrypted = input.privateSlot || containsEncrypted(root)
  if (body.length === 0 && !encrypted) return { kind: 'not_displayed', reason: 'empty' }
  const leaves = collectLeaves(root)
  const unregistered = leaves.filter((leaf) => !tally.used.has(leaf)).length
  return {
    kind: 'view',
    family: descriptor.id,
    title: input.title,
    sections: [
      ...(encrypted ? [{ kind: 'notice' as const, notice: 'encrypted_part' as const }] : []),
      ...body,
    ],
    notShown: { unregistered, unparsed: tally.unparsed },
  }
}

function buildSection(
  section: NoahReadableFamilySection,
  root: NoahRecordForestNode,
  tally: Tally,
): NoahReadableSection | null {
  if (section.kind === 'fields') {
    const title = clinicianLabel(section.at[section.at.length - 1] ?? root.recordedName ?? '')
    const container = walk([root], section.at)[0]
    if (title == null || container == null) return null
    const rows: { label: string; cell: NoahReadableCell }[] = []
    for (const spec of section.fields) {
      const label = clinicianLabel(spec.names[0] ?? '')
      const element = findElement(container, spec)
      if (label == null || element == null) continue
      const cell = readCell(element, tally)
      if (cell != null) rows.push({ label, cell })
    }
    return rows.length > 0 ? { kind: 'fields', title, rows } : null
  }
  const title = clinicianLabel(section.rowName)
  if (title == null) return null
  const labeled = (specs: readonly NoahReadableElementSpec[]) =>
    specs.flatMap((spec) => {
      const label = clinicianLabel(spec.names[0] ?? '')
      return label == null ? [] : [{ spec, column: { id: spec.id, label } }]
    })
  const context = labeled(section.contextColumns ?? [])
  const columns = labeled(section.columns)
  const cap = Math.min(
    section.maxRows ?? NOAH_READABLE_TABLE_MAX_ROWS,
    NOAH_READABLE_TABLE_MAX_ROWS,
  )
  const rows: NoahReadableCell[][] = []
  let total = 0
  for (const container of walk([root], section.at)) {
    const contextCells = context.map(({ spec }) => cellOf(container, spec, tally))
    const rowNodes = container.children
      .filter((child) => child.recordedName === section.rowName)
      .flatMap(occurrences)
    for (const row of rowNodes) {
      if (row.children.length === 0) {
        tally.unparsed += 1
        tally.used.add(row)
        continue
      }
      total += 1
      const cells = columns.map(({ spec }) => cellOf(row, spec, tally))
      if (rows.length < cap) rows.push([...contextCells, ...cells])
    }
  }
  if (rows.length === 0 || columns.length === 0) return null
  return {
    kind: 'table',
    title,
    columns: [...context, ...columns].map(({ column }) => column),
    rows,
    ...(total > rows.length ? { truncated: { shown: rows.length, total } } : {}),
  }
}

function cellOf(
  container: NoahRecordForestNode,
  spec: NoahReadableElementSpec,
  tally: Tally,
): NoahReadableCell {
  const element = findElement(container, spec)
  if (element == null) return { kind: 'empty' }
  return readCell(element, tally) ?? { kind: 'empty' }
}

/**
 * The parser gives one object where an element occurs once and an array where
 * it repeats. In the forest a repeat is a node whose children share its name.
 */
function occurrences(node: NoahRecordForestNode): NoahRecordForestNode[] {
  if (
    node.children.length > 0 &&
    node.children.every((child) => child.recordedName === node.recordedName)
  ) {
    return node.children
  }
  return [node]
}

function walk(start: NoahRecordForestNode[], path: readonly string[]): NoahRecordForestNode[] {
  let current = start
  for (const name of path) {
    current = current.flatMap((node) =>
      node.children.filter((child) => child.recordedName === name).flatMap(occurrences),
    )
  }
  return current
}

function findElement(
  container: NoahRecordForestNode,
  spec: NoahReadableElementSpec,
): NoahRecordForestNode | null {
  const matches = container.children.filter(
    (child) => child.recordedName != null && spec.names.includes(child.recordedName),
  )
  return matches[0] ?? null
}

/** A registered element with the wrong shape or markup text is skipped and counted. */
function readCell(element: NoahRecordForestNode, tally: Tally): NoahReadableCell | null {
  for (const leaf of collectLeaves(element)) tally.used.add(leaf)
  tally.used.add(element)
  const scalar =
    element.children.length === 0 &&
    element.blockedDeeper !== true &&
    element.unparsed !== true &&
    element.encrypted !== true &&
    element.value !== undefined
  if (!scalar) {
    tally.unparsed += 1
    return null
  }
  const value = element.value
  if (value == null) return { kind: 'empty' }
  const recorded = typeof value === 'string' ? value.trim() : value
  const raw =
    recorded === true || recorded === 'true'
      ? 'Yes'
      : recorded === false || recorded === 'false'
        ? 'No'
        : String(recorded)
  if (raw.length === 0) return { kind: 'empty' }
  const shortened = raw.length > NOAH_READABLE_CELL_MAX_CHARS
  const text = shortened ? raw.slice(0, NOAH_READABLE_CELL_MAX_CHARS) : raw
  if (element.unit != null) return { kind: 'level', text, unit: element.unit }
  return shortened ? { kind: 'text', text, shortened: true } : { kind: 'text', text }
}

function collectLeaves(node: NoahRecordForestNode): NoahRecordForestNode[] {
  if (node.encrypted === true) return []
  if (node.children.length === 0) return [node]
  return node.children.flatMap(collectLeaves)
}

function containsEncrypted(node: NoahRecordForestNode): boolean {
  return node.encrypted === true || node.children.some(containsEncrypted)
}
