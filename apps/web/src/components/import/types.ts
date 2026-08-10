export type ImportFieldConfig = {
  key: string
  label: string
  aliases: string[]
  required?: boolean
  help?: string
}

export type ImportEntityKind = 'locations' | 'equipment'

export type ParsedTsv = {
  headers: string[]
  rows: Record<string, string>[]
}

/** header index → field key, or null to ignore */
export type ColumnMapping = (string | null)[]

export type RowActionChoice = {
  action: 'create' | 'skip' | 'update'
  targetSlug?: string
}
