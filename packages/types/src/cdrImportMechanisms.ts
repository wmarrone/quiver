export interface CdrImportMechanismDefinition {
  readonly code: number
  readonly key: string
  readonly name: string
  readonly description: string
}

/** How clinical source data entered the CDR. DB stores `code`; API/UI use `key`. */
export const CDR_IMPORT_MECHANISMS: readonly CdrImportMechanismDefinition[] = [
  {
    code: 1,
    key: 'batch_file',
    name: 'Batch file',
    description: 'Spreadsheet or bulk file import (CSV, etc.).',
  },
  {
    code: 2,
    key: 'api_harvest',
    name: 'API harvest',
    description: 'Pulled from an EHR or vendor API.',
  },
  {
    code: 3,
    key: 'manual_ui',
    name: 'Manual UI',
    description: 'Entered or corrected through Quiver UI workflows.',
  },
  {
    code: 4,
    key: 'location_merge',
    name: 'Location merge',
    description: 'Operator merge of two Locations; not an EHR harvest.',
  },
] as const

export type CdrImportMechanismKey = (typeof CDR_IMPORT_MECHANISMS)[number]['key']

export const CDR_IMPORT_MECHANISM_BY_CODE: ReadonlyMap<number, CdrImportMechanismDefinition> =
  new Map(CDR_IMPORT_MECHANISMS.map((t) => [t.code, t]))

export const CDR_IMPORT_MECHANISM_BY_KEY: ReadonlyMap<string, CdrImportMechanismDefinition> =
  new Map(CDR_IMPORT_MECHANISMS.map((t) => [t.key, t]))

export function isCdrImportMechanismKey(value: string): value is CdrImportMechanismKey {
  return CDR_IMPORT_MECHANISM_BY_KEY.has(value)
}
