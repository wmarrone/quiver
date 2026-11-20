export type FieldSelector = {
  Field: string
  Equals?: string[]
  StartsWith?: string[]
  NotEquals?: string[]
  NotStartsWith?: string[]
}

export type AdvancedEventSelector = {
  Name?: string
  FieldSelectors?: FieldSelector[]
}

export type BasicDataResource = {
  Type?: string
  Values?: string[]
}

export type BasicEventSelector = {
  ReadWriteType?: 'ReadOnly' | 'WriteOnly' | 'All'
  IncludeManagementEvents?: boolean
  DataResources?: BasicDataResource[]
}

export type EventSelectorDocument = {
  EventSelectors?: BasicEventSelector[]
  AdvancedEventSelectors?: AdvancedEventSelector[]
}

export type Access = { read: boolean; write: boolean }

const S3_OBJECT = 'AWS::S3::Object'
const READ_EVENTS = new Set([
  'GetObject',
  'GetObjectAcl',
  'GetObjectAttributes',
  'GetObjectLegalHold',
  'GetObjectRetention',
  'GetObjectTagging',
  'GetObjectTorrent',
  'HeadObject',
  'SelectObjectContent',
])

export const DOCUMENTS_PREFIX_PLACEHOLDER = '<documents-bucket-object-prefix>'

export function documentsGetObjectSelector(objectPrefix: string): AdvancedEventSelector {
  return {
    Name: 'documents-bucket-get-object',
    FieldSelectors: [
      { Field: 'eventCategory', Equals: ['Data'] },
      { Field: 'resources.type', Equals: [S3_OBJECT] },
      { Field: 'resources.ARN', StartsWith: [objectPrefix] },
      { Field: 'eventName', Equals: ['GetObject'] },
    ],
  }
}

function fieldsOf(selector: AdvancedEventSelector): FieldSelector[] {
  return selector.FieldSelectors ?? []
}

function field(selector: AdvancedEventSelector, name: string): FieldSelector | undefined {
  return fieldsOf(selector).find((item) => item.Field === name)
}

function equalsOf(selector: AdvancedEventSelector, name: string): string[] | undefined {
  const match = field(selector, name)
  if (match == null) return undefined
  return match.Equals ?? []
}

function sameList(left: string[] | undefined, right: readonly string[]): boolean {
  if (left == null || left.length !== right.length) return false
  return right.every((value, index) => left[index] === value)
}

export function isExactGetObject(selector: AdvancedEventSelector, prefix: string): boolean {
  if (fieldsOf(selector).some((item) => (item.NotEquals?.length ?? 0) > 0)) return false
  if (fieldsOf(selector).some((item) => (item.NotStartsWith?.length ?? 0) > 0)) return false
  if (field(selector, 'readOnly') != null) return false
  return (
    sameList(equalsOf(selector, 'eventCategory'), ['Data']) &&
    sameList(equalsOf(selector, 'resources.type'), [S3_OBJECT]) &&
    sameList(field(selector, 'resources.ARN')?.StartsWith, [prefix]) &&
    sameList(equalsOf(selector, 'eventName'), ['GetObject'])
  )
}

function coversPrefix(
  values: readonly string[],
  excluded: readonly string[],
  prefix: string,
): boolean {
  if (prefix.length === 0) return false
  if (excluded.some((item) => item.length > 0 && prefix.startsWith(item))) return false
  return values.some((item) => item.length > 0 && prefix.startsWith(item))
}

function accessFromNames(names: string[] | undefined, readOnly: string[] | undefined): Access {
  if (sameList(readOnly, ['true'])) return { read: true, write: false }
  if (sameList(readOnly, ['false'])) return { read: false, write: true }
  if (names == null || names.length === 0) return { read: true, write: true }
  return {
    read: names.some((name) => READ_EVENTS.has(name)),
    write: names.some((name) => !READ_EVENTS.has(name)),
  }
}

function basicAccess(selector: BasicEventSelector, prefix: string): Access | null {
  const values = (selector.DataResources ?? [])
    .filter((resource) => resource.Type === S3_OBJECT)
    .flatMap((resource) => resource.Values ?? [])
  if (!coversPrefix(values, [], prefix)) return null
  if (selector.ReadWriteType === 'ReadOnly') return { read: true, write: false }
  if (selector.ReadWriteType === 'WriteOnly') return { read: false, write: true }
  return { read: true, write: true }
}

function advancedAccess(selector: AdvancedEventSelector, prefix: string): Access | null {
  const type = equalsOf(selector, 'resources.type')
  if (type == null || !type.includes(S3_OBJECT)) return null
  const category = equalsOf(selector, 'eventCategory')
  if (category != null && !category.includes('Data')) return null
  const starts = field(selector, 'resources.ARN')?.StartsWith ?? []
  const excluded = field(selector, 'resources.ARN')?.NotStartsWith ?? []
  if (!coversPrefix(starts, excluded, prefix)) return null
  return accessFromNames(equalsOf(selector, 'eventName'), equalsOf(selector, 'readOnly'))
}

export function coverageForPrefix(doc: EventSelectorDocument, prefix: string): Access {
  const access: Access = { read: false, write: false }
  for (const selector of doc.EventSelectors ?? []) {
    const item = basicAccess(selector, prefix)
    if (item == null) continue
    access.read = access.read || item.read
    access.write = access.write || item.write
  }
  for (const selector of doc.AdvancedEventSelectors ?? []) {
    const item = advancedAccess(selector, prefix)
    if (item == null) continue
    access.read = access.read || item.read
    access.write = access.write || item.write
  }
  return access
}

function hasManagement(selectors: readonly AdvancedEventSelector[]): boolean {
  return selectors.some((selector) => equalsOf(selector, 'eventCategory')?.includes('Management'))
}

