import {
  NOAH_ES_DATA_TYPES,
  noahEsDataTypeLabel,
  type NoahEsDataType,
  type NoahReadableOutcome,
} from '@quiver/types'
import { NOAH_DATA_TYPE_DECISIONS, type NoahDataTypeDecision } from './noahReadableRegistry'

const REQUESTED: ReadonlySet<number> = new Set(NOAH_ES_DATA_TYPES)

function isRequestedDataType(dataType: number): dataType is NoahEsDataType {
  return REQUESTED.has(dataType)
}

/** The registry decision for a locator's data type. Unrequested or missing codes have none. */
export function noahDataTypeDecision(dataType: number | null): NoahDataTypeDecision | null {
  if (dataType == null || !isRequestedDataType(dataType)) return null
  return NOAH_DATA_TYPE_DECISIONS[dataType]
}

/**
 * The readable outcome decided by the registry alone, without the payload.
 * Existing surfaces get a pointer; every other code is not displayed.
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
  return { kind: 'not_displayed', reason: 'no_view_for_record' }
}
