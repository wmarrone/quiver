import type { ArchimedesLeverKey } from '@quiver/types'
import { definitionById } from './catalog.js'
import { LEVER_ENTRY_IDS } from './kpisCatalog.js'

export function leverPlainLanguage(key: ArchimedesLeverKey): string {
  return definitionById(LEVER_ENTRY_IDS[key]).plainLanguage
}