export function documentsSelectorWidened(doc: EventSelectorDocument, prefix: string): boolean {
  if ((doc.EventSelectors ?? []).some((selector) => basicAccess(selector, prefix) != null)) {
    return true
  }
  return (doc.AdvancedEventSelectors ?? []).some((selector) => {
    if (advancedAccess(selector, prefix) == null) return false
    return !isExactGetObject(selector, prefix)
  })
}

export type AppendFailure =
  | 'documents-prefixes-required'
  | 'mixed-selector-forms'
  | 'basic-selectors-need-translation'
  | 'management-events-missing'
  | 'documents-selector-widened'

export type AppendResult =
  | { ok: true; merged: EventSelectorDocument }
  | { ok: false; failure: AppendFailure }

export function appendDocumentsGetObjectSelectors(
  current: EventSelectorDocument,
  prefixes: readonly string[],
): AppendResult {
  if (prefixes.length === 0 || prefixes.some((prefix) => prefix.length === 0)) {
    return { ok: false, failure: 'documents-prefixes-required' }
  }
  const basic = current.EventSelectors ?? []
  const advanced = current.AdvancedEventSelectors ?? []
  if (basic.length > 0 && advanced.length > 0) {
    return { ok: false, failure: 'mixed-selector-forms' }
  }
  if (basic.length > 0) return { ok: false, failure: 'basic-selectors-need-translation' }
  if (!hasManagement(advanced)) return { ok: false, failure: 'management-events-missing' }
  if (prefixes.some((prefix) => documentsSelectorWidened(current, prefix))) {
    return { ok: false, failure: 'documents-selector-widened' }
  }
  const merged = advanced.map((selector) => structuredClone(selector))
  for (const prefix of prefixes) {
    if (!merged.some((selector) => isExactGetObject(selector, prefix))) {
      merged.push(documentsGetObjectSelector(prefix))
    }
  }
  return { ok: true, merged: { AdvancedEventSelectors: merged } }
}

export type CheckFailure =
  | 'mixed-selector-forms'
  | 'documents-prefixes-required'
  | 'pack-prefix-required'
  | 'documents-get-object-missing'
  | 'documents-selector-widened'
  | 'pack-baseline-missing'
  | 'pack-selector-narrowed'
  | 'baseline-selector-missing'

export type CheckResult = { ok: true } | { ok: false; failures: CheckFailure[] }

function formsMixed(doc: EventSelectorDocument): boolean {
  return (doc.EventSelectors?.length ?? 0) > 0 && (doc.AdvancedEventSelectors?.length ?? 0) > 0
}

function canonical(value: unknown): string {
  return JSON.stringify(sorted(value))
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => sorted(item))
  if (value != null && typeof value === 'object') {
    const record = value as Record<string, unknown>
    const out: Record<string, unknown> = {}
    for (const key of Object.keys(record).sort()) out[key] = sorted(record[key])
    return out
  }
  return value
}

function hasManagementEvents(doc: EventSelectorDocument): boolean {
  if ((doc.EventSelectors ?? []).some((selector) => selector.IncludeManagementEvents === true)) {
    return true
  }
  return (doc.AdvancedEventSelectors ?? []).some((selector) =>
    equalsOf(selector, 'eventCategory')?.includes('Management'),
  )
}

function baselineAdvancedMissing(
  baseline: EventSelectorDocument,
  live: EventSelectorDocument,
): boolean {
  const remaining = new Map<string, number>()
  for (const selector of live.AdvancedEventSelectors ?? []) {
    const key = canonical(selector)
    remaining.set(key, (remaining.get(key) ?? 0) + 1)
  }
  for (const selector of baseline.AdvancedEventSelectors ?? []) {
    const key = canonical(selector)
    const left = remaining.get(key) ?? 0
    if (left === 0) return true
    remaining.set(key, left - 1)
  }
  return false
}

export function checkSelectors(input: {
  live: EventSelectorDocument
  baseline: EventSelectorDocument
  documentsPrefixes: readonly string[]
  packPrefix: string
}): CheckResult {
  const failures: CheckFailure[] = []
  if (formsMixed(input.live) || formsMixed(input.baseline)) failures.push('mixed-selector-forms')
  if (
    input.documentsPrefixes.length === 0 ||
    input.documentsPrefixes.some((item) => item.length === 0)
  ) {
    failures.push('documents-prefixes-required')
  }
  if (input.packPrefix.length === 0) failures.push('pack-prefix-required')
  if (failures.length > 0) return { ok: false, failures }

  for (const prefix of input.documentsPrefixes) {
    const present = (input.live.AdvancedEventSelectors ?? []).some((selector) =>
      isExactGetObject(selector, prefix),
    )
    if (!present) failures.push('documents-get-object-missing')
    if (documentsSelectorWidened(input.live, prefix)) failures.push('documents-selector-widened')
  }
  const before = coverageForPrefix(input.baseline, input.packPrefix)
  const after = coverageForPrefix(input.live, input.packPrefix)
  if (!before.read && !before.write) failures.push('pack-baseline-missing')
  else if ((before.read && !after.read) || (before.write && !after.write)) {
    failures.push('pack-selector-narrowed')
  }
  if (baselineAdvancedMissing(input.baseline, input.live)) {
    failures.push('baseline-selector-missing')
  } else if (
    (input.baseline.AdvancedEventSelectors?.length ?? 0) === 0 &&
    hasManagementEvents(input.baseline) &&
    !hasManagementEvents(input.live)
  ) {
    failures.push('baseline-selector-missing')
  }
  const unique = [...new Set(failures)]
  return unique.length === 0 ? { ok: true } : { ok: false, failures: unique }
}
