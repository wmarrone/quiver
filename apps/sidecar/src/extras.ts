import type { PageExtras } from './types.js'

export type ExtraExtractor = {
  routes: readonly string[]
  read: (doc: Document) => PageExtras
}

const NOAH_ROUTE = '/patients/:patientId/noah'
const INVENTORY_EDIT_ROUTE = '/inventory/:inventoryId/edit'

/**
 * The only input-value read in this package. Refuses password fields.
 * Session classification must not call this.
 */
function inputValue(doc: Document, id: string): string | undefined {
  const node = doc.getElementById(id)
  if (!(node instanceof HTMLInputElement)) return undefined
  if (node.type === 'password') return undefined
  const value = node.value.trim()
  if (!value) return undefined
  return value
}

function readNoahIds(doc: Document): PageExtras {
  const extras: PageExtras = {}
  const noahId = inputValue(doc, 'noah-id')
  const noahEsId = inputValue(doc, 'noah-es-id')
  if (noahId) extras.noah_id = noahId
  if (noahEsId) extras.noah_es_id = noahEsId
  return extras
}

function readOrderNumber(doc: Document): PageExtras {
  const extras: PageExtras = {}
  const orderNumber = inputValue(doc, 'clinic-order-number')
  if (orderNumber) extras.order_number = orderNumber
  return extras
}

const PAGE_EXTRACTORS: readonly ExtraExtractor[] = [
  { routes: [NOAH_ROUTE], read: readNoahIds },
  { routes: [INVENTORY_EDIT_ROUTE], read: readOrderNumber },
]

/** First non-empty value wins when two readers on the same route set one key. */
export function collectExtras(
  doc: Document,
  route: string,
  extractors: readonly ExtraExtractor[] = PAGE_EXTRACTORS,
): PageExtras {
  const extras: PageExtras = {}
  for (const extractor of extractors) {
    if (!extractor.routes.includes(route)) continue
    for (const [key, value] of Object.entries(extractor.read(doc))) {
      const trimmed = value.trim()
      if (!trimmed || extras[key] !== undefined) continue
      extras[key] = trimmed
    }
  }
  return extras
}
